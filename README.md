# SDY Backend Engineering Portfolio

SDY is a community web app built with TanStack Start and Supabase. Its backend handles administration, player search, account verification, live support, and scheduled clan operations. The tables below map the production features, with links to the code reviewers can run in this repository.

The original backend source is in [`sdy-web-backend/`](sdy-web-backend/README.md). It includes all committed SDY Web domain and Supabase integration modules, HTTP routes, server entry points, 51 SQL migrations, the support push Edge Function, and selected original tests. The repository root contains two runnable examples that use PGlite and synthetic records.

| Review area | Start here |
| --- | --- |
| Profile views and rankings | [Original PostgreSQL migration](db/profile-visits.sql) and [HTTP integration test](test/profile-visits.test.ts) |
| Job dispatch and retry | [Atomic dispatch query](src/reminders.ts) and [integration test](test/reminders.test.ts) |
| Search input and database queries | [Original search helper](src/search-input.ts) and [API routes](src/app.ts) |

## Admin CRM in SDY

| Admin area | Tasks handled by the backend |
| --- | --- |
| [Live Support sticker library](sdy-web-backend/src/lib/chat/chat.sticker-library.functions.ts) | List available stickers, retrieve a sticker file, upload new library entries, and delete entries. |
| [AutoSkip license keys](sdy-web-backend/src/lib/admin/admin-keys.functions.ts) | Return key statistics, filter and page the key list, generate keys, extend expiry dates, revoke access, and delete keys. |
| [Site-wide announcements](sdy-web-backend/src/lib/announcement/announcement.admin.functions.ts) | Load the editorial workspace, save drafts, manage image assets, publish immediately or on a schedule, cancel a scheduled release, and enable or disable the active announcement. |
| [HeSai announcements](sdy-web-backend/supabase/migrations/20261017090000_hesai_announcements.sql) | Run the same announcement workflow in a separate HeSai scope so its drafts, versions, and schedule are independent of site-wide announcements. |
| [Player synchronization](sdy-web-backend/src/lib/admin/admin-sync.server.ts) | Show sync progress, refresh one player or a batch, manage the scheduled sync, hold or release the manual sync lock, and record execution results. |
| [About profile](sdy-web-backend/src/lib/about/about.functions.ts) | Read and update the public profile, skills, and displayed status. |
| [HeSai Bot licensing](sdy-web-backend/src/lib/hesai/hesai.server.ts) | List customer licenses with player profile data, add a license, enable or disable it, extend its expiry, remove it, and verify eligibility from the client. |
| [Clan Bot administration](sdy-web-backend/src/lib/clan-bot/clan-bot.admin.server.ts) | Inspect and save a clan key, enable or disable the integration, verify access, and retrieve clan members. |

## Other SDY backend workflows

| Area | Tasks handled by the backend |
| --- | --- |
| [Authentication and roles](sdy-web-backend/src/integrations/supabase) | Resolve login identifiers, read account information, attach the user's Supabase session, enforce server-side role checks, and protect server mutations with CSRF middleware. |
| [Live Support and push delivery](sdy-web-backend/src/lib/chat) | Create conversations, paginate and send messages, track unread state, load the admin inbox, block or unblock access, and handle requests to remove an old username. Manage device subscriptions, queue push deliveries, and track receipt and display status. |
| [AutoSkip Basic and Premium](sdy-web-backend/src/lib/autoskip) | Activate and remove access keys, configure clans, verify clan leaders, read member and XP data, collect votes, schedule quests, and record activity. The worker logic handles execution state, retries, and recovery after interruption. |
| [Player search](sdy-web-backend/src/lib/search) and [abuse controls](sdy-web-backend/src/lib/search-protection) | Search current or previous names, suggest matches, retrieve player details, enforce search budgets, and let admins review abuse reports and apply blocks. The local reminders API reuses the [search-input helper](src/search-input.ts). |
| [Verified player profiles](sdy-web-backend/src/lib/profile-music) | Issue and verify profile-link challenges, handle transfers and unlinking, manage music and colors, and deliver verification notices. Count unique profile views and rank verified profiles via the [original PostgreSQL migration](db/profile-visits.sql). |
| [Server](sdy-web-backend/src/server.ts) and [database infrastructure](sdy-web-backend/supabase) | Run TanStack server functions and HTTP routes, integrate Supabase Auth, PostgreSQL, and Storage, enforce row-level access policies, run cron jobs, and process push work in a Supabase Edge Function. |

Use the [backend review guide](sdy-web-backend/README.md#run-the-backend-tests) to run CRM, support, licensing, and worker tests against the extracted source. The standalone examples below exercise API validation, database constraints, request replay, permissions, and scheduled work.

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
- [The search helper](src/search-input.ts) comes from SDY and is reused here to validate search input and escape literal SQL pattern characters. The database query binds search patterns as parameters.
- [The dispatch query](src/reminders.ts) selects due rows with `FOR UPDATE SKIP LOCKED`. The status change and receipt insert execute in the same SQL statement, so an operation that fails partway cannot leave a dispatched reminder without a receipt. A retry skips reminders already dispatched.
- [The integration test](test/reminders.test.ts) sends requests through Fastify, checks timezone normalization, runs overlapping dispatch requests and verifies that only the due, active reminder produces a receipt.

The dispatch endpoint represents a worker tick and records a demo receipt. Running this as a shared service would also require authentication, a worker schedule and a delivery provider.
