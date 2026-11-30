# SDY Web backend source

This snapshot comes from source commit `7374653`. It contains the committed web backend and the local dependencies needed by the included test harness. TanStack Start server functions are under `src/lib/`. Direct HTTP handlers are under `src/routes/api/`.

## Where to start

| Workflow | Starting point | What to inspect |
| --- | --- | --- |
| Admin CRM | [Key management](src/lib/admin/admin-keys.functions.ts), [HeSai licensing](src/lib/hesai/hesai.functions.ts), and [admin role checks](src/integrations/supabase/access-middleware.ts) | Authorization, database queries, pagination, license state changes, and profile enrichment that tolerates failed upstream lookups. |
| Admin content and operations | [Announcements](src/lib/announcement/announcement.admin.functions.ts), [player sync](src/lib/admin/admin-sync.server.ts), and [Clan Bot](src/lib/clan-bot/clan-bot.admin.server.ts) | Draft and publish transitions, scheduled jobs, synchronization locks, and clan configuration. |
| Live Support | [Chat server functions](src/lib/chat) and [push Edge Function](supabase/functions/support-push-worker) | Conversation access, messages and attachments, unread state, push queue processing, and receipt tracking. |
| AutoSkip and scheduled work | [Business logic](src/lib/autoskip/engine), [server functions](src/lib/autoskip/functions), and [cron handler](src/routes/api/cron/autoskip-tick.ts) | Clan and quest lifecycle, work reservation, retry and recovery, and activity records. |
| Search and profiles | [Player search](src/lib/search), [abuse review](src/lib/search-protection), and [profile verification](src/lib/profile-music) | Input validation, search budgets, verification, unique-visit counts, and ranking. |
| Database and authorization | [SQL migrations](supabase/migrations) and [Supabase integrations](src/integrations/supabase) | Schemas, indexes, constraints, row-level policies, role checks, and RPC functions. |

## Run the backend tests

Use Node.js 22.18 or newer. Run these commands from `sdy-web-backend/`.

```sh
npm ci
npm run test:crm
npm test
```

[CRM tests](scripts/admin-crm.test.mjs) exercise the original HeSai user lookup and role middleware using simulated Supabase and player services. [The source manifest](source-manifest.json) records the source commit, included paths, checksums, and files adjusted to remove deployment-specific values. The production web UI, live configuration, data, and working-tree changes are outside this snapshot. The [standalone examples](../README.md#run-locally) provide a local HTTP server without a production account.
