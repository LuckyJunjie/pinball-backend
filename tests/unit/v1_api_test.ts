import { assertEquals, assertExists } from "@std/assert";
import { compareSemver } from "../../src/lib/semver.ts";
import { handleRequest } from "../../src/app.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(seed = true): AppContext {
  return { store: new MemoryStore(seed), config: DEFAULT_APP_CONFIG };
}

function request(
  ctx: AppContext,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return handleRequest(ctx, new Request(`http://localhost${path}`, init));
}

Deno.test("GET /v1/health returns ok", async () => {
  const res = await request(makeCtx(), "/v1/health");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.status, "ok");
  assertEquals(body.checks.database, "ok");
});

Deno.test("GET /v1/config/public exposes flags and client policy", async () => {
  const res = await request(makeCtx(), "/v1/config/public");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.maintenance_mode, false);
  assertEquals(body.feature_flags.leaderboard_submit_enabled, false);
  assertExists(body.client_version_policy.min_supported_client_version);
});

Deno.test("maintenance mode returns 503", async () => {
  const ctx = makeCtx();
  const flags = await ctx.store.listFeatureFlags();
  const maintenance = flags.find((f) => f.key === "maintenance_mode");
  if (maintenance) maintenance.enabled = true;
  const res = await request(ctx, "/v1/health");
  assertEquals(res.status, 503);
});

Deno.test("blocked client version returns 403", async () => {
  const ctx = makeCtx();
  const policy = await ctx.store.getClientVersionPolicy();
  policy.blocked_client_versions = ["0.9.0"];
  const res = await request(ctx, "/v1/health", {
    headers: { "x-client-version": "0.9.0" },
  });
  assertEquals(res.status, 403);
});

Deno.test("compareSemver orders versions", () => {
  assertEquals(compareSemver("1.0.0", "1.1.0"), -1);
  assertEquals(compareSemver("1.2.0", "1.1.0"), 1);
  assertEquals(compareSemver("1.1.0", "1.1.0"), 0);
});

Deno.test("auth register/login/me flow", async () => {
  const ctx = makeCtx(false);
  const register = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "player@example.com",
      password: "secret123",
      display_name: "PLY",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  assertEquals(register.status, 201);
  const regBody = await register.json();
  const token = regBody.session.access_token as string;

  const me = await request(ctx, "/v1/auth/me", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(me.status, 200);
  const meBody = await me.json();
  assertEquals(meBody.profile.display_name, "PLY");

  const login = await request(ctx, "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "player@example.com", password: "secret123" }),
  });
  assertEquals(login.status, 200);
});

Deno.test("GET /v1/leaderboards/boards lists active boards", async () => {
  const res = await request(makeCtx(), "/v1/leaderboards/boards");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.boards.length >= 2, true);
});

Deno.test("GET board top ranks by score desc", async () => {
  const res = await request(makeCtx(), "/v1/leaderboards/boards/global_classic/top?limit=10");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.entries[0].initials, "DMO");
  assertEquals(body.entries[0].score, 125000);
  assertEquals(body.pagination.total, 2);
});

Deno.test("unknown board returns 404", async () => {
  const res = await request(makeCtx(), "/v1/leaderboards/boards/missing/top");
  assertEquals(res.status, 404);
});

Deno.test("rate limit throws after threshold", async () => {
  const ctx = makeCtx();
  await ctx.store.incrementRateLimit("test-bucket", 2, 60_000);
  await ctx.store.incrementRateLimit("test-bucket", 2, 60_000);
  let threw = false;
  try {
    await ctx.store.incrementRateLimit("test-bucket", 2, 60_000);
  } catch (e) {
    threw = true;
    assertEquals((e as { status: number }).status, 429);
  }
  assertEquals(threw, true);
});
