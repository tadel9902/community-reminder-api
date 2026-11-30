import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { escapeSearchPattern } from './search-input.ts';

type Reminder = {
  id: string;
  title: string;
  scheduledAt: Date;
  status: 'scheduled' | 'dispatched' | 'cancelled';
};

export class Reminders {
  readonly db: PGlite;

  constructor(db: PGlite) {
    this.db = db;
  }

  async schedule(title: string, scheduledAt: Date) {
    const result = await this.db.query<Reminder>(
      `INSERT INTO reminders (id, title, scheduled_at)
       VALUES ($1, $2, $3)
       RETURNING id, title, scheduled_at AS "scheduledAt", status`,
      [randomUUID(), title, scheduledAt.toISOString()],
    );
    return result.rows[0];
  }

  async list(search?: string) {
    const result = await this.db.query<Reminder>(
      `SELECT id, title, scheduled_at AS "scheduledAt", status
       FROM reminders WHERE $1::text IS NULL OR title ILIKE $1::text
       ORDER BY scheduled_at, id LIMIT 50`,
      [search === undefined ? null : `%${escapeSearchPattern(search)}%`],
    );
    return result.rows;
  }

  async cancel(id: string) {
    const result = await this.db.query(
      `UPDATE reminders SET status = 'cancelled'
       WHERE id = $1 AND status = 'scheduled' RETURNING id`,
      [id],
    );
    return result.rows.length > 0;
  }

  async dispatchDue(now: Date) {
    // The status update and receipt are one database operation. A retry sees
    // only reminders that are still scheduled.
    const result = await this.db.query<{ reminderId: string; dispatchedAt: Date }>(
      `WITH due AS (
         SELECT id FROM reminders
         WHERE status = 'scheduled' AND scheduled_at <= $1::timestamptz
         ORDER BY scheduled_at, id LIMIT 25
         FOR UPDATE SKIP LOCKED
       ), dispatched AS (
         UPDATE reminders SET status = 'dispatched'
         FROM due WHERE reminders.id = due.id
         RETURNING reminders.id
       )
       INSERT INTO delivery_receipts (reminder_id, dispatched_at)
       SELECT id, $1::timestamptz FROM dispatched
       RETURNING reminder_id AS "reminderId", dispatched_at AS "dispatchedAt"`,
      [now.toISOString()],
    );
    return result.rows;
  }
}
