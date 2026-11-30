# Community Reminder API

A standalone backend sample adapted from the scheduled-job workflow I worked on for the SDY community web app. It takes a request to schedule a reminder, stores it in PostgreSQL and records a receipt once the reminder becomes due. PGlite runs PostgreSQL locally, so reviewers can run the demo without a database account or API key.

## Run locally

Requires Node.js 22.18 or newer.

```sh
npm ci
npm run typecheck
npm test
npm start
```

The API listens on `http://127.0.0.1:3000` and stores demo data in `.demo-data/`. Tests start with a fresh in-memory database.

| Method and path | Behavior |
| --- | --- |
| `POST /reminders` | Schedule a reminder with `title` and `scheduledAt`. Use an ISO 8601 timestamp with a timezone. |
| `GET /reminders` | List up to 50 reminders in scheduled order. Add `?q=agenda` to search by title. |
| `DELETE /reminders/:id` | Cancel a reminder while it is still scheduled. |
| `POST /reminders/dispatch` | Process up to 25 due reminders and return simulated delivery receipts. |

For a reminder that is due immediately, use a timestamp in the past.

```sh
curl -X POST http://127.0.0.1:3000/reminders \
  -H 'Content-Type: application/json' \
  -d '{"title":"Send meeting agenda","scheduledAt":"2020-01-01T09:00:00+07:00"}'
curl -X POST http://127.0.0.1:3000/reminders/dispatch
curl http://127.0.0.1:3000/reminders
```

## How dispatch works

- [The database schema](db/schema.sql) stores timezone-aware timestamps and indexes scheduled reminders for the due query.
- [The search helper](src/search-input.ts) comes from SDY and is reused here to validate search input and escape literal SQL pattern characters. Both query values are parameterized in the repository code.
- [The dispatch query](src/reminders.ts) selects due rows with `FOR UPDATE SKIP LOCKED`. The status change and receipt insert execute in the same SQL statement, so an operation that fails partway cannot leave a dispatched reminder without a receipt. A retry skips reminders already dispatched.
- [The integration test](test/reminders.test.ts) sends requests through Fastify, checks timezone normalization, runs overlapping dispatch requests and verifies that only the due, active reminder produces a receipt.

The dispatch endpoint represents a worker tick and records a demo receipt. Running this as a shared service would also require authentication, a worker schedule and a delivery provider.
