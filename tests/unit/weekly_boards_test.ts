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

async function liveopsToken(ctx: AppContext): Promise<string> {
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: `liveops-${crypto.randomUUID()}@example.com`,
      password: "secret123",
      display_name: "LO",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const body = await res.json();
  (ctx.store as MemoryStore).assignAdminRole(body.session.user.id, "liveops");
  return body.session.access_token as string;
}

Deno.test("weekly_classic alias resolves to current weekly board", async () => {
  const ctx = makeCtx();
  const top = await request(ctx, "/v1/leaderboards/boards/weekly_classic/top?limit=5");
  assertEquals(top.status, 200);
  assertEquals((await top.json()).board_id, "weekly_2026_w20");
});

Deno.test("liveops can rotate weekly board", async () => {
  const ctx = makeCtx();
  const token = await liveopsToken(ctx);
  const rotate = await request(ctx, "/v1/admin/boards/weekly/rotate", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ reason: "scheduled weekly rotation" }),
  });
  assertEquals(rotate.status, 200);
  const body = await rotate.json();
  assertEquals(typeof body.board_id, "string");
  assertEquals(body.previous_board_id, "weekly_2026_w20");

  const top = await request(ctx, "/v1/leaderboards/boards/weekly_classic/top?limit=5");
  assertEquals((await top.json()).board_id, body.board_id);
});
