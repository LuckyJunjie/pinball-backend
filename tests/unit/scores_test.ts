import { assertEquals, assertExists } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { computeScoreHash, sha256Hex } from "../../src/lib/hash.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(): AppContext {
  return { store: new MemoryStore(true), config: DEFAULT_APP_CONFIG };
}

function request(
  ctx: AppContext,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return handleRequest(ctx, new Request(`http://test${path}`, init));
}

async function registerAndEnableSubmit(
  ctx: AppContext,
  email = "score@example.com",
): Promise<string> {
  const register = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "SCR",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  assertEquals(register.status, 201);
  const { session } = await register.json();
  const token = session.access_token as string;

  const replayFlag = await ctx.store.getFeatureFlag("replay_upload_enabled");
  if (replayFlag) replayFlag.enabled = true;
  const submitFlag = await ctx.store.getFeatureFlag("leaderboard_submit_enabled");
  if (submitFlag) submitFlag.enabled = true;

  return token;
}

async function uploadAcceptedReplay(
  ctx: AppContext,
  token: string,
  runId: string,
  score: number,
): Promise<string> {
  const replayBody = new TextEncoder().encode(JSON.stringify({ inputs: [], run_id: runId }));
  const canonicalHash = await sha256Hex(replayBody);

  const initRes = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      map_id: "classic_default",
      size_bytes: replayBody.byteLength,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  });
  assertEquals(initRes.status, 201);
  const { replay_id } = await initRes.json();
  (ctx.store as MemoryStore).simulateReplayUpload(replay_id, replayBody);

  const completeRes = await request(ctx, `/v1/replays/${replay_id}/complete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      canonical_hash: canonicalHash,
      input_hash: "inputs-hash",
      duration_ms: 180000,
      score_claim: score,
    }),
  });
  assertEquals(completeRes.status, 200);
  return replay_id as string;
}

Deno.test("score submit rejected when leaderboard_submit_enabled is off", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx);
  const submitFlag = await ctx.store.getFeatureFlag("leaderboard_submit_enabled");
  if (submitFlag) submitFlag.enabled = false;

  const res = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      replay_id: crypto.randomUUID(),
      initials: "PIN",
      score: 1000,
      score_hash: "0".repeat(64),
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 403);
});

Deno.test("replay → score submit E2E appears on top board", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx);
  const runId = crypto.randomUUID();
  const score = 250000;
  const replayId = await uploadAcceptedReplay(ctx, token, runId, score);

  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: runId,
    replay_id: replayId,
    score,
    map_id: "classic_default",
    mode: "classic",
  });

  const submitRes = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      replay_id: replayId,
      initials: "NEW",
      score,
      score_hash: scoreHash,
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
      client_build: "1.2.0",
    }),
  });
  assertEquals(submitRes.status, 201);
  const submitBody = await submitRes.json();
  assertEquals(submitBody.validation_status, "accepted");
  assertExists(submitBody.entry_id);
  assertEquals(submitBody.rank, 1);

  const topRes = await request(ctx, "/v1/leaderboards/boards/global_classic/top?limit=10");
  assertEquals(topRes.status, 200);
  const topBody = await topRes.json();
  assertEquals(topBody.entries[0].initials, "NEW");
  assertEquals(topBody.entries[0].score, score);
});

Deno.test("POST /v1/boards/{id}/scores alias route works", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx, "boards-alias@example.com");
  const runId = crypto.randomUUID();
  const score = 50000;
  const replayId = await uploadAcceptedReplay(ctx, token, runId, score);
  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: runId,
    replay_id: replayId,
    score,
    map_id: "classic_default",
    mode: "classic",
  });

  const res = await request(ctx, "/v1/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      replay_id: replayId,
      initials: "ALX",
      score,
      score_hash: scoreHash,
      character_key: "dino",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 201);
});

Deno.test("score submit rejects score_hash mismatch", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx, "hash-bad@example.com");
  const runId = crypto.randomUUID();
  const replayId = await uploadAcceptedReplay(ctx, token, runId, 10000);

  const res = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      replay_id: replayId,
      initials: "BAD",
      score: 10000,
      score_hash: "0".repeat(64),
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error.code, "score_hash_mismatch");
});

Deno.test("score submit rejects score above map max", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx, "too-high@example.com");
  const runId = crypto.randomUUID();
  const score = 100_000_000;
  const replayId = await uploadAcceptedReplay(ctx, token, runId, score);
  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: runId,
    replay_id: replayId,
    score,
    map_id: "classic_default",
    mode: "classic",
  });

  const res = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: runId,
      replay_id: replayId,
      initials: "HGH",
      score,
      score_hash: scoreHash,
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error.code, "score_out_of_bounds");
});

Deno.test("score submit rejects duplicate run_id", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx, "dup-run@example.com");
  const runId = crypto.randomUUID();
  const score = 42000;
  const replayId = await uploadAcceptedReplay(ctx, token, runId, score);
  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: runId,
    replay_id: replayId,
    score,
    map_id: "classic_default",
    mode: "classic",
  });
  const payload = {
    run_id: runId,
    replay_id: replayId,
    initials: "DUP",
    score,
    score_hash: scoreHash,
    character_key: "sparky",
    map_id: "classic_default",
    mode: "classic",
  };

  const first = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  assertEquals(first.status, 201);

  const second = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  assertEquals(second.status, 409);
});

Deno.test("score submit rejects replay run_id mismatch", async () => {
  const ctx = makeCtx();
  const token = await registerAndEnableSubmit(ctx, "run-mismatch@example.com");
  const replayRunId = crypto.randomUUID();
  const replayId = await uploadAcceptedReplay(ctx, token, replayRunId, 8000);
  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: crypto.randomUUID(),
    replay_id: replayId,
    score: 8000,
    map_id: "classic_default",
    mode: "classic",
  });

  const res = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      replay_id: replayId,
      initials: "RUN",
      score: 8000,
      score_hash: scoreHash,
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error.code, "run_id_mismatch");
});

Deno.test("computeScoreHash is deterministic", async () => {
  const fields = {
    run_id: "550e8400-e29b-41d4-a716-446655440000",
    replay_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    score: 123456,
    map_id: "classic_default",
    mode: "classic",
  };
  const a = await computeScoreHash("test-pepper", fields);
  const b = await computeScoreHash("test-pepper", fields);
  assertEquals(a, b);
  assertEquals(a.length, 64);
});
