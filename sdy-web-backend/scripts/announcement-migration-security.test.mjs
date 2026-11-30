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

test("migration preserves legacy text, identity, enabled flag and dismissal timestamp", async () => {
  const h = await fixture();
  try {
    const version = await h.active();
    assert.equal(version.announcement_id, legacyId);
    assert.equal(version.version, 1);
    assert.equal(version.payload.document.content.length, 3);
    assert.equal(version.payload.document.content[0].content[0].text, "Dòng một");
    assert.equal(Date.parse(version.legacy_updated_at), Date.parse("2026-10-13T12:00:00Z"));
    const bucket = (await h.db.query("SELECT * FROM storage.buckets")).rows[0];
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 358400);
  } finally {
    await h.db.close();
  }
});

test("saving drafts does not change the live version and stale saves are rejected", async () => {
  const h = await fixture();
  try {
    const old = await h.workspace();
    const draft = { ...old.state.draft, title: "Chỉ nháp" };
    await h.manage("draft", draft);
    assert.equal((await h.active()).payload.title, "Cũ");
    assert.equal((await h.workspace()).state.draft.title, "Chỉ nháp");
    await assert.rejects(
      h.manage("draft", draft, { expected: old.state.draft_updated_at }),
      /Draft changed/,
    );
    await h.manage("publish", draft);
    assert.equal((await h.active()).version, 2);
    assert.equal((await h.active()).published_by, actor);
  } finally {
    await h.db.close();
  }
});

test("scheduled publication keeps old version, expiry never resurrects old content", async () => {
  const h = await fixture();
  try {
    const payload = { ...(await h.workspace()).state.draft, title: "Mới" };
    await h.manage("publish", payload, {
      start: new Date(Date.now() + 3600000).toISOString(),
      end: new Date(Date.now() + 7200000).toISOString(),
    });
    assert.equal((await h.active()).version, 1);
    await assert.rejects(h.manage("publish", payload), /Cancel the pending schedule/);
    const scheduled = (await h.workspace()).versions[0];
    await h.db.query(
      "UPDATE announcement_versions SET starts_at=now()-interval '1 minute' WHERE id=$1",
      [scheduled.id],
    );
    assert.equal((await h.active()).version, 2);
    await h.db.query(
      "UPDATE announcement_versions SET ends_at=now()-interval '1 second' WHERE id=$1",
      [scheduled.id],
    );
    assert.equal(await h.active(), null);
  } finally {
    await h.db.close();
  }
});

test("schedule cancellation and global pause preserve draft and current identity", async () => {
  const h = await fixture();
  try {
    const payload = (await h.workspace()).state.draft;
    await h.manage("publish", payload, { start: new Date(Date.now() + 3600000).toISOString() });
    await h.manage("cancel", null, { version: (await h.workspace()).versions[0].id });
    assert.equal((await h.active()).version, 1);
    await h.manage("toggle", null, { enabled: false });
    assert.equal(await h.active(), null);
    await h.manage("toggle", null, { enabled: true });
    assert.equal((await h.active()).version, 1);
    await assert.rejects(
      h.manage("publish", payload, { end: "2020-01-01T00:00:00Z" }),
      /End must follow start/,
    );
  } finally {
    await h.db.close();
  }
});

test("browser roles cannot read drafts, versions or private assets even under broad storage policies", async () => {
  const h = await fixture();
  try {
    await h.db.exec("INSERT INTO storage.objects VALUES ('announcement-images'),('other')");
    for (const role of ["anon", "authenticated"]) {
      await h.db.exec(`SET ROLE ${role}`);
      for (const table of ["announcement_state", "announcement_versions", "announcement_assets"])
        await assert.rejects(h.db.query(`SELECT * FROM ${table}`), /permission denied/);
      for (const rpc of ["announcement_workspace", "active_announcement_version"])
        await assert.rejects(h.db.query(`SELECT ${rpc}()`), /permission denied/);
      await assert.rejects(
        h.db.query("SELECT manage_announcement('toggle',null,$1,null,null,null,null,true)", [
          actor,
        ]),
        /permission denied/,
      );
      assert.equal((await h.db.query("SELECT * FROM storage.objects")).rows.length, 1);
      await assert.rejects(
        h.db.query("INSERT INTO storage.objects VALUES ('announcement-images')"),
      );
      await h.db.exec("RESET ROLE");
    }
  } finally {
    await h.db.close();
  }
});

test("concurrent scheduling creates a single revision and preserves local time as UTC", async () => {
  const h = await fixture();
  try {
    const workspace = await h.workspace();
    const extra = {
      expected: workspace.state.draft_updated_at,
      start: "2030-12-01T10:30:00+07:00",
    };
    const results = await Promise.allSettled([
      h.manage("publish", workspace.state.draft, extra),
      h.manage("publish", workspace.state.draft, extra),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const next = await h.workspace();
    assert.equal(next.versions.length, 2);
    assert.equal(Date.parse(next.versions[0].starts_at), Date.parse("2030-12-01T03:30:00Z"));
    assert.equal((await h.active()).version, 1);
  } finally {
    await h.db.close();
  }
});
