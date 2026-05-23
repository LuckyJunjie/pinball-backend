# Pinball Backend

Supabase-backed API for **Pinball Experience** online services: auth, leaderboards, replays, cloud saves, and admin LiveOps.

Design references (canonical specs live in the game repo):

- [Server design](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/server-design.md)
- [Implementation backlog](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/backlog.md)
- [Operations runbook](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/runbook.md)

## Stack

| Layer | Choice |
| --- | --- |
| API | Supabase Edge Functions (`/functions/v1`) — stable `/v1/*` routes |
| Auth | Supabase Auth (email/password) |
| Database | Postgres (migrations in `supabase/migrations/`) |
| Storage | Supabase Storage (replays — BL-008+) |
| Local dev / tests | Deno + in-memory `MemoryStore` |

## Quick start

```bash
# Install Deno: https://docs.deno.com/runtime/getting_started/installation/

# Run tests
deno task test

# Local API (in-memory store, port 8787)
deno task dev

curl http://127.0.0.1:8787/v1/health
curl http://127.0.0.1:8787/v1/leaderboards/boards
```

### Supabase local (optional)

```bash
brew install supabase/tap/supabase   # or see supabase.com/docs/guides/cli
supabase start
supabase db reset   # applies migrations + seed.sql
supabase functions serve v1 --env-file .env.local
```

Copy `.env.example` to `.env.local` and fill Supabase keys.

## Project layout

```
openapi/v1.yaml          OpenAPI contract (BL-003)
src/                     Shared handlers, middleware, services
supabase/
  migrations/            Postgres schema (BL-002)
  functions/v1/          Edge Function entrypoint
tests/unit/              Handler + middleware tests
tests/integration/       End-to-end request chain tests
docs/BACKLOG.md          Implementation status tracker
```

## Implemented backlog (Wave 0–1)

| ID | Status | Notes |
| --- | --- | --- |
| BL-002 | Done | `001_initial.sql`, `002_rate_limit_rpc.sql`, seed |
| BL-003 | Done | `GET /v1/health`, OpenAPI skeleton |
| BL-011a | Done | Feature flags, maintenance gate, rate limit store + RPC |
| BL-018 | Done | `GET /v1/config/public`, server_config + validation rules tables |
| BL-005a | Done | Auth register/login/refresh/logout/me |
| BL-005b | Done | Email verification, resend endpoint, save/score gates |
| BL-005c | Done | Password reset request + confirm wrappers |
| BL-007 | Done | Read-only boards list + top entries |
| BL-008 | Done | Presigned replay init/complete/download/meta/delete |
| BL-009 | Done | Replay-backed score submit with HMAC validation |
| BL-010 | Done | Revision-based cloud save + merge-preview |
| BL-005d | Done | GDPR export bundle + 7-day soft delete with cancel |

Next: admin (BL-013), BL-012 weekly boards.

## CI

GitHub Actions runs `deno task check`, `deno task lint`, and `deno task test` on every push/PR.
