import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { PGlite } from '@electric-sql/pglite';
import { Reminders } from './reminders.ts';
import { searchNameSchema } from './search-input.ts';
import { loadProfileVisits, registerProfileVisits } from './profile-visits.ts';

type ScheduleBody = { title: string; scheduledAt: string };

export async function buildApp({
  dataDir,
  clock = () => new Date(),
  sampleProfiles = false,
}: { dataDir?: string; clock?: () => Date; sampleProfiles?: boolean } = {}) {
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  const app = Fastify();
  const db = await PGlite.create(dataDir);
  app.addHook('onClose', async () => db.close());

  try {
    await db.exec(schema);
    if (sampleProfiles) await loadProfileVisits(db);
  } catch (error) {
    await app.close();
    throw error;
  }

  const reminders = new Reminders(db);

  app.get<{ Querystring: { q?: string } }>('/reminders', {
    schema: { querystring: { type: 'object', properties: { q: { type: 'string' } } } },
  }, async (request, reply) => {
    if (request.query.q === undefined) return reminders.list();
    const query = searchNameSchema.safeParse(request.query.q);
    if (!query.success) return reply.code(400).send({ error: 'Enter a search of 3–64 characters.' });
    return reminders.list(query.data);
  });

  app.post<{ Body: ScheduleBody }>('/reminders', {
    schema: {
      body: {
        type: 'object',
        required: ['title', 'scheduledAt'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
          scheduledAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  }, async (request, reply) => {
    const { title, scheduledAt } = request.body;
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime())) {
      return reply.code(400).send({ error: 'Provide an ISO 8601 timestamp with a timezone.' });
    }
    const reminder = await reminders.schedule(title.trim(), when);
    return reply.code(201).send(reminder);
  });

  app.delete<{ Params: { id: string } }>('/reminders/:id', {
    schema: {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', format: 'uuid' } },
      },
    },
  }, async (request, reply) => {
    if (await reminders.cancel(request.params.id)) return reply.code(204).send();
    return reply.code(409).send({ error: 'The reminder does not exist or is no longer scheduled.' });
  });

  app.post('/reminders/dispatch', async () => ({ receipts: await reminders.dispatchDue(clock()) }));
  if (sampleProfiles) registerProfileVisits(app, db);
  return app;
}
