import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("migration versions are unique so sticker setup cannot be shadowed by another feature", async () => {
  const names = (await fs.readdir("supabase/migrations")).filter((name) => name.endsWith(".sql"));
  const versions = names.map((name) => name.split("_")[0]);
  assert.equal(
    new Set(versions).size,
    versions.length,
    "Each SQL migration must have a unique version",
  );
});

test("sticker library migration keeps table/storage private while allowing Lottie attachments", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); CREATE TABLE storage.objects(id uuid, bucket_id text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT ALL ON storage.objects TO anon,authenticated; CREATE POLICY broad_existing_policy ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);",
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261013110000_support_images.sql", "utf8"),
    );
    await db.exec(
      await fs.readFile("supabase/migrations/20261019020000_support_stickers.sql", "utf8"),
    );
    const { rows } = await db.query("SELECT * FROM storage.buckets ORDER BY id");
    assert.equal(rows.length, 2);
    for (const bucket of rows) {
      assert.equal(bucket.public, false);
      assert.equal(Number(bucket.file_size_limit), 524288);
    }
    assert.deepEqual(rows[0].allowed_mime_types, ["image/jpeg", "application/zip"]);
    assert.deepEqual(rows[1].allowed_mime_types, ["application/zip"]);
    assert.equal(
      (await db.query("SELECT relrowsecurity FROM pg_class WHERE relname='support_stickers'"))
        .rows[0].relrowsecurity,
      true,
    );
    await db.exec(
      "INSERT INTO storage.objects(bucket_id) VALUES ('support-stickers'),('support-images'),('other'); SET ROLE authenticated;",
    );
    await assert.rejects(db.query("SELECT * FROM support_stickers"));
    await assert.rejects(
      db.query(
        "INSERT INTO support_stickers(name,path,bytes,width,height) VALUES ('bad','x.lottie',1,1,1)",
      ),
    );
    assert.deepEqual(
      (await db.query("SELECT bucket_id FROM storage.objects")).rows.map((r) => r.bucket_id),
      ["other"],
    );
    await assert.rejects(
      db.query("INSERT INTO storage.objects(bucket_id) VALUES ('support-stickers')"),
    );
    assert.equal(
      (await db.query("DELETE FROM storage.objects WHERE bucket_id='support-stickers' RETURNING *"))
        .rows.length,
      0,
    );
    await db.exec("RESET ROLE;");
    await db.exec(
      "INSERT INTO support_stickers(name,path,bytes,width,height) VALUES ('Vector','11111111-1111-4111-8111-111111111111.lottie',12000,700,700)",
    );
    await assert.rejects(db.query("UPDATE support_stickers SET width=2049"));
  } finally {
    await db.close();
  }
});
