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

Deno.test("register rejects outdated tos_version when privacy_consent_enforced", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "old-tos@example.com",
      password: "secret123",
      display_name: "Old",
      tos_version: "2020-01-01",
      privacy_version: "2026-05-01",
    }),
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "tos_version_outdated");
});

Deno.test("GET /v1/config/public includes legal URLs and versions", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/config/public");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.legal.current_tos_version, "2026-05-01");
  assertEquals(typeof body.legal.tos_url, "string");
});

Deno.test("GDPR export writes privacy audit event", async () => {
  const ctx = makeCtx();
  const register = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "privacy-audit@example.com",
      password: "secret123",
      display_name: "PA",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const { session } = await register.json();
  (ctx.store as MemoryStore).assignAdminRole(session.user.id, "viewer");

  await request(ctx, "/v1/me/export", {
    method: "POST",
    headers: { authorization: `Bearer ${session.access_token}` },
  });

  const audit = await request(ctx, "/v1/admin/audit-log", {
    headers: { authorization: `Bearer ${session.access_token}` },
  });
  const body = await audit.json();
  assertEquals(body.entries.some((row: { action: string }) => row.action === "gdpr.export"), true);
});
