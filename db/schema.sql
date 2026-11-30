CREATE TABLE IF NOT EXISTS reminders (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'dispatched', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS reminders_due_idx
  ON reminders (scheduled_at, id) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS delivery_receipts (
  reminder_id uuid PRIMARY KEY REFERENCES reminders (id),
  dispatched_at timestamptz NOT NULL
);
