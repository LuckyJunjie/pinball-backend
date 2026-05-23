import { assertEquals, assertStringIncludes } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(seed = true): AppContext {
  return { store: new MemoryStore(seed), config: DEFAULT_APP_CONFIG };
}

function request(ctx: AppContext, path: string): Promise<Response> {
  return handleRequest(ctx, new Request(`http://localhost${path}`));
}

Deno.test("GET / serves player hub HTML", async () => {
  const res = await request(makeCtx(), "/");
  assertEquals(res.status, 200);
  assertStringIncludes(await res.text(), "Pinball Backend");
});

Deno.test("GET /player/ serves player portal", async () => {
  const res = await request(makeCtx(), "/player/");
  assertEquals(res.status, 200);
  assertStringIncludes(await res.text(), "Player Portal");
});

Deno.test("GET /admin/ serves admin portal", async () => {
  const res = await request(makeCtx(), "/admin/");
  assertEquals(res.status, 200);
  assertStringIncludes(await res.text(), "Admin Portal");
});

Deno.test("GET /css/theme.css serves stylesheet", async () => {
  const res = await request(makeCtx(), "/css/theme.css");
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "text/css; charset=utf-8");
});
