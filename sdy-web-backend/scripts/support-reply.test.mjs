import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

const room = "11111111-1111-4111-8111-111111111111";
const otherRoom = "22222222-2222-4222-8222-222222222222";
const referenceId = "33333333-3333-4333-8333-333333333333";
const original = {
  id: referenceId,
  conversation_id: room,
  game_code: `MSG_PAYLOAD:${room}`,
  msg_type: "text",
  sender_name: "Khách test",
  content: "Tin gốc",
  sender_role: "guest",
  created_at: "2026-10-17T00:00:00Z",
  sender_user_id: "private-user",
  ip_address: "private-ip",
  device_fingerprint: "private-device",
};
function setup(rows = [original], allowed = true) {
  const state = { inserted: [], uploaded: 0, queryCodes: [], lookups: 0 };
  const db = {
    from() {
      let code,
        quoted = false;
      return {
        select() {
          return this;
        },
        eq(key, value) {
          if (key === "game_code") code = value;
          return this;
        },
        ilike() {
          quoted = true;
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        range() {
          return this;
        },
        insert(value) {
          state.inserted.push(JSON.parse(value.message));
          return Promise.resolve({ error: null });
        },
        then(resolve) {
          state.queryCodes.push(code);
          if (quoted) state.lookups++;
          return resolve({
            data: quoted
              ? rows
                  .filter((row) => row.game_code === code)
                  .map((row) => ({
                    message: typeof row.raw === "string" ? row.raw : JSON.stringify(row),
                  }))
              : [],
            error: null,
          });
        },
      };
    },
  };
  const engine = questHarness({
    "@tanstack/react-start": {
      createServerFn: () => ({
        validator(fn) {
          this.validate = fn;
          return this;
        },
        handler(fn) {
          return (data) => fn({ data: this.validate(data) });
        },
      }),
    },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/chat/chat.auth.server": {
      getChatCaller: async () => ({ userId: "admin", isAdmin: true }),
      assertConversationAccess: async () => {
        if (!allowed) throw Error("access denied");
        return { id: room };
      },
      sanitizeMessageForClient: questHarness().load("@/lib/chat/chat.auth.server")
        .sanitizeMessageForClient,
    },
    "@/lib/chat/chat.server.utils": {
      getClientIp: async () => null,
      checkIsBlockedInternal: async () => false,
      resolveAuthenticatedUsername: async () => "Admin",
      updateConversationLastMessage: async () => {},
    },
    "@/lib/chat/chat.images.server": {
      uploadSupportImage: async () => {
        state.uploaded++;
        return { path: "private-path" };
      },
      removeSupportImage: async () => {},
      signSupportImages: async (_db, _id, messages) => messages,
    },
    "@/lib/chat/chat.push.server": { notifySupportRecipients: async () => {} },
  }).load("@/lib/chat/chat.messages.functions");
  return {
    state,
    send: (extra) =>
      engine.sendSupportMessage({
        conversationId: room,
        senderName: "Admin",
        content: "Trả lời",
        ...extra,
      }),
  };
}

test("reply stores server-resolved snapshot with bounded Unicode and no private fields", async () => {
  const { state, send } = setup([
    {
      ...original,
      sender_name: "😀".repeat(80),
      content: "😀".repeat(260),
      image: { path: "private-path", url: "private-url" },
    },
  ]);
  const { message } = await send({ replyToId: referenceId, reply_to: { content: "forged" } });
  assert.equal(Array.from(message.reply_to.content).length, 240);
  assert.equal(Array.from(message.reply_to.sender_name).length, 64);
  assert.equal(message.reply_to.has_image, true);
  assert.deepEqual(Object.keys(state.inserted[0].reply_to).sort(), [
    "content",
    "has_image",
    "id",
    "sender_name",
  ]);
  assert.equal(JSON.stringify(message.reply_to).includes("private"), false);
});

test("ordinary messages preserve compatibility without reply lookup or field", async () => {
  const { state, send } = setup();
  const { message } = await send({});
  assert.equal(state.lookups, 0);
  assert.equal(Object.hasOwn(message, "reply_to"), false);
});
for (const [name, rows] of [
  ["missing", []],
  [
    "foreign room",
    [{ ...original, conversation_id: otherRoom, game_code: `MSG_PAYLOAD:${otherRoom}` }],
  ],
  ["mismatched embedded room", [{ ...original, conversation_id: otherRoom }]],
  ["non-text request", [{ ...original, msg_type: "delete_request" }]],
  ["malformed JSON", [{ ...original, raw: "{" }]],
])
  test(`reject ${name} reference before upload/insert`, async () => {
    const { state, send } = setup(rows);
    await assert.rejects(
      send({ replyToId: referenceId, image: { base64: "/9j/" } }),
      /Không tìm thấy tin nhắn để trả lời/,
    );
    assert.equal(state.uploaded, 0);
    assert.equal(state.inserted.length, 0);
  });

test("reference lookup follows room authorization and UUID validation", async () => {
  const denied = setup([original], false);
  await assert.rejects(denied.send({ replyToId: referenceId }), /access denied/);
  assert.equal(denied.state.lookups, 0);
  const malformed = setup();
  assert.throws(() => malformed.send({ replyToId: "not-uuid" }));
  assert.equal(malformed.state.lookups, 0);
});

test("read sanitization strips nested private fields for administrators and customers", () => {
  const { sanitizeMessageForClient } = questHarness().load("@/lib/chat/chat.auth.server");
  for (const isAdmin of [true, false]) {
    const message = sanitizeMessageForClient(
      {
        ...original,
        reply_to: {
          id: referenceId,
          sender_name: "Name",
          content: "Quote",
          has_image: false,
          ip_address: "private",
          image: { url: "private" },
        },
      },
      { userId: null, isAdmin },
    );
    assert.deepEqual(Object.keys(message.reply_to).sort(), [
      "content",
      "has_image",
      "id",
      "sender_name",
    ]);
    const invalid = sanitizeMessageForClient(
      { ...original, reply_to: { id: "bad" } },
      { userId: null, isAdmin },
    );
    assert.equal(Object.hasOwn(invalid, "reply_to"), false);
  }
});
