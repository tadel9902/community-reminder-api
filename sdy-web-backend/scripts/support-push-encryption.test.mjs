import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, createDecipheriv, hkdfSync } from "node:crypto";
import { questHarness } from "./helpers/quest-harness.mjs";
const receiver =
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const senderPublic =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const senderPrivate = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const authSecret = "BTBZMqHH6r4Tts7J_aSIgg";
const data = new TextEncoder().encode("When I grow up, I want to be a watermelon");
const load = (cryptoOverride = crypto) =>
  questHarness({}, { crypto: cryptoOverride, Uint8Array, DataView }).load(
    "@/lib/chat/chat.push-encryption.server",
  );

test("RFC 8291 Appendix A exact encryption vector", async () => {
  const raw = Buffer.from(senderPublic, "base64url");
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: raw.subarray(1, 33).toString("base64url"),
      y: raw.subarray(33).toString("base64url"),
      d: senderPrivate,
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const publicKey = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    [],
  );
  const overridden = {
    subtle: new Proxy(crypto.subtle, {
      get(target, name) {
        if (name === "generateKey") return async () => ({ privateKey, publicKey });
        const value = target[name];
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
    getRandomValues(array) {
      array.set(Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"));
      return array;
    },
  };
  const result = await load(overridden).encryptSupportPush({
    publicKey: receiver,
    authSecret,
    data,
  });
  assert.equal(
    Buffer.from(result.subarray(86)).toString("base64url"),
    "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
  );
  assert.equal(new DataView(result.buffer).getUint32(16), 4096);
});

test("randomized output decrypts with independent Node ECDH, HKDF and AES implementation", async () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const plain = new TextEncoder().encode(
    JSON.stringify({ version: 2, deliveryId: crypto.randomUUID() }),
  );
  const result = Buffer.from(
    await load().encryptSupportPush({
      publicKey: ua.getPublicKey().toString("base64url"),
      authSecret: Buffer.from(auth).toString("base64url"),
      data: plain,
    }),
  );
  const asPublic = result.subarray(21, 86),
    salt = result.subarray(0, 16);
  const ikm = hkdfSync(
    "sha256",
    ua.computeSecret(asPublic),
    auth,
    Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]),
    32,
  );
  const key = hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(result.subarray(-16));
  const output = Buffer.concat([decipher.update(result.subarray(86, -16)), decipher.final()]);
  assert.deepEqual(output, Buffer.concat([Buffer.from(plain), Buffer.from([2])]));
});

test("malformed subscription keys, off-curve points and oversize payloads reject", async () => {
  for (const change of [
    { publicKey: "bad" },
    { authSecret: "bad" },
    { publicKey: Buffer.alloc(65, 4).toString("base64url") },
    { data: new Uint8Array(3994) },
  ]) {
    await assert.rejects(
      load().encryptSupportPush({ publicKey: receiver, authSecret, data, ...change }),
    );
  }
});
