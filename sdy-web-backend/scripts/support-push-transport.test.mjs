import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ts from "typescript";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { questHarness } from "./helpers/quest-harness.mjs";

async function keys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  return {
    SUPPORT_PUSH_PUBLIC_KEY: Buffer.from(
      await crypto.subtle.exportKey("raw", pair.publicKey),
    ).toString("base64url"),
    SUPPORT_PUSH_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d,
  };
}
function transport(env, fetch = async () => new Response(null, { status: 201 })) {
  return questHarness({}, { URL, btoa, Uint8Array, AbortSignal, process: { env }, fetch }).load(
    "@/lib/chat/chat.push.transport.server",
  );
}
test("transport rejects malformed server configuration before network without leaking values", async () => {
  const valid = await keys();
  for (const [config, code] of [
    [{}, "CONFIG_MISSING"],
    [{ ...valid, SUPPORT_PUSH_PUBLIC_KEY: "SUPPORT_PUSH_PUBLIC_KEY=SECRET" }, "PUBLIC_KEY_FORMAT"],
    [
      { ...valid, SUPPORT_PUSH_PRIVATE_KEY: "SUPPORT_PUSH_PRIVATE_KEY=SECRET" },
      "PRIVATE_KEY_FORMAT",
    ],
    [{ ...valid, SUPPORT_PUSH_PRIVATE_KEY: valid.SUPPORT_PUSH_PUBLIC_KEY }, "PRIVATE_KEY_FORMAT"],
  ]) {
    let sent = false;
    await assert.rejects(
      transport(config, async () => {
        sent = true;
      }).sendPushSignal("https://fcm.googleapis.com/test"),
      (error) => error.code === code && !error.message.includes("SECRET"),
    );
    assert.equal(sent, false);
  }
});
test("transport trims copy/paste whitespace and does not set managed Content-Length header", async () => {
  const config = await keys();
  let init;
  const mod = transport(
    Object.fromEntries(Object.entries(config).map(([key, value]) => [key, ` \n${value}\r\n`])),
    async (_url, options) => {
      init = options;
      return new Response(null, { status: 201 });
    },
  );
  assert.equal(await mod.sendPushSignal("https://fcm.googleapis.com/test"), 201);
  assert.equal(init.headers["Content-Length"], undefined);
});
test("wrong key pair is rejected before delivery", async () => {
  const a = await keys(),
    b = await keys();
  let sent = false;
  await assert.rejects(
    transport({ ...a, SUPPORT_PUSH_PRIVATE_KEY: b.SUPPORT_PUSH_PRIVATE_KEY }, async () => {
      sent = true;
    }).sendPushSignal("https://fcm.googleapis.com/test"),
    (error) => ["KEY_PAIR_MISMATCH", "SIGNING_FAILED"].includes(error.code),
  );
  assert.equal(sent, false);
});
test("transport classifies timeout and network errors without exposing provider exception text", async () => {
  const config = await keys();
  for (const [name, code] of [
    ["TimeoutError", "REQUEST_TIMEOUT"],
    ["AbortError", "REQUEST_TIMEOUT"],
    ["TypeError", "REQUEST_FAILED"],
  ]) {
    await assert.rejects(
      transport(config, async () => {
        const error = new Error("PRIVATE_DETAILS");
        error.name = name;
        throw error;
      }).sendPushSignal("https://fcm.googleapis.com/test"),
      (error) => error.code === code && !error.message.includes("PRIVATE_DETAILS"),
    );
  }
});
test("response body cleanup cannot hide accepted provider status", async () => {
  const config = await keys();
  assert.equal(
    await transport(config, async () => ({
      status: 201,
      body: {
        cancel: async () => {
          throw Error("closed");
        },
      },
    })).sendPushSignal("https://fcm.googleapis.com/test"),
    201,
  );
});

test("redirect response is returned without following or forwarding VAPID credentials", async () => {
  let requests = 0;
  const mod = transport(await keys(), async (_url, init) => {
    requests += 1;
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 302, headers: { Location: "https://foreign.test/" } });
  });
  assert.equal(await mod.sendPushSignal("https://fcm.googleapis.com/test"), 302);
  assert.equal(requests, 1);
});

test("actual transport signs and validates VAPID in Cloudflare workerd runtime, with synthetic keys and no network", async () => {
  const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext };
  const errors = ts
    .transpileModule(await fs.readFile("src/lib/chat/chat.push-errors.server.ts", "utf8"), {
      compilerOptions,
    })
    .outputText.replace(/^export /gm, "");
  const encryption = ts
    .transpileModule(await fs.readFile("src/lib/chat/chat.push-encryption.server.ts", "utf8"), {
      compilerOptions,
    })
    .outputText.replace(/^export /gm, "");
  const source = ts
    .transpileModule(await fs.readFile("src/lib/chat/chat.push.transport.server.ts", "utf8"), {
      compilerOptions,
    })
    .outputText.replace(/^import .*chat\.push-(errors|encryption)\.server.*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-09-24",
      bindings: await keys(),
      script: `${errors}\n${encryption}\n${source}\nexport default { async fetch(request, env) {
      globalThis.__env__ = env;
      const original = globalThis.fetch;
      let networkCalled = false; let requestFailure;
      globalThis.fetch = async (url, init) => {
        let req; try { req = new Request(url, init); } catch(error) { requestFailure=error.message; throw error; }
        networkCalled = req.method === 'POST' && req.headers.get('Authorization').startsWith('vapid t=') && req.headers.get('Content-Encoding') === 'aes128gcm' && (await req.arrayBuffer()).byteLength > 103;
        return new Response(null, {status:201});
      };
      try { const {status} = await sendPushRequest('https://fcm.googleapis.com/test', {publicKey:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', authSecret:'BTBZMqHH6r4Tts7J_aSIgg', data:new TextEncoder().encode('test')}); return Response.json({status,networkCalled}); }
      catch(error) { return Response.json({code:error.code ?? 'UNKNOWN',requestFailure}, {status:500}); }
      finally { globalThis.fetch = original; }
    } };`,
    }),
  );
  try {
    const response = await mf.dispatchFetch("http://localhost/test");
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.deepEqual(result, { status: 201, networkCalled: true });
  } finally {
    await mf.dispose();
  }
});

test("Retry-After supports seconds and HTTP date, bounds values and rejects invalid values", async () => {
  const config = await keys();
  for (const [value, expected] of [
    ["120", 120000],
    ["999999", 3600000],
    ["invalid", null],
    ["Wed, 21 Oct 2015 07:28:00 GMT", 0],
  ]) {
    const result = await transport(
      config,
      async () => new Response(null, { status: 429, headers: { "Retry-After": value } }),
    ).sendPushRequest("https://fcm.googleapis.com/test");
    assert.equal(result.status, 429);
    assert.equal(result.retryAfterMs, expected);
  }
  const future = new Date(Date.now() + 60000).toUTCString();
  const result = await transport(
    config,
    async () => new Response(null, { status: 503, headers: { "Retry-After": future } }),
  ).sendPushRequest("https://fcm.googleapis.com/test");
  assert.ok(result.retryAfterMs > 58000 && result.retryAfterMs <= 60000);
});
