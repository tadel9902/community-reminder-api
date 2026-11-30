import test from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { questHarness } from "./helpers/quest-harness.mjs";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as variants from "class-variance-authority";
import * as slot from "@radix-ui/react-slot";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const runtime = {
  Request,
  Response,
  AbortController,
  AbortSignal,
  DOMException,
  setTimeout,
  clearTimeout,
};
const { createBoundedFetch } = questHarness({}, runtime).load(
  "@/integrations/supabase/bounded-fetch",
);

function stalled(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

test("dependency timeout aborts a request that never returns headers", async () => {
  let requestSignal;
  const fetcher = createBoundedFetch(async (_, init) => {
    requestSignal = init.signal;
    return stalled(requestSignal);
  }, 15);
  await assert.rejects(fetcher("https://example.invalid"), { name: "TimeoutError" });
  assert.equal(requestSignal.aborted, true);
});

test("deadline includes a response body that stalls after HTTP 200", async () => {
  const fetcher = createBoundedFetch(
    async (_, init) => ({
      status: 200,
      arrayBuffer: () => stalled(init.signal),
    }),
    15,
  );
  await assert.rejects(fetcher("https://example.invalid"), { name: "TimeoutError" });
});

test("caller cancellation is preserved and successful requests release their timer", async () => {
  const controller = new AbortController();
  const error = new Error("cancelled by caller");
  const fetcher = createBoundedFetch(async (_, init) => stalled(init.signal), 1000);
  const pending = fetcher("https://example.invalid", { signal: controller.signal });
  controller.abort(error);
  await assert.rejects(pending, (reason) => reason === error);

  let captured;
  const successful = createBoundedFetch(async (_, init) => {
    captured = init.signal;
    return new Response('{"ok":true}', { headers: { "content-type": "application/json" } });
  }, 10);
  assert.deepEqual(await (await successful("https://example.invalid")).json(), { ok: true });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(captured.aborted, false);
});

test("polling, room opening and realtime coalesce; a later failure preserves cached messages", async () => {
  let calls = 0;
  let finish;
  let fail = false;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { supportMessagesOptions } = questHarness(
    {
      react: { useCallback: (fn) => fn },
      "@tanstack/react-query": { useQueryClient: () => client },
      "@/lib/chat": {
        getSupportMessages: () => {
          calls++;
          if (fail) throw new Error("dependency unavailable");
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    },
    { AbortSignal },
  ).load("@/components/chat/hooks/useSupportMessageLoader");
  const options = supportMessagesOptions("admin-a", "guest-a", "room-a");
  const pending = [
    client.fetchQuery(options),
    client.fetchQuery(options),
    client.fetchQuery(options),
  ];
  assert.equal(calls, 1);
  finish({ messages: [{ id: "message-a", content: "retained" }] });
  await Promise.all(pending);
  fail = true;
  await assert.rejects(client.fetchQuery(options), /dependency unavailable/);
  assert.equal(client.getQueryData(options.queryKey).messages[0].content, "retained");
  assert.equal(
    client.getQueryData(supportMessagesOptions("admin-b", "guest-a", "room-a").queryKey),
    undefined,
  );
  client.clear();
});

function inboxHarness({ denied = false, failure = false } = {}) {
  const db = {
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        ilike() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        in() {
          return this;
        },
        then(resolve) {
          if (failure && table === "game_signals")
            return resolve({ error: new Error("unavailable") });
          resolve({
            data:
              table === "user_roles"
                ? []
                : table === "profiles"
                  ? [{ id: "member-a", username: "Current name" }]
                  : [
                      {
                        game_code: "CHAT_ROOM:user:member-a",
                        message: JSON.stringify({
                          id: "room-a",
                          user_id: "member-a",
                          sender_name: "Old name",
                          last_message_at: "2026-10-14",
                        }),
                      },
                    ],
          });
        },
        update() {
          throw new Error("A read must never write");
        },
      };
    },
  };
  return questHarness({
    "@tanstack/react-start": { createServerFn: () => ({ handler: (fn) => fn }) },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/chat/chat.auth.server": {
      assertChatAdmin: async () => {
        if (denied) throw new Error("Forbidden");
      },
    },
  }).load("@/lib/chat/chat.inbox.functions").getAdminSupportConversations;
}

test("inbox failure is explicit, successful reads display current names without writing", async () => {
  await assert.rejects(inboxHarness({ failure: true })(), /Không thể tải hộp thư/);
  const result = await inboxHarness()();
  assert.equal(result.conversations[0].sender_name, "Current name");
  await assert.rejects(inboxHarness({ denied: true })(), /Forbidden/);
});

test("an authenticated chat caller is never downgraded to guest when Auth fails", async () => {
  const { getChatCaller } = questHarness({
    "@tanstack/react-start/server": {
      getRequest: () => ({ headers: new Headers({ authorization: "Bearer test" }) }),
    },
  }).load("@/lib/chat/chat.auth.server");
  await assert.rejects(
    getChatCaller({
      auth: { getUser: async () => ({ data: { user: null }, error: new Error("timeout") }) },
    }),
    /Không thể xác thực/,
  );
});

const { AdminInboxDrawer } = questHarness({
  react: React,
  "react/jsx-runtime": jsxRuntime,
  "class-variance-authority": variants,
  "@radix-ui/react-slot": slot,
  "@/lib/utils": { cn: (...classes) => twMerge(clsx(classes)) },
}).load("@/components/chat/AdminInboxDrawer");

function renderInbox(props = {}) {
  return renderToStaticMarkup(
    React.createElement(AdminInboxDrawer, {
      adminConversations: [],
      blockedList: [],
      loadingBlocked: false,
      loadingInbox: false,
      refreshingInbox: false,
      inboxError: false,
      onSelectConversation() {},
      onRefreshInbox() {},
      onRefreshBlocked() {},
      onUnblock() {},
      onBlockClient() {},
      ...props,
    }),
  );
}

test("inbox distinguishes loading, error and an actually empty successful result", () => {
  const loading = renderInbox({ loadingInbox: true, refreshingInbox: true });
  assert.match(loading, /Đang tải hội thoại/);
  assert.doesNotMatch(loading, /Chưa có cuộc trò chuyện/);
  const error = renderInbox({ inboxError: true });
  assert.match(error, /Không thể tải hộp thư/);
  assert.match(error, /Thử lại/);
  assert.doesNotMatch(error, /Chưa có cuộc trò chuyện/);
  assert.match(renderInbox(), /Chưa có cuộc trò chuyện/);
});

test("a failed refresh keeps conversations visible and offers retry", () => {
  const html = renderInbox({
    inboxError: true,
    adminConversations: [
      {
        id: "room-a",
        sender_name: "Existing member",
        user_id: "member-a",
        last_message: "Retained preview",
      },
    ],
  });
  assert.match(html, /Existing member/);
  assert.match(html, /Retained preview/);
  assert.match(html, /Thử lại/);
});
