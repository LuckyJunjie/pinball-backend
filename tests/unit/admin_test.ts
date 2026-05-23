import { assertEquals } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(): AppContext {
  return { store: new MemoryStore(true), config: DEFAULT_APP_CONFIG };
}

function request(ctx: AppContext, path: string, init: RequestInit = {}): Promise<Response> {
  return handleRequest(ctx, new Request(`http://test${path}`, init));
}

async function registerAdmin(ctx: AppContext): Promise<{ token: string; userId: string }> {
  const email = `admin-${crypto.randomUUID()}@example.com`;
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "AdminUser",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  const userId = body.session.user.id as string;
  (ctx.store as MemoryStore).assignAdminRole(userId, "viewer");
  return { token: body.session.access_token as string, userId };
}

async function registerPlayer(ctx: AppContext, displayName: string): Promise<string> {
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: `${displayName}-${crypto.randomUUID()}@example.com`,
      password: "secret123",
      display_name: displayName,
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  return (await res.json()).session.user.id as string;
}

Deno.test("admin routes reject non-admin users", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "player@example.com",
      password: "secret123",
      display_name: "Player",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const { session } = await res.json();

  const metrics = await request(ctx, "/v1/admin/dashboard/metrics", {
    headers: { authorization: `Bearer ${session.access_token}` },
  });
  assertEquals(metrics.status, 403);
});

Deno.test("viewer admin can read dashboard metrics and search players", async () => {
  const ctx = makeCtx();
  const { token } = await registerAdmin(ctx);
  await registerPlayer(ctx, "SearchablePlayer");

  const metrics = await request(ctx, "/v1/admin/dashboard/metrics", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(metrics.status, 200);
  const metricsBody = await metrics.json();
  assertEquals(typeof metricsBody.total_users, "number");
  assertEquals(metricsBody.total_users >= 2, true);

  const players = await request(ctx, "/v1/admin/players?q=Searchable", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(players.status, 200);
  const playersBody = await players.json();
  assertEquals(playersBody.players.length >= 1, true);
});

Deno.test("viewer admin can read player detail and board entries", async () => {
  const ctx = makeCtx();
  const { token } = await registerAdmin(ctx);
  const playerId = await registerPlayer(ctx, "DetailPlayer");

  const detail = await request(ctx, `/v1/admin/players/${playerId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(detail.status, 200);
  const detailBody = await detail.json();
  assertEquals(detailBody.user.user_id, playerId);
  assertEquals(detailBody.save.revision, 0);

  const entries = await request(ctx, "/v1/admin/boards/global_classic/entries", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(entries.status, 200);
  assertEquals(Array.isArray((await entries.json()).entries), true);
});

Deno.test("viewer admin can read audit log", async () => {
  const ctx = makeCtx();
  const { token } = await registerAdmin(ctx);

  const audit = await request(ctx, "/v1/admin/audit-log", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(audit.status, 200);
  const auditBody = await audit.json();
  assertEquals(Array.isArray(auditBody.entries), true);
});

Deno.test("admin routes respect admin_api_enabled flag", async () => {
  const ctx = makeCtx();
  const { token } = await registerAdmin(ctx);
  const flag = await ctx.store.getFeatureFlag("admin_api_enabled");
  if (flag) flag.enabled = false;

  const res = await request(ctx, "/v1/admin/dashboard/metrics", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 403);
});
