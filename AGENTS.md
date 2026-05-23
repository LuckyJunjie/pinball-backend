# Agent instructions — Pinball Backend

Guidance for AI coding agents working in this repository.

## Context

Backend for **Pinball Experience** (Godot 4.5.1 client). Implements the stable `/v1/*` API **and browser GUI** (`web/`) defined in the game repo's `docs/backend/server-design.md`. Client must never call Supabase directly — only this API.

**Two repos:** `pinball-experience` (game) + `pinball-backend` (API + player/admin web portals). No third admin project.

## Canonical specs (game repo)

Read before implementing new backlog items:

1. `pinball-experience/docs/backend/server-design.md` — architecture, API, data model
2. `pinball-experience/docs/backend/backlog.md` — BL-001–BL-020 dependency graph
3. `pinball-experience/docs/backend/runbook.md` — ops, kill switches, launch gates

Track implementation status in **`docs/BACKLOG.md`** in this repo.

## Commands

```bash
deno task test          # all tests
deno task test:unit     # unit only
deno task check         # typecheck
deno task lint          # deno lint
deno task dev           # local server :8787 (MemoryStore)
./ci/run_tests.sh       # CI-equivalent smoke
```

Supabase CLI (when touching migrations/functions):

```bash
supabase db reset
supabase functions serve v1 --env-file .env.local
```

## Architecture rules

1. **Single router** — `src/app.ts` serves `web/` static assets then dispatches `/v1/*`; Edge Function re-exports via `supabase/functions/v1/index.ts`.
2. **Store interface** — `src/services/store.ts` defines `Store`; use `MemoryStore` in tests, `SupabaseStore` in production.
3. **No Redis in v1** — rate limits use Postgres `rate_limit_buckets` + `increment_rate_limit` RPC.
4. **Launch gates** — public leaderboard write and replay upload stay disabled until BL-009 + BL-011b + BL-019 (see runbook).
5. **OpenAPI first** — update `openapi/v1.yaml` when adding routes; keep contract stable under `/v1/`.

## Testing requirements

Every backlog item must include:

- Unit tests in `tests/unit/` for handlers, guards, and store behavior
- Integration smoke in `tests/integration/` when routes chain together
- Run `deno task test` before committing

Use `MemoryStore` with `seed = false` when tests need isolated auth state.

## Git workflow

Branch from `main`:

```bash
git checkout main && git pull
git checkout -b cursor/<short-description>
```

Run `./ci/run_tests.sh` before opening a PR. Do not commit secrets (`.env.local`, service role keys).

## Commits by agents

Include provenance trailer:

```
Co-Authored-By: Cursor (claude-4.6-sonnet-medium-thinking) <noreply@anthropic.com>
```

Only create commits or PRs when the user asks.

## Skill

For backend tasks, read `.cursor/skills/pinball-backend/SKILL.md`.
