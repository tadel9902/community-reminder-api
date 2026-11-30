import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Local preview uses the same SQL functions, with real local visits, isolated from the live DB.
const state = globalThis as unknown as { __sdyVisitDatabase?: Promise<PGlite> };
async function database() {
  if (!state.__sdyVisitDatabase)
    state.__sdyVisitDatabase = (async () => {
      const db = new PGlite(resolve(".codex-profile-visits.local"));
      await db.exec(`do $$ begin
      if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select from pg_roles where rolname='service_role') then create role service_role; end if;
    end $$;
    create table if not exists profile_music_links(player_id uuid primary key,verified_at timestamptz not null);`);
      await db.exec(
        await readFile(resolve("supabase/migrations/20261026140000_profile_visits.sql"), "utf8"),
      );
      return db;
    })().catch((error) => {
      delete state.__sdyVisitDatabase;
      throw error;
    });
  return state.__sdyVisitDatabase;
}
export async function seedLocalVerified(links: { player_id: string; verified_at: string }[]) {
  const db = await database();
  await db.transaction(async (tx) => {
    await tx.exec("delete from profile_music_links");
    for (const link of links)
      await tx.query("insert into profile_music_links values($1,$2)", [
        link.player_id,
        link.verified_at,
      ]);
  });
}
export async function localVisitRpc(
  operation: "summary" | "record" | "rankings",
  args: Record<string, string | number>,
) {
  const db = await database();
  if (operation === "record")
    return (
      await db.query<{ value: unknown }>("select record_profile_visit($1,$2,$3) value", [
        args["player"],
        args["hash"],
        args["day"],
      ])
    ).rows[0]?.value;
  if (operation === "summary")
    return (
      await db.query<{ value: unknown }>("select profile_visit_summary($1) value", [args["player"]])
    ).rows[0]?.value;
  return (
    await db.query<{ value: unknown }>("select profile_visit_rankings($1) value", [
      args["limit"] ?? 6,
    ])
  ).rows[0]?.value;
}
