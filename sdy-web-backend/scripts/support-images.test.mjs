import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import * as fflate from "fflate";
import { encode } from "jpeg-js";
import { questHarness } from "./helpers/quest-harness.mjs";

const fixture = encode({ data: Buffer.alloc(4 * 3 * 4, 255), width: 4, height: 3 }, 80).data;
const codec = questHarness({ fflate }).load("@/components/ui/lottie-codec");
const stickerFixture = Buffer.from(codec.packLottie(fflate.strToU8(JSON.stringify({
  v: "5.12.2", w: 700, h: 700, fr: 30, ip: 0, op: 72, layers: [],
}))).bytes);
const images = questHarness({ zod: { z }, fflate }).load("@/lib/chat/chat.images.server");
const { supportImageSchema } = questHarness({ zod: { z }, fflate }).load(
  "@/lib/chat/chat.images.schema",
);
test("JPEG dimensions are read from image bytes", () => {
  const result = images.decodeSupportImage(fixture.toString("base64"));
  assert.equal(result.width, 4);
  assert.equal(result.height, 3);
});
for (const [name, bytes] of [
  ["SVG disguised as JPEG", Buffer.from('<svg onload="alert(1)"/>')],
  ["PNG", Buffer.from([0x89, 0x50, 0x4e, 0x47])],
  ["empty", Buffer.alloc(0)],
  ["truncated", fixture.subarray(0, -2)],
  [
    "over 350KB",
    Buffer.concat([fixture.subarray(0, -2), Buffer.alloc(350 * 1024), fixture.subarray(-2)]),
  ],
]) {
  test(`server rejects ${name}`, () =>
    assert.throws(() => images.decodeSupportImage(bytes.toString("base64"))));
}
test("server rejects dimensions exceeding 1600px", () => {
  const large = Buffer.from(fixture);
  const at = large.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(at > 0);
  large.writeUInt16BE(1601, at + 7);
  assert.throws(() => images.decodeSupportImage(large.toString("base64")));
});
test("base64 schema rejects invalid and oversized input", () => {
  assert.equal(supportImageSchema.safeParse({ base64: "!!!!" }).success, false);
  assert.equal(supportImageSchema.safeParse({ base64: "A".repeat(500000) }).success, false);
});

