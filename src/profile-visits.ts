import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

export const sampleProfile = '11111111-1111-4111-8111-111111111111';
export const secondProfile = '22222222-2222-4222-8222-222222222222';
const paths = { ranking: '/profiles/rankings', receipt: '/profiles/:id/visit-ticket', visits: '/profiles/visits' };
const expiryMs = 10 * 60_000;
const ticketSchema = z.object({ id: z.uuid(), hash: z.string().regex(/^[a-f0-9]{64}$/), day: z.iso.date(), expiry: z.number().int() });
const vietnamDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
});

export async function loadProfileVisits(db: PGlite) {
  await db.exec(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
  END $$;
  CREATE TABLE IF NOT EXISTS profile_music_links (player_id uuid PRIMARY KEY, verified_at timestamptz NOT NULL);`);
  await db.exec(await readFile(new URL('../db/profile-visits.sql', import.meta.url), 'utf8'));
  await db.query(`INSERT INTO profile_music_links VALUES ($1, '2020-01-01'), ($2, '2020-01-02')
    ON CONFLICT DO NOTHING`, [sampleProfile, secondProfile]);
}

export function registerProfileVisits(app: FastifyInstance, db: PGlite) {
  const signingKey = randomBytes(32);
  const hmac = (value: string) => createHmac('sha256', signingKey).update(value).digest();

  app.get(paths.ranking, async () => {
    const result = await db.query<{ rankings: unknown }>('SELECT profile_visit_rankings(6) AS rankings');
    return { rankings: result.rows[0].rankings };
  });

  app.post<{ Params: { id: string }; Body: { viewer: string } }>(paths.receipt, {
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } },
      body: { type: 'object', required: ['viewer'], properties: { viewer: { type: 'string', minLength: 1, maxLength: 64 } } },
    },
  }, async (request, reply) => {
    const { id } = request.params;
    const found = await db.query('SELECT 1 FROM profile_music_links WHERE player_id = $1', [id]);
    if (found.rows.length === 0) return reply.code(404).send({ error: 'Unknown sample profile.' });
    const now = Date.now();
    const day = vietnamDay.format(now);
    const payload = { id, day, hash: hmac(`viewer:${day}:${request.body.viewer}`).toString('hex'), expiry: now + expiryMs };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return { ticket: `${body}.${hmac(`ticket:${body}`).toString('hex')}` };
  });

  app.post<{ Body: { ticket: string } }>(paths.visits, {
    schema: { body: { type: 'object', required: ['ticket'], properties: {
      ticket: { type: 'string', maxLength: 512, pattern: '^[A-Za-z0-9_-]+\\.[a-f0-9]{64}$' },
    } } },
  }, async (request, reply) => {
    const [body, signature] = request.body.ticket.split('.');
    if (!timingSafeEqual(Buffer.from(signature, 'hex'), hmac(`ticket:${body}`))) {
      return reply.code(400).send({ error: 'Invalid visit ticket.' });
    }
    const ticket = ticketSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    const now = Date.now();
    if (ticket.expiry <= now || ticket.day !== vietnamDay.format(now)) {
      return reply.code(400).send({ error: 'Expired visit ticket.' });
    }
    const result = await db.query<{ visit: unknown }>('SELECT record_profile_visit($1, $2, $3) AS visit',
      [ticket.id, ticket.hash, ticket.day]);
    return result.rows[0].visit;
  });
}
