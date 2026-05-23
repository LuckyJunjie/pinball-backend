# CLAUDE.md — Pinball Backend

See **AGENTS.md** for agent workflow. This file mirrors key context for Claude Code.

## Project

Supabase Edge Functions + Postgres backend for Pinball Experience `/v1/*` API.

## Commands

```bash
deno task test
deno task dev
./ci/run_tests.sh
supabase db reset
```

## Key files

- `src/app.ts` — route dispatcher
- `src/services/store.ts` — Store interface
- `src/services/memory_store.ts` — test/dev in-memory implementation
- `src/services/supabase_store.ts` — production Supabase client
- `supabase/migrations/` — schema (BL-002)
- `openapi/v1.yaml` — API contract (BL-003)
- `docs/BACKLOG.md` — implementation tracker

## Specs (external)

Game repo `docs/backend/server-design.md`, `backlog.md`, `runbook.md`.

## Gotchas

- Edge Functions: set `verify_jwt = false` on `v1`; auth is handled inside handlers via Bearer token.
- Rate limit overflow raises `rate_limit_exceeded` from Postgres RPC — map to HTTP 429 in store layer.
- Public score submit and replay upload must respect feature flags (`leaderboard_submit_enabled`, `replay_upload_enabled`).
