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

async function registerAdmin(ctx: AppContext, role: "viewer" | "liveops" | "super_admin"): Promise<string> {
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: `${role}-${crypto.randomUUID()}@example.com`,
      password: "secret123",
      display_name: role,
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  (ctx.store as MemoryStore).assignAdminRole(body.session.user.id, role);
  return body.session.access_token as string;
}

Deno.test("GET /v1/ops/public-launch-gate reports blockers", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/ops/public-launch-gate");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.public_launch_ready, false);
  assertEquals(body.blockers.includes("restore_drill"), true);
});

Deno.test("liveops can complete ops checklist items", async () => {
  const ctx = makeCtx();
  const token = await registerAdmin(ctx, "liveops");

  const complete = await request(ctx, "/v1/admin/ops/checklist/restore_drill/complete", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ reason: "May drill passed", notes: "ticket OPS-42" }),
  });
  assertEquals(complete.status, 200);
  const body = await complete.json();
  const item = body.checklist.find((row: { id: string }) => row.id === "restore_drill");
  assertEquals(item.completed, true);
});

Deno.test("GET /v1/admin/ops/readiness available to viewer admin", async () => {
  const ctx = makeCtx();
  const token = await registerAdmin(ctx, "viewer");
  const res = await request(ctx, "/v1/admin/ops/readiness", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 200);
  assertEquals(Array.isArray((await res.json()).checklist), true);
});
