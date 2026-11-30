# SDY Backend Engineering Portfolio

This repository shows backend work from the SDY community web app through two runnable flows. The profile-ranking module uses the original PostgreSQL migration with an isolated server adapter. The reminders API adapts the scheduled-job workflow into a local example. PGlite runs PostgreSQL locally with synthetic records.

| Review area | Start here |
| --- | --- |
| Profile views and rankings | [Original PostgreSQL migration](db/profile-visits.sql) and [HTTP integration test](test/profile-visits.test.ts) |
| Job dispatch and retry | [Atomic dispatch query](src/reminders.ts) and [integration test](test/reminders.test.ts) |
| Search input and database queries | [Original search helper](src/search-input.ts) and [API routes](src/app.ts) |

## Run locally

Requires Node.js 22.18 or newer.

```sh
npm ci
npm run typecheck
npm test
npm start
```

The API listens on `http://127.0.0.1:3000` and stores demo data in `.demo-data/`. Tests start with a fresh in-memory database.

## Profile view rankings

1. `GET /profiles/rankings` returns a ranked list of the sample profiles by distinct visits over seven Vietnam calendar days.
2. `POST /profiles/11111111-1111-4111-8111-111111111111/visit-ticket` accepts `{"viewer":"demo-viewer"}` and returns a short-lived signed ticket. The local adapter uses a synthetic viewer ID and a randomly generated signing key.
3. `POST /profiles/visits` accepts `{"ticket":"<ticket from step 2>"}`. Send it twice to see the first result report `counted: true` and the retry report `counted: false`.

The migration enforces one visit per profile, viewer hash and calendar day. The rankings query joins visit counts with verified profiles and resolves ties deterministically. The migration also limits retention work and restricts direct table and function access to the server role. Tests cover request replay, invalid signatures, the seven-day boundary and access checks.

## Scheduled reminders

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

### How dispatch works

- [The database schema](db/schema.sql) stores timezone-aware timestamps and indexes scheduled reminders for the due query.
- [The search helper](src/search-input.ts) comes from SDY and is reused here to validate search input and escape literal SQL pattern characters. Both query values are parameterized in the repository code.
- [The dispatch query](src/reminders.ts) selects due rows with `FOR UPDATE SKIP LOCKED`. The status change and receipt insert execute in the same SQL statement, so an operation that fails partway cannot leave a dispatched reminder without a receipt. A retry skips reminders already dispatched.
- [The integration test](test/reminders.test.ts) sends requests through Fastify, checks timezone normalization, runs overlapping dispatch requests and verifies that only the due, active reminder produces a receipt.

The dispatch endpoint represents a worker tick and records a demo receipt. Running this as a shared service would also require authentication, a worker schedule and a delivery provider.