const conversationId = "11111111-1111-4111-8111-111111111111";
function chatHarness() {
  const state = {
    caller: { userId: "owner", isAdmin: false },
    blocked: false,
    recent: [],
    insertError: false,
    quota: true,
    storageError: false,
    libraryAvailable: true,
    calls: [],
    messages: [],
  };
  const conversation = { id: conversationId, user_id: "owner", sender_name: "Owner" };
  const db = {
    from(table) {
      let filters = {},
        insert;
      return {
        select() {
          return this;
        },
        ilike(key, value) {
          filters[key] = value;
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        async single() {
          state.calls.push("libraryLookup");
          return {
            data:
              state.libraryAvailable && filters.id === "22222222-2222-4222-8222-222222222222"
                ? { path: "33333333-3333-4333-8333-333333333333.lottie", name: "Approved" }
                : null,
            error: null,
          };
        },
        insert(value) {
          insert = value;
          return this;
        },
        then(resolve) {
          if (insert) {
            state.calls.push("insert");
            state.messages.push(JSON.parse(insert.message));
            return resolve({ error: state.insertError ? {} : null });
          }
          resolve({
            data: filters.game_code?.startsWith("CHAT_ROOM:")
              ? [{ message: JSON.stringify(conversation) }]
              : state.recent,
            error: null,
          });
        },
      };
    },
    async rpc() {
      state.calls.push("quota");
      return { data: state.quota, error: null };
    },
    storage: {
      from() {
        return {
          download: async () => {
            state.calls.push("download");
            const bytes = stickerFixture;
            return {
              data: {
                size: bytes.length,
                arrayBuffer: async () =>
                  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
              },
              error: null,
            };
          },
          upload: async () => {
            state.calls.push("upload");
            return { error: state.storageError ? {} : null };
          },
          remove: async () => {
            state.calls.push("remove");
            return {};
          },
          createSignedUrls: async (paths) => {
            state.calls.push("sign");
            return {
              data: paths.map((path) => ({ path, signedUrl: `https://example.invalid/${path}` })),
            };
          },
        };
      },
    },
  };
  const auth = questHarness().load("@/lib/chat/chat.auth.server");
  const engine = questHarness(
    {
      fflate,
      zod: { z },
      "@tanstack/react-start": {
        createServerFn: () => ({
          validator(validate) {
            this.validate = validate;
            return this;
          },
          handler(fn) {
            return (data) => fn({ data: this.validate(data) });
          },
        }),
      },
      "@/integrations/supabase/client.server": { supabaseAdmin: db },
      "@/lib/chat/chat.auth.server": { ...auth, getChatCaller: async () => state.caller },
      "@/lib/chat/chat.server.utils": {
        getClientIp: async () => null,
        checkIsBlockedInternal: async () => (state.blocked ? { reason: "blocked" } : null),
        resolveAuthenticatedUsername: async () => "Owner",
        updateConversationLastMessage: async () => {},
      },
    },
    { DataView, btoa },
  ).load("@/lib/chat/chat.messages.functions");
  const input = {
    conversationId,
    senderName: "Fake admin",
    content: "",
    image: { base64: fixture.toString("base64") },
  };
  return { state, conversation, engine, input };
}
test("authorized image-only send uploads once and stores metadata, not base64 or URL", async () => {
  const h = chatHarness();
  const { message } = await h.engine.sendSupportMessage(h.input);
  assert.equal(message.sender_role, "user");
  assert.equal(message.sender_name, "Owner");
  assert.ok(message.image.url);
  assert.equal(message.image.width, 4);
  assert.equal(h.state.messages[0].image.url, undefined);
  assert.equal(h.state.messages[0].image.base64, undefined);
  assert.equal(h.state.calls.join(","), "quota,upload,insert,sign");
});
test("wrong conversation owner cannot upload or obtain signed URLs", async () => {
  const h = chatHarness();
  h.state.caller.userId = "intruder";
  await assert.rejects(h.engine.sendSupportMessage(h.input));
  await assert.rejects(h.engine.getSupportMessages({ conversationId }));
  assert.equal(h.state.calls.length, 0);
});
test("wrong guest capability cannot upload", async () => {
  const h = chatHarness();
  h.state.caller.userId = null;
  h.conversation.user_id = null;
  h.conversation.guest_id = "secret";
  await assert.rejects(h.engine.sendSupportMessage({ ...h.input, guestId: "wrong" }));
  assert.equal(h.state.calls.length, 0);
});
test("guest owner and admin can send to the authorized room", async () => {
  for (const admin of [false, true]) {
    const h = chatHarness();
    h.state.caller = { userId: admin ? "admin" : null, isAdmin: admin };
    h.conversation.user_id = null;
    h.conversation.guest_id = "secret";
    const { message } = await h.engine.sendSupportMessage({
      ...h.input,
      guestId: admin ? null : "secret",
    });
    assert.equal(message.sender_role, admin ? "admin" : "guest");
  }
});
test("blocked sender cannot consume quota or upload", async () => {
  const h = chatHarness();
  h.state.blocked = true;
  await assert.rejects(h.engine.sendSupportMessage(h.input));
  assert.equal(h.state.calls.length, 0);
});
test("five second cooldown blocks image uploads too", async () => {
  const h = chatHarness();
  h.state.recent = [
    {
      message: JSON.stringify({
        sender_role: "user",
        sender_name: "Owner",
        created_at: new Date().toISOString(),
      }),
    },
  ];
  await assert.rejects(h.engine.sendSupportMessage(h.input));
  assert.equal(h.state.calls.length, 0);
});
test("empty message and no image rejected", async () => {
  const h = chatHarness();
  assert.throws(() => h.engine.sendSupportMessage({ ...h.input, image: undefined }));
});
test("quota exhaustion and storage failure do not insert messages", async () => {
  for (const field of ["quota", "storageError"]) {
    const h = chatHarness();
    h.state[field] = field === "storageError";
    await assert.rejects(h.engine.sendSupportMessage(h.input));
    assert.equal(h.state.messages.length, 0);
  }
});
test("message insert failure cleans uploaded image", async () => {
  const h = chatHarness();
  h.state.insertError = true;
  await assert.rejects(h.engine.sendSupportMessage(h.input));
  assert.equal(h.state.calls.at(-1), "remove");
});
test("cross-room paths and persisted URL cannot escape signing scope", async () => {
  let signed = false;
  const result = await images.signSupportImages(
    {
      storage: {
        from: () => ({
          createSignedUrls: async () => {
            signed = true;
          },
        }),
      },
    },
    conversationId,
    [{ image: { path: "other-room/image.jpg", url: "https://evil.invalid" } }],
  );
  assert.equal(signed, false);
  assert.equal(result[0].image, undefined);
});

for (const role of ["user", "guest", "admin"]) {
  test(`Lottie sticker sends with preserved animation for ${role} and fails closed for foreign access`, async () => {
    const h = chatHarness();
    if (role === "admin") h.state.caller.isAdmin = true;
    if (role === "guest") {
      h.state.caller.userId = null;
      h.conversation.user_id = null;
      h.conversation.guest_id = "secret";
    }
    const input = {
      ...h.input,
      guestId: role === "guest" ? "secret" : undefined,
      image: undefined,
      stickerId: "22222222-2222-4222-8222-222222222222",
    };
    const { message } = await h.engine.sendSupportMessage(input);
    assert.equal(message.image.mime, "application/zip");
    assert.equal(message.image.kind, "sticker");
    assert.ok(message.image.bytes <= 512 * 1024);
    assert.ok(message.image.url.endsWith(".lottie"));
    assert.equal(message.image.width, 700);
    assert.equal(h.state.calls.join(","), "libraryLookup,download,quota,upload,insert,sign");
    h.state.calls.length = 0;
    h.state.caller = { userId: "intruder", isAdmin: false };
    await assert.rejects(h.engine.sendSupportMessage({ ...input, guestId: "wrong" }));
    assert.equal(h.state.calls.length, 0);
  });
}

test("raw sticker bytes are rejected even for admins; valid JPEG uploads remain allowed", async () => {
  for (const admin of [false, true]) {
    const h = chatHarness();
    h.state.caller.isAdmin = admin;
    assert.throws(() =>
      h.engine.sendSupportMessage({
        ...h.input,
        image: {
          kind: "sticker",
          base64: stickerFixture.toString("base64"),
        },
      }),
    );
    assert.equal(h.state.calls.length, 0);
  }
});
test("deleted or unknown library stickers cannot upload into a conversation", async () => {
  const h = chatHarness();
  h.state.libraryAvailable = false;
  await assert.rejects(
    h.engine.sendSupportMessage({
      ...h.input,
      image: undefined,
      stickerId: "22222222-2222-4222-8222-222222222222",
    }),
  );
  assert.equal(h.state.calls.join(","), "libraryLookup");
});
test("a photo and a library sticker cannot be submitted together", () => {
  const h = chatHarness();
  assert.throws(() =>
    h.engine.sendSupportMessage({ ...h.input, stickerId: "22222222-2222-4222-8222-222222222222" }),
  );
  assert.equal(h.state.calls.length, 0);
});
