import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { questHarness } from "./helpers/quest-harness.mjs";
const uid = "10000000-0000-4000-8000-000000000001";
const room = "20000000-0000-4000-8000-000000000001";
const mid = "30000000-0000-4000-8000-000000000001";
async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create schema auth;create table auth.users(id uuid primary key);
    create table user_roles(user_id uuid,role text);
    create table game_signals(id uuid default gen_random_uuid(),game_code text,message text,created_at timestamptz default now());
    grant insert,select on game_signals to authenticated;
    insert into auth.users values('${uid}');insert into user_roles values('${uid}','admin');`);
  await db.exec(await fs.readFile("supabase/migrations/20261017120000_support_push.sql", "utf8"));
  await db.exec(
    await fs.readFile("supabase/migrations/20261017170000_support_push_protocol.sql", "utf8"),
  );
  await db.exec(
    await fs.readFile("supabase/migrations/20261017180000_support_push_queue.sql", "utf8"),
  );
  await db.query("insert into game_signals(game_code,message) values($1,$2)", [
    "CHAT_ROOM:guest",
    JSON.stringify({ id: room, guest_id: "guest" }),
  ]);
  await db.query("select save_support_push_device($1,$2,$3,null,null,true)", [
    "https://fcm.googleapis.com/test",
    "secret",
    uid,
  ]);
  await db.exec(
    await fs.readFile("supabase/migrations/20261017190000_support_push_queue_audit.sql", "utf8"),
  );
  return db;
}
async function message(db, extra = {}) {
  await db.query("insert into game_signals(game_code,message) values($1,$2)", [
    `MSG_PAYLOAD:${room}`,
    JSON.stringify({
      id: mid,
      conversation_id: room,
      game_code: `MSG_PAYLOAD:${room}`,
      sender_role: "guest",
      msg_type: "text",
      ...extra,
    }),
  ]);
}
test("transactional queue default off; enabled insert creates one job and one claimed delivery", async () => {
  const db = await setup();
  try {
    await message(db);
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 0);
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db);
    await message(db);
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 1);
    const first = (await db.query("select * from claim_support_push(null)")).rows;
    assert.equal(first.length, 1);
    assert.equal(first[0].attempts, 1);
    assert.equal((await db.query("select * from claim_support_push(null)")).rows.length, 0);
    await db.exec("update support_push_deliveries set lease_until=now()-interval '1 second'");
    const next = (await db.query("select * from claim_support_push(null)")).rows;
    assert.equal(next[0].attempts, 2);
    assert.notEqual(next[0].lease_id, first[0].lease_id);
  } finally {
    await db.close();
  }
});
test("direct authenticated forged insert cannot enqueue and private tables/RPC deny browser roles", async () => {
  const db = await setup();
  try {
    await db.exec("update support_push_queue_settings set enabled=true;set role authenticated");
    await message(db);
    await db.exec("reset role");
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 0);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from support_push_deliveries"));
    await assert.rejects(db.query("select * from claim_support_push(null)"));
    await db.exec("reset role");
    await message(db, {
      sender_role: "admin",
      sender_user_id: "10000000-0000-4000-8000-000000000002",
    });
    await message(db, { sender_role: "user", sender_user_id: uid });
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 0);
  } finally {
    await db.close();
  }
});
test("identity survives renewal, changes owner/key, and eligibility revokes removed admin", async () => {
  const db = await setup();
  try {
    const before = (await db.query("select device_id from support_push_subscriptions")).rows[0]
      .device_id;
    await db.exec("update support_push_subscriptions set updated_at=now()");
    assert.equal(
      (await db.query("select device_id from support_push_subscriptions")).rows[0].device_id,
      before,
    );
    await db.exec(
      "update support_push_subscriptions set p256dh='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'",
    );
    assert.notEqual(
      (await db.query("select device_id from support_push_subscriptions")).rows[0].device_id,
      before,
    );
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db);
    assert.equal(
      (
        await db.query(
          "select support_push_eligible(j,s) ok from support_push_jobs j cross join support_push_subscriptions s",
        )
      ).rows[0].ok,
      true,
    );
    await db.exec("delete from user_roles");
    assert.equal(
      (
        await db.query(
          "select support_push_eligible(j,s) ok from support_push_jobs j cross join support_push_subscriptions s",
        )
      ).rows[0].ok,
      false,
    );
  } finally {
    await db.close();
  }
});
test("receipts require matching capability+expiry and preserve first timestamps", async () => {
  const db = await setup();
  try {
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db);
    const d = (await db.query("select * from claim_support_push(null)")).rows[0];
    await db.query(
      "update support_push_deliveries set receipt_token_hash='hash',receipt_expires_at=now()+interval '24 hours' where id=$1",
      [d.id],
    );
    const receipt = (token, received) =>
      db.query("select accept_support_push_receipt($1,$2,$3,null,null,null) ok", [
        d.id,
        token,
        received,
      ]);
    assert.equal((await receipt("wrong", 123)).rows[0].ok, false);
    assert.equal((await receipt("hash", 123)).rows[0].ok, true);
    await receipt("hash", 456);
    assert.equal(
      Number(
        (await db.query("select device_received_at from support_push_deliveries")).rows[0]
          .device_received_at,
      ),
      123,
    );
    await db.exec(
      "update support_push_deliveries set receipt_expires_at=now()-interval '1 second'",
    );
    assert.equal((await receipt("hash", 789)).rows[0].ok, false);
  } finally {
    await db.close();
  }
});
test("retry policy bounds errors, max attempts and respects Retry-After", () => {
  const { supportPushRetry } = questHarness().load("@/lib/chat/chat.push-queue.server");
  assert.equal(supportPushRetry(1, 503), 60000);
  assert.equal(supportPushRetry(2, null), 120000);
  assert.equal(supportPushRetry(3, 429, 700000), 700000);
  for (const status of [400, 401, 403, 404, 410, 201])
    assert.equal(supportPushRetry(1, status), null);
  assert.equal(supportPushRetry(5, 503), null);
});

test("missing fields and malformed JSON never enqueue or break unrelated inserts", async () => {
  const db = await setup();
  try {
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db, { msg_type: null });
    await message(db, { sender_role: null });
    await message(db, { game_code: null });
    await message(db, { conversation_id: "bad" });
    for (const text of ["null", "[]", "{broken", '"string"']) {
      await db.query("insert into game_signals(game_code,message) values($1,$2)", [
        `MSG_PAYLOAD:${room}`,
        text,
      ]);
    }
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("earlier retry capability remains valid and exhausted leases finalize", async () => {
  const db = await setup();
  try {
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db);
    const first = (await db.query("select * from claim_support_push(null)")).rows[0];
    await db.query(
      "update support_push_attempts set receipt_token_hash='old',receipt_expires_at=now()+interval '24 hours' where id=$1",
      [first.attempt_id],
    );
    await db.exec("update support_push_deliveries set lease_until=now()-interval '1 second'");
    const second = (await db.query("select * from claim_support_push(null)")).rows[0];
    assert.notEqual(first.attempt_id, second.attempt_id);
    assert.equal(
      (
        await db.query("select accept_support_push_receipt($1,$2,123,null,null,null) ok", [
          first.id,
          "old",
        ])
      ).rows[0].ok,
      true,
    );
    assert.equal((await db.query("select * from support_push_attempts")).rows.length, 2);
    await db.exec(
      "update support_push_deliveries set attempts=5,lease_until=now()-interval '1 second'",
    );
    assert.equal((await db.query("select * from claim_support_push(null)")).rows.length, 0);
    assert.equal(
      (await db.query("select state from support_push_deliveries")).rows[0].state,
      "failed",
    );
  } finally {
    await db.close();
  }
});

test("outbox rolls back atomically with its message; retention deletes test deliveries", async () => {
  const db = await setup();
  try {
    await db.exec("update support_push_queue_settings set enabled=true; begin");
    await message(db);
    await db.exec("rollback");
    assert.equal((await db.query("select * from support_push_jobs")).rows.length, 0);
    await db.exec(
      "insert into support_push_deliveries(endpoint,device_id,kind,created_at) values('test',gen_random_uuid(),'test',now()-interval '8 days');select cleanup_support_push_queue()",
    );
    assert.equal((await db.query("select * from support_push_deliveries")).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("sender name RPC uses saved server message and remains inaccessible to browser roles", async () => {
  const db = await setup();
  try {
    await db.exec(
      await fs.readFile("supabase/migrations/20261018010000_support_push_sender.sql", "utf8"),
    );
    await db.exec("update support_push_queue_settings set enabled=true");
    await message(db, { sender_name: "Khách test" });
    assert.equal(
      (await db.query("select support_push_sender_name($1) as name", [mid])).rows[0].name,
      "Khách test",
    );
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select support_push_sender_name($1)", [mid]));
  } finally {
    await db.close();
  }
});
