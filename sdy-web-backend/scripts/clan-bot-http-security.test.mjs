import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { harness } from "./helpers/clan-bot-harness.mjs";

test("HTTP route validates bytes and schemas, provides CORS, and separates denial from outage", async () => {
  const h = harness();
  let calls = 0,
    result = { valid: false, code: "NOT_MEMBER" };
  h.mocks["@/lib/clan-bot"] = {
    ...h.load("@/lib/clan-bot/clan-bot.types"),
    verifyClanBotFn: async () => {
      calls++;
      return result;
    },
  };
  const handlers = h.load("@/routes/api/xxxibgdrgn/verify").Route.server.handlers;
  const request = (body) =>
    handlers.POST({
      request: new Request("https://www.wovbotz.com/api/xxxibgdrgn/verify", {
        method: "POST",
        body,
      }),
    });
  assert.equal((await request("{bad")).status, 400);
  assert.equal((await request("á".repeat(1200))).status, 413);
  assert.equal(
    (
      await request(
        JSON.stringify({ playerId: "member-a", nonce: crypto.randomUUID(), apiKey: "forbidden" }),
      )
    ).status,
    400,
  );
  assert.equal(calls, 0);
  const body = JSON.stringify({ playerId: "member-a", nonce: crypto.randomUUID() });
  let response = await request(body);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).code, "NOT_MEMBER");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  result = { valid: false, code: "SERVICE_UNAVAILABLE" };
  assert.equal((await request(body)).status, 503);
  result = { valid: false, code: "RATE_LIMITED" };
  assert.equal((await request(body)).status, 429);
  result = { valid: true, ticket: { payload: "signed", signature: "bytes" } };
  assert.equal((await request(body)).status, 200);
  assert.equal(
    (await handlers.OPTIONS()).headers.get("access-control-allow-methods"),
    "POST, OPTIONS",
  );
});
