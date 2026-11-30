import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { buildApp } from '../src/app.ts';
import { loadProfileVisits, sampleProfile, secondProfile } from '../src/profile-visits.ts';

test('a signed profile visit updates ranking once even with simultaneous replay', async (t) => {
  const app = await buildApp({ sampleProfiles: true });
  t.after(() => app.close());
  const ranks = async () => (await app.inject('/profiles/rankings')).json().rankings;
  assert.equal((await ranks())[0].playerId, secondProfile);

  const issue = await app.inject({ method: 'POST', url: `/profiles/${sampleProfile}/visit-ticket`, payload: { viewer: 'example-viewer' } });
  assert.equal(issue.statusCode, 200, issue.body);
  const { ticket } = issue.json<{ ticket: string }>();
  const record = (candidate: string) => app.inject({ method: 'POST', url: '/profiles/visits', payload: { ticket: candidate } });
  const invalid = await record(ticket.slice(0, -1) + (ticket.endsWith('0') ? '1' : '0'));
  assert.equal(invalid.statusCode, 400);
  const results = await Promise.all(Array.from({ length: 8 }, () => record(ticket)));
  for (const response of results) assert.equal(response.statusCode, 200, response.body);
  assert.equal(results.filter((response) => response.json().counted).length, 1);
  assert.deepEqual((await ranks())[0], { playerId: sampleProfile, visits7d: 1, rank: 1 });
});

test('the original migration restricts direct writes and counts seven calendar days', async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());
  await loadProfileVisits(db);
  await db.query(`INSERT INTO profile_visit_daily (player_id, visit_day, viewer_hash)
    VALUES ($1, (now() at time zone 'Asia/Ho_Chi_Minh')::date - 6, $2),
           ($1, (now() at time zone 'Asia/Ho_Chi_Minh')::date - 7, $3)`, [sampleProfile, 'a'.repeat(64), 'b'.repeat(64)]);

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    await assert.rejects(db.query('SELECT * FROM profile_visit_daily'), /permission denied/);
    await assert.rejects(db.query('SELECT profile_visit_rankings(6)'), /permission denied/);
    await db.exec('RESET ROLE');
  }
  await db.exec('SET ROLE service_role');
  const data = await db.query<{ result: { visits7d: number } }>('SELECT profile_visit_summary($1) AS result', [sampleProfile]);
  assert.equal(data.rows[0].result.visits7d, 1);
});
