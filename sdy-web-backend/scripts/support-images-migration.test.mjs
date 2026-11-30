import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("support image migration: private storage, RLS, service quota and atomic boundaries", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(id uuid, bucket_id text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT ALL ON storage.objects TO anon,authenticated; CREATE POLICY broad_existing_policy ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);",
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261013110000_support_images.sql", "utf8"),
    );
    const bucket = (await db.query("SELECT * FROM storage.buckets")).rows[0];
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 350 * 1024);
    const privileges = (
      await db.query(
        "SELECT has_table_privilege('authenticated','public.support_image_quotas','SELECT') AS read, has_function_privilege('anon','public.consume_support_image_quota(uuid)','EXECUTE') AS execute",
      )
    ).rows[0];
    assert.equal(privileges.read, false);
    assert.equal(privileges.execute, false);
    assert.equal(
      (await db.query("SELECT relrowsecurity FROM pg_class WHERE relname='support_image_quotas'"))
        .rows[0].relrowsecurity,
      true,
    );
    const id = "11111111-1111-4111-8111-111111111111";
    const attempts = await Promise.all(
      Array.from({ length: 31 }, () =>
        db.query("SELECT consume_support_image_quota($1) AS allowed", [id]),
      ),
    );
    assert.equal(attempts.filter((r) => r.rows[0].allowed).length, 30);
    await db.query(
      "UPDATE support_image_quotas SET window_start = now() - interval '1 hour' WHERE conversation_id=$1",
      [id],
    );
    assert.equal(
      (await db.query("SELECT consume_support_image_quota($1) AS allowed", [id])).rows[0].allowed,
      true,
    );
    await db.exec(
      "INSERT INTO storage.objects(bucket_id) VALUES ('support-images'),('other'); SET ROLE authenticated;",
    );
    assert.equal(
      (await db.query("SELECT bucket_id FROM storage.objects")).rows
        .map((r) => r.bucket_id)
        .join(","),
      "other",
    );
    await assert.rejects(
      db.query("INSERT INTO storage.objects(bucket_id) VALUES ('support-images')"),
    );
    await assert.rejects(
      db.query("UPDATE storage.objects SET bucket_id='support-images' WHERE bucket_id='other'"),
    );
    assert.equal(
      (await db.query("DELETE FROM storage.objects WHERE bucket_id='support-images' RETURNING *"))
        .rows.length,
      0,
    );
    await db.exec("RESET ROLE;");
  } finally {
    await db.close();
  }
});
