import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';

const now = '2030-01-01T12:00:00.000Z';

async function schedule(app: FastifyInstance, title: string, scheduledAt = now) {
  const response = await app.inject({ method: 'POST', url: '/reminders', payload: { title, scheduledAt } });
  assert.equal(response.statusCode, 201, response.body);
  return response.json<{ id: string; status: string; scheduledAt: string }>();
}

test('validates input and records exactly one receipt for a due reminder', async (t) => {
  const app = await buildApp({ clock: () => new Date(now) });
  t.after(() => app.close());

  const invalid = await app.inject({
    method: 'POST', url: '/reminders', payload: { title: ' ', scheduledAt: 'tomorrow' },
  });
  assert.equal(invalid.statusCode, 400);

  const due = await schedule(app, 'Community meeting', '2030-01-01T19:00:00+07:00');
  assert.equal(due.scheduledAt, now);
  assert.equal(due.status, 'scheduled');

  const future = await schedule(app, 'Send next agenda', '2030-01-01T12:00:01Z');
  const cancelled = await schedule(app, 'Cancelled meeting');
  const cancellation = await app.inject({ method: 'DELETE', url: `/reminders/${cancelled.id}` });
  assert.equal(cancellation.statusCode, 204);

  const dispatch = () => app.inject({ method: 'POST', url: '/reminders/dispatch' });
  const responses = await Promise.all([dispatch(), dispatch()]);
  for (const response of responses) assert.equal(response.statusCode, 200, response.body);
  const receipts = responses.flatMap((response) => response.json().receipts);
  assert.deepEqual(receipts, [{ reminderId: due.id, dispatchedAt: now }]);
  assert.deepEqual((await dispatch()).json(), { receipts: [] });

  const lateCancellation = await app.inject({ method: 'DELETE', url: `/reminders/${due.id}` });
  assert.equal(lateCancellation.statusCode, 409);

  const listing = await app.inject({ method: 'GET', url: '/reminders' });
  assert.equal(listing.statusCode, 200);
  const statuses = Object.fromEntries(
    listing.json<{ id: string; status: string }[]>().map(({ id, status }) => [id, status]),
  );
  assert.deepEqual(statuses, {
    [cancelled.id]: 'cancelled', [due.id]: 'dispatched', [future.id]: 'scheduled',
  });
});

test('search treats percent and underscore as literal characters', async (t) => {
  const app = await buildApp();
  t.after(() => app.close());
  const exact = await schedule(app, 'Goal 100%_done');
  await schedule(app, 'Goal 100xydone');
  const search = await app.inject({ method: 'GET', url: '/reminders?q=100%25_done' });
  assert.equal(search.statusCode, 200, search.body);
  assert.deepEqual(search.json<{ id: string }[]>().map(({ id }) => id), [exact.id]);
  assert.equal((await app.inject({ method: 'GET', url: '/reminders?q=x' })).statusCode, 400);
});
