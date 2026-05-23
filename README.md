# Pinball Backend

Supabase-backed **API + web GUI** for **Pinball Experience** online services: auth, leaderboards, replays, cloud saves, player portal, and admin LiveOps.

Design references (canonical specs live in the game repo):

- [Server design](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/server-design.md)
- [Implementation backlog](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/backlog.md)
- [Operations runbook](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/runbook.md)

**Two-repo model:** `pinball-experience` (Godot game) + `pinball-backend` (API + browser GUI). No separate admin or web viewer project.

## Stack

| Layer | Choice |
| --- | --- |
| API | Supabase Edge Functions (`/functions/v1`) — stable `/v1/*` routes |
| Web GUI | Static HTML/CSS/JS in `web/` — same origin as API |
| Auth | Supabase Auth (email/password) |
| Database | Postgres (migrations in `supabase/migrations/`) |
| Storage | Supabase Storage (replays — BL-008+) |
| Local dev / tests | Deno + in-memory `MemoryStore` |

## Quick start

```bash
# Install Deno: https://docs.deno.com/runtime/getting_started/installation/

# Run tests
deno task test

# Local API + web GUI (in-memory store, port 8787)
deno task dev

# Browser
open http://127.0.0.1:8787/          # hub
open http://127.0.0.1:8787/player/    # player portal
open http://127.0.0.1:8787/admin/     # admin portal

curl http://127.0.0.1:8787/v1/health
curl http://127.0.0.1:8787/v1/leaderboards/boards
```

### Dev credentials (MemoryStore seed)

| Account | Email | Password | Role |
| --- | --- | --- | --- |
| Demo player | `demo@pinball.test` | `demo-password` | player |
| Demo admin | `admin@pinball.local` | `admin123` | liveops |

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
web/                     Player + admin browser GUI
openapi/v1.yaml          OpenAPI contract (BL-003)
src/                     Shared handlers, middleware, static_server.ts
supabase/
  migrations/            Postgres schema (BL-002)
  functions/v1/          Edge Function entrypoint
tests/unit/              Handler + middleware tests
tests/integration/       End-to-end request chain tests
docs/BACKLOG.md          Implementation status tracker
```

## Implemented backlog

All backend backlog items through **BL-021** (web GUI v1) are implemented. See `docs/BACKLOG.md` for the full map.

| Wave | IDs | Highlights |
| --- | --- | --- |
| 0–1 | BL-002–BL-007, BL-005a–d | Schema, auth, GDPR, leaderboards |
| 2 | BL-008–BL-010 | Replays, score submit, cloud save |
| 3 | BL-013a/b, BL-011b, BL-019, BL-012, BL-020 | Admin API, ops gate, privacy, weekly boards, golden E2E |
| 4 | BL-021 | Player + admin web GUI (`web/`) |

**76 tests** — `deno task test`

Public launch still requires ops checklist green (`docs/OPS_GATE.md`) before enabling `leaderboard_submit_enabled` / `replay_upload_enabled` in production.

## CI

GitHub Actions runs `deno task check`, `deno task lint`, and `deno task test` on every push/PR.
