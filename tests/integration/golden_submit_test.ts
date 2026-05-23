import { assertEquals } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { computeScoreHash, sha256Hex } from "../../src/lib/hash.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

const GOLDEN = {
  map_id: "classic_default",
  mode: "classic",
  score: 42000,
  duration_ms: 120000,
} as const;

function makeCtx(): AppContext {
  return { store: new MemoryStore(true), config: DEFAULT_APP_CONFIG };
}

Deno.test("golden replay fixture score submit accepted end-to-end", async () => {
  const ctx = makeCtx();
  const submitFlag = await ctx.store.getFeatureFlag("leaderboard_submit_enabled");
  const replayFlag = await ctx.store.getFeatureFlag("replay_upload_enabled");
  if (submitFlag) submitFlag.enabled = true;
  if (replayFlag) replayFlag.enabled = true;

  const register = await handleRequest(ctx, new Request("http://test/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "golden@example.com",
      password: "secret123",
      display_name: "GLD",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  }));
  const { session } = await register.json();
  const token = session.access_token as string;
  const runId = crypto.randomUUID();

  const replayBody = new TextEncoder().encode('{"fixture":"golden-classic","seed":42}');
  const canonicalHash = await sha256Hex(replayBody);

  const init = await handleRequest(ctx, new Request("http://test/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      map_id: GOLDEN.map_id,
      size_bytes: replayBody.byteLength,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  }));
  assertEquals(init.status, 201);
  const initBody = await init.json();
  (ctx.store as MemoryStore).simulateReplayUpload(initBody.replay_id, replayBody);

  const complete = await handleRequest(
    ctx,
    new Request(`http://test/v1/replays/${initBody.replay_id}/complete`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        canonical_hash: canonicalHash,
        input_hash: "golden-input",
        duration_ms: GOLDEN.duration_ms,
        score_claim: GOLDEN.score,
      }),
    }),
  );
  assertEquals(complete.status, 200);

  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    map_id: GOLDEN.map_id,
    mode: GOLDEN.mode,
    score: GOLDEN.score,
    run_id: runId,
    replay_id: initBody.replay_id,
  });

  const submit = await handleRequest(
    ctx,
    new Request("http://test/v1/leaderboards/boards/global_classic/scores", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        run_id: runId,
        score: GOLDEN.score,
        initials: "GLD",
        character_key: "sparky",
        map_id: GOLDEN.map_id,
        mode: GOLDEN.mode,
        replay_id: initBody.replay_id,
        duration_ms: GOLDEN.duration_ms,
        score_hash: scoreHash,
        client_build: "1.2.0",
      }),
    }),
  );
  assertEquals(submit.status, 201);
  assertEquals((await submit.json()).validation_status, "accepted");
});
