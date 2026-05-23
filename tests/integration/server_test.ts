import { assertEquals } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG } from "../../src/services/store.ts";

const ctx = { store: new MemoryStore(), config: DEFAULT_APP_CONFIG };

Deno.test("end-to-end request chain: config then leaderboard top", async () => {
  const configRes = await handleRequest(ctx, new Request("http://test/v1/config/public"));
  assertEquals(configRes.status, 200);
  const config = await configRes.json();
  assertEquals(config.feature_flags.replay_upload_enabled, false);

  const boardsRes = await handleRequest(ctx, new Request("http://test/v1/leaderboards/boards"));
  assertEquals(boardsRes.status, 200);
  const boards = await boardsRes.json();
  const boardId = boards.boards[0].id as string;

  const topRes = await handleRequest(
    ctx,
    new Request(`http://test/v1/leaderboards/boards/${boardId}/top?limit=5`),
  );
  assertEquals(topRes.status, 200);
  const top = await topRes.json();
  assertEquals(top.entries.length > 0, true);
});
