import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const actor = "22222222-2222-4222-8222-222222222222";
const legacyId = "11111111-1111-4111-8111-111111111111";
async function fixture() {
  const db = new PGlite();
  await db.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(bucket_id text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT ALL ON storage.objects TO anon,authenticated; CREATE POLICY broad ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);",
  );
  await db.exec(
    await readFile("supabase/migrations/20260918120000_system_announcements.sql", "utf8"),
  );
  await db.query(
    "INSERT INTO system_announcements(id,title,content,is_active,created_at,updated_at) VALUES ($1,'Cũ',$2,true,'2026-10-12T12:00:00Z','2026-10-13T12:00:00Z')",
    [legacyId, "Dòng một\n\nDòng hai"],
  );
  await db.exec(
    await readFile("supabase/migrations/20261014110000_announcement_editor.sql", "utf8"),
  );
  await db.exec(
    await readFile("supabase/migrations/20261017090000_hesai_announcements.sql", "utf8"),
  );
  const workspace = async () =>
    (await db.query("SELECT announcement_workspace() AS data")).rows[0].data;
  const active = async () =>
    (await db.query("SELECT active_announcement_version() AS data")).rows[0].data;
  const manage = async (operation, payload, extra = {}) =>
    db.query("SELECT manage_announcement($1,$2::jsonb,$3,$4,$5,$6,$7,$8)", [
      operation,
      payload ? JSON.stringify(payload) : null,
      actor,
      extra.expected ?? (await workspace()).state.draft_updated_at,
      extra.start ?? null,
      extra.end ?? null,
      extra.version ?? null,
      extra.enabled ?? null,
    ]);
  return { db, workspace, active, manage };
}

test("HeSai starts disabled and has independent identity, draft and history", async () => {
  const h = await fixture();
  try {
    const web = await h.workspace();
    const hesai = (await h.db.query("SELECT hesai_announcement_workspace() AS data")).rows[0].data;
    assert.notEqual(hesai.state.announcement_id, web.state.announcement_id);
    assert.equal(hesai.state.enabled, false);
    assert.deepEqual(hesai.versions, []);
    assert.equal(
      (await h.db.query("SELECT active_hesai_announcement_version() AS data")).rows[0].data,
      null,
    );
    assert.equal((await h.active()).payload.title, "Cũ");
    assert.equal(web.versions.length, 1);
  } finally {
    await h.db.close();
  }
});

test("HeSai publications and schedules cannot mutate or cancel web versions", async () => {
  const h = await fixture();
  const workspace = async () =>
    (await h.db.query("SELECT hesai_announcement_workspace() AS data")).rows[0].data;
  const active = async () =>
    (await h.db.query("SELECT active_hesai_announcement_version() AS data")).rows[0].data;
  const manage = async (op, payload, extra = {}) =>
    h.db.query("SELECT manage_hesai_announcement($1,$2::jsonb,$3,$4,$5,$6,$7,$8)", [
      op,
      payload ? JSON.stringify(payload) : null,
      actor,
      extra.expected ?? (await workspace()).state.draft_updated_at,
      extra.start ?? null,
      extra.end ?? null,
      extra.version ?? null,
      extra.enabled ?? null,
    ]);
  try {
    const originalWeb = await h.workspace();
    const initial = await workspace();
    const payload = { ...initial.state.draft, title: "HeSai riêng" };
    await manage("draft", payload);
    await assert.rejects(
      manage("draft", payload, { expected: initial.state.draft_updated_at }),
      /Draft changed/,
    );
    assert.equal(await active(), null);
    await manage("publish", payload);
    await manage("toggle", null, { enabled: true });
    assert.equal((await active()).payload.title, "HeSai riêng");
    assert.deepEqual((await h.workspace()).state, originalWeb.state);
    assert.equal((await h.active()).payload.title, "Cũ");
    const future = new Date(Date.now() + 3600000).toISOString();
    await h.manage("publish", originalWeb.state.draft, { start: future });
    const webScheduled = (await h.workspace()).versions[0];
    await assert.rejects(
      manage("cancel", null, { version: webScheduled.id }),
      /no longer cancellable/,
    );
    await manage("publish", { ...payload, title: "Hẹn giờ" }, { start: future });
    const ownScheduled = (await workspace()).versions[0];
    await assert.rejects(
      h.manage("cancel", null, { version: ownScheduled.id }),
      /no longer cancellable/,
    );
    await manage("cancel", null, { version: ownScheduled.id });
    assert.equal((await active()).payload.title, "HeSai riêng");
    await manage("toggle", null, { enabled: false });
    assert.equal(await active(), null);
    assert.equal((await h.active()).payload.title, "Cũ");
    assert.equal((await h.workspace()).versions[0].cancelled_at, null);
  } finally {
    await h.db.close();
  }
});

test("HeSai RPCs and tables deny direct anonymous and authenticated access", async () => {
  const h = await fixture();
  try {
    for (const role of ["anon", "authenticated"]) {
      await h.db.exec(`SET ROLE ${role}`);
      for (const sql of [
        "SELECT * FROM hesai_announcement_state",
        "SELECT * FROM hesai_announcement_versions",
        "SELECT hesai_announcement_workspace()",
        "SELECT active_hesai_announcement_version()",
        "SELECT manage_hesai_announcement('toggle',NULL,'22222222-2222-4222-8222-222222222222')",
      ])
        await assert.rejects(h.db.query(sql), /permission denied/);
      await h.db.exec("RESET ROLE");
    }
    const rls = await h.db.query(
      "SELECT relrowsecurity FROM pg_class WHERE relname IN ('hesai_announcement_state','hesai_announcement_versions')",
    );
    assert.equal(rls.rows.length, 2);
    assert.ok(rls.rows.every((row) => row.relrowsecurity));
  } finally {
    await h.db.close();
  }
});
