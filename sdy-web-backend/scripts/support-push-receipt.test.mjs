import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { questHarness } from "./helpers/quest-harness.mjs";

const report = {
  deliveryId: "12345678-1234-4234-8234-123456789abc",
  token: "a".repeat(43),
  receivedAt: 100,
  displayedAt: 110,
  clickedAt: null,
  error: null,
};
function harness(rpc = async () => ({ data: null, error: null })) {
  const calls = [];
  const mod = questHarness({}, { Request, Response, TextDecoder, Uint8Array }).load(
    "@/lib/chat/chat.push-receipt.server",
  );
  return {
    calls,
    accept: (body = report, headers = { "content-type": "application/json" }) =>
      mod.acceptSupportPushReceipt(
        new Request("https://example.test/api/support-push-receipt", {
          method: "POST",
          headers,
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        {
          rpc: async (...args) => {
            calls.push(args);
            return rpc(...args);
          },
        },
      ),
  };
}
test("receipt hashes capability and sends only the minimal typed report", async () => {
  const { accept, calls } = harness();
  const response = await accept();
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(await response.text(), "");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    [
      "accept_support_push_receipt",
      {
        p_delivery_id: report.deliveryId,
        p_token_hash: createHash("sha256").update(report.token).digest("hex"),
        p_received_at: 100,
        p_displayed_at: 110,
        p_clicked_at: null,
        p_error: null,
      },
    ],
  ]);
  assert.ok(!JSON.stringify(calls).includes(report.token));
});
test("unknown, expired and wrong capabilities do not expose acceptance", async () => {
  for (const data of [null, false, true, []]) {
    const { accept } = harness(async () => ({ data, error: null }));
    const response = await accept();
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
  }
});
test("malformed, reversed, oversized and extra fields never reach database", async () => {
  const { accept, calls } = harness();
  for (const value of [
    "{",
    { ...report, deliveryId: "invalid" },
    { ...report, token: "short" },
    { ...report, receivedAt: -1 },
    { ...report, receivedAt: 1.5 },
    { ...report, displayedAt: 99 },
    { ...report, displayedAt: null, clickedAt: 120 },
    { ...report, clickedAt: 109 },
    { ...report, error: "PRIVATE_INTERNAL_ERROR" },
    { ...report, endpoint: "https://private.test" },
  ]) {
    assert.equal((await accept(value)).status, 400);
  }
  assert.equal(
    (await accept(" ".repeat(2049), { "content-type": "application/json", "content-length": "1" }))
      .status,
    413,
  );
  assert.equal(calls.length, 0);
});
test("non-JSON requests are rejected without reading capabilities", async () => {
  const { accept, calls } = harness();
  assert.equal((await accept(report, { "content-type": "text/plain" })).status, 415);
  assert.equal(calls.length, 0);
});
test("safe operational failures return 503 without database details", async () => {
  for (const rpc of [
    async () => ({ error: { message: "PRIVATE_DATABASE_SECRET" } }),
    async () => {
      throw new Error("PRIVATE_DATABASE_SECRET");
    },
  ]) {
    const { accept } = harness(rpc);
    const response = await accept();
    assert.equal(response.status, 503);
    assert.equal(await response.text(), "");
  }
});
test("failed display and subsequent click reports preserve legitimate nullable fields", async () => {
  const { accept } = harness();
  assert.equal(
    (await accept({ ...report, displayedAt: null, error: "NotAllowedError" })).status,
    204,
  );
  assert.equal((await accept({ ...report, clickedAt: 120 })).status, 204);
});
