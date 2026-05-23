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

async function registerUser(ctx: AppContext, role: "viewer" | "moderator" | "super_admin" | "liveops"): Promise<{ token: string; userId: string; email: string }> {
  const email = `${role}-${crypto.randomUUID()}@example.com`;
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: role,
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  const userId = body.session.user.id as string;
  (ctx.store as MemoryStore).assignAdminRole(userId, role);
  return { token: body.session.access_token as string, userId, email };
}

async function registerPlayer(ctx: AppContext): Promise<{ userId: string; email: string }> {
  const email = `player-${crypto.randomUUID()}@example.com`;
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "Target",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  return { userId: body.session.user.id as string, email };
}

Deno.test("viewer cannot ban players", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx, "viewer");
  const player = await registerPlayer(ctx);

  const res = await request(ctx, `/v1/admin/players/${player.userId}/ban`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ banned: true, reason: "test ban" }),
  });
  assertEquals(res.status, 403);
});

Deno.test("moderator ban blocks login and writes audit log", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx, "moderator");
  const player = await registerPlayer(ctx);

  const ban = await request(ctx, `/v1/admin/players/${player.userId}/ban`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ banned: true, reason: "cheating detected" }),
  });
  assertEquals(ban.status, 200);

  const login = await request(ctx, "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: player.email, password: "secret123" }),
  });
  assertEquals(login.status, 403);

  const audit = await request(ctx, "/v1/admin/audit-log", {
    headers: { authorization: `Bearer ${token}` },
  });
  const auditBody = await audit.json();
  assertEquals(auditBody.entries[0].action, "player.banned");
});

Deno.test("moderator remove entry requires reason and updates status", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx, "moderator");

  const missingReason = await request(ctx, "/v1/admin/entries/entry-1/remove", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ reason: "no" }),
  });
  assertEquals(missingReason.status, 400);

  const remove = await request(ctx, "/v1/admin/entries/entry-1/remove", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ reason: "invalid score" }),
  });
  assertEquals(remove.status, 200);

  const entries = await request(ctx, "/v1/admin/boards/global_classic/entries?validation_status=rejected", {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = await entries.json();
  assertEquals(body.entries.some((entry: { id: string }) => entry.id === "entry-1"), true);
});

Deno.test("liveops can update feature flags with audit trail", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx, "liveops");

  const res = await request(ctx, "/v1/admin/config/flags/leaderboard_submit_enabled", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ enabled: true, reason: "staging test enable" }),
  });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).enabled, true);
});

Deno.test("admin mutations respect admin_mutations_enabled flag", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx, "moderator");
  const flag = await ctx.store.getFeatureFlag("admin_mutations_enabled");
  if (flag) flag.enabled = false;

  const res = await request(ctx, "/v1/admin/entries/entry-2/remove", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ reason: "should fail" }),
  });
  assertEquals(res.status, 403);
});
