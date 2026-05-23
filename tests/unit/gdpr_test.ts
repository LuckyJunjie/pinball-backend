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

async function registerUser(ctx: AppContext): Promise<{ userId: string; token: string; email: string }> {
  const email = `gdpr-${crypto.randomUUID()}@example.com`;
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "GDPR",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  return { userId: body.session.user.id, token: body.session.access_token, email };
}

Deno.test("POST /v1/me/export requires auth", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/me/export", { method: "POST" });
  assertEquals(res.status, 401);
});

Deno.test("POST /v1/me/export returns user data bundle without replay storage keys", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx);

  await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({
      schema_version: 1,
      save_data: { coins: 42 },
    }),
  });

  const res = await request(ctx, "/v1/me/export", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(typeof body.exported_at, "string");
  assertEquals(body.save.save_data.coins, 42);
  assertEquals(Array.isArray(body.leaderboard_entries), true);
  assertEquals(Array.isArray(body.replays), true);
  for (const replay of body.replays) {
    assertEquals("storage_key" in replay, false);
  }
});

Deno.test("POST /v1/me/delete requires confirm:true", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx);

  const res = await request(ctx, "/v1/me/delete", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ confirm: false }),
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "confirmation_required");
});

Deno.test("delete request schedules soft delete and cancel aborts", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx);

  const deleteRes = await request(ctx, "/v1/me/delete", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ confirm: true, reason: "testing" }),
  });
  assertEquals(deleteRes.status, 200);
  const deleteBody = await deleteRes.json();
  assertEquals(deleteBody.status, "pending_soft");
  assertEquals(typeof deleteBody.scheduled_hard_delete_at, "string");

  const statusRes = await request(ctx, "/v1/me/delete/status", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(statusRes.status, 200);
  assertEquals((await statusRes.json()).status, "pending_soft");

  const cancelRes = await request(ctx, "/v1/me/delete/cancel", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(cancelRes.status, 200);

  const statusAfterCancel = await request(ctx, "/v1/me/delete/status", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals((await statusAfterCancel.json()).status, "cancelled");
});

Deno.test("processDueAccountDeletions hard-deletes user after grace period", async () => {
  const ctx = makeCtx();
  const { userId, token, email } = await registerUser(ctx);
  const store = ctx.store as MemoryStore;

  const deleteRes = await request(ctx, "/v1/me/delete", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ confirm: true }),
  });
  assertEquals(deleteRes.status, 200);

  store.setScheduledHardDeleteAtForTest(userId, new Date(Date.now() - 1000).toISOString());
  assertEquals(await store.processDueAccountDeletions(), 1);

  const meRes = await request(ctx, "/v1/auth/me", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(meRes.status, 401);

  const loginRes = await request(ctx, "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "secret123" }),
  });
  assertEquals(loginRes.status, 401);
});

Deno.test("GDPR endpoints respect feature flags", async () => {
  const ctx = makeCtx();
  const { token } = await registerUser(ctx);
  const exportFlag = await ctx.store.getFeatureFlag("gdpr_export_enabled");
  if (exportFlag) exportFlag.enabled = false;

  const exportRes = await request(ctx, "/v1/me/export", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(exportRes.status, 403);
});
