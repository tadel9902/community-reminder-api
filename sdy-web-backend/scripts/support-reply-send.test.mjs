import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

function fixture() {
  const state = [],
    refs = [],
    effects = [];
  let index = 0,
    refIndex = 0,
    effectIndex = 0,
    options,
    snapshot,
    value;
  const sent = [],
    errors = [],
    completed = [];
  let props = {
    conversation: { id: "room-a" },
    senderName: "Guest",
    guestId: "guest-a",
    identityKey: "guest-a",
    blocked: false,
    cooldownSeconds: 0,
    onSent: (m) => completed.push(m),
  };
  const hook = questHarness({
    react: {
      useState(initial) {
        const i = index++;
        if (!(i in state)) state[i] = initial;
        return [
          state[i],
          (next) => {
            state[i] = typeof next === "function" ? next(state[i]) : next;
          },
        ];
      },
      useRef(initial) {
        return (refs[refIndex++] ??= { current: initial });
      },
      useEffect(fn, deps) {
        const i = effectIndex++;
        const old = effects[i];
        if (!old || deps.some((d, at) => d !== old.deps[at])) effects[i] = { deps, run: fn };
      },
    },
    "@tanstack/react-query": {
      useMutation(config) {
        options = config;
        return {
          isPending: false,
          mutate(data) {
            snapshot = data;
          },
        };
      },
    },
    sonner: { toast: { error: (m) => errors.push(m) } },
    "@/lib/chat": {
      sendSupportMessage: async ({ data }) => {
        sent.push(data);
        return { message: { id: "new" } };
      },
    },
    "@/lib/security": { getDeviceFingerprint: () => "fingerprint" },
    "@/components/chat/utils/chatSound": { chatSound: { playOutgoing() {} } },
    "@/components/chat/hooks/useSupportImageDraft": {
      useSupportImageDraft: () => ({ image: null, compressing: false, clearImage() {} }),
    },
  }).load("@/components/chat/hooks/useSupportMessageSend").useSupportMessageSend;
  function render(update = {}) {
    props = { ...props, ...update };
    index = refIndex = effectIndex = 0;
    value = hook(props);
    for (const entry of effects)
      if (entry.run) {
        const run = entry.run;
        entry.run = null;
        run();
      }
    return value;
  }
  render();
  return {
    render,
    sent,
    errors,
    completed,
    get value() {
      return value;
    },
    get snapshot() {
      return snapshot;
    },
    get options() {
      return options;
    },
  };
}
const original = { id: "target-a", conversation_id: "room-a", msg_type: "text", content: "quoted" };

test("reply sends only reference ID and clears only successful matching reply", async () => {
  const f = fixture();
  f.value.startReply(original);
  f.value.setInputMsg("Answer");
  f.render().handleSendMessage();
  await f.options.mutationFn(f.snapshot);
  assert.equal(f.sent[0].replyToId, original.id);
  assert.equal(f.sent[0].content, "Answer");
  assert.equal(Object.hasOwn(f.sent[0], "reply_to"), false);
  f.options.onSuccess({ message: { id: "new" } }, f.snapshot);
  assert.equal(f.render().replyTo, null);
});
test("failed send retains reply; newer selected reply is not cleared by older success", () => {
  const f = fixture();
  f.value.startReply(original);
  f.value.setInputMsg("Answer");
  f.render().handleSendMessage();
  f.options.onError(Error("retry"));
  assert.equal(f.render().replyTo.id, original.id);
  f.value.startReply({ ...original, id: "target-b" });
  f.options.onSuccess({ message: { id: "new" } }, f.snapshot);
  assert.equal(f.render().replyTo.id, "target-b");
});
test("foreign room and system targets are rejected; room switch and cancel clear draft", () => {
  const f = fixture();
  f.value.startReply({ ...original, conversation_id: "other" });
  assert.equal(f.render().replyTo, null);
  f.value.startReply({ ...original, msg_type: "system" });
  assert.equal(f.render().replyTo, null);
  f.value.startReply(original);
  assert.equal(f.render().replyTo.id, original.id);
  f.value.cancelReply();
  assert.equal(f.render().replyTo, null);
  f.value.startReply(original);
  f.render({ conversation: { id: "other" } });
  assert.equal(f.render().replyTo, null);
});
test("late success from prior identity cannot append a message to new owner", () => {
  const f = fixture();
  f.value.startReply(original);
  f.value.setInputMsg("Answer");
  f.render().handleSendMessage();
  const snapshot = f.snapshot;
  f.render({ identityKey: "new-user" });
  f.options.onSuccess({ message: { id: "old-owner-message" } }, snapshot);
  assert.equal(f.completed.length, 0);
  assert.equal(f.render().replyTo, null);
});
