---
name: pinball-backend
description: Implement and test Pinball Backend Supabase Edge Functions and /v1 API. Use when adding routes, migrations, auth, leaderboards, replays, cloud saves, admin APIs, or backlog items BL-002+.
---

# Pinball Backend skill

## Before coding

1. Read `docs/BACKLOG.md` for current status.
2. Read the matching section in game repo `docs/backend/server-design.md`.
3. Check backlog dependencies in `docs/backend/backlog.md` — do not implement write paths before launch gates.

## Implementation checklist (per backlog item)

1. **Schema** — add migration in `supabase/migrations/` if tables/RPC change; update `seed.sql` for staging data.
2. **Store** — extend `Store` interface; implement in `memory_store.ts` and `supabase_store.ts`.
3. **Handler** — add to `src/handlers/v1.ts`; wire route in `src/app.ts`.
4. **OpenAPI** — update `openapi/v1.yaml`.
5. **Tests** — unit tests in `tests/unit/`; integration if multi-step.
6. **Docs** — mark item Done/Partial in `docs/BACKLOG.md`.

## Patterns

### New GET route

```typescript
// handlers/v1.ts
export async function handleFoo(ctx: AppContext): Promise<FooResponse> { ... }

// app.ts
if (request.method === "GET" && path === "/v1/foo") {
  return jsonResponse(await handleFoo(ctx));
}
```

### Feature-gated write route

```typescript
await assertFeatureEnabled(ctx, "leaderboard_submit_enabled");
await checkRateLimit(ctx, `score:${userId}`, ctx.config.scoreSubmitRateLimitPerHour);
```

### Auth-required route

```typescript
const token = getBearerToken(request);
if (!token) throw unauthorized();
const user = await ctx.store.getUserFromToken(token);
if (!user) throw unauthorized();
```

## Verify

```bash
deno task test
deno task check
./ci/run_tests.sh
```

## Do not

- Expose service role key to clients.
- Enable `leaderboard_submit_enabled` or `replay_upload_enabled` in production seed without BL-011b sign-off.
- Add Redis or non-Postgres infra in v1.
