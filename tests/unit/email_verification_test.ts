import { assertEquals } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { computeScoreHash, sha256Hex } from "../../src/lib/hash.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(): AppContext {
  return { store: new MemoryStore(true), config: DEFAULT_APP_CONFIG };
}

function request(ctx: AppContext, path: string, init: RequestInit = {}): Promise<Response> {
  return handleRequest(ctx, new Request(`http://test${path}`, init));
}

async function register(ctx: AppContext, email: string): Promise<{ token: string; userId: string }> {
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "EMV",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  assertEquals(res.status, 201);
  const body = await res.json();
  assertEquals(body.session.user.email_verified, false);
  const me = await request(ctx, "/v1/auth/me", {
    headers: { authorization: `Bearer ${body.session.access_token}` },
  });
  const meBody = await me.json();
  assertEquals(meBody.user.email_verified, false);
  return { token: body.session.access_token as string, userId: body.session.user.id as string };
}

async function enableVerificationGate(ctx: AppContext): Promise<void> {
  const flag = await ctx.store.getFeatureFlag("email_verification_enforced");
  if (flag) flag.enabled = true;
}

Deno.test("register and /v1/auth/me expose email_verified=false", async () => {
  const ctx = makeCtx();
  await register(ctx, "verify-status@example.com");
});

Deno.test("POST /v1/auth/resend-verification for unverified user", async () => {
  const ctx = makeCtx();
  const { token } = await register(ctx, "verify-resend@example.com");

  const res = await request(ctx, "/v1/auth/resend-verification", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ok, true);
});

Deno.test("PUT /v1/save blocked when email_verification_enforced and unverified", async () => {
  const ctx = makeCtx();
  await enableVerificationGate(ctx);
  const { token } = await register(ctx, "verify-save-block@example.com");

  const res = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({ schema_version: 1, save_data: { coins: 1 } }),
  });
  assertEquals(res.status, 403);
  const body = await res.json();
  assertEquals(body.error.code, "email_not_verified");
});

Deno.test("PUT /v1/save succeeds after email verified", async () => {
  const ctx = makeCtx();
  await enableVerificationGate(ctx);
  const { token, userId } = await register(ctx, "verify-save-ok@example.com");
  (ctx.store as MemoryStore).markEmailVerified(userId);

  const res = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({ schema_version: 1, save_data: { coins: 5 } }),
  });
  assertEquals(res.status, 200);
});

Deno.test("score submit blocked when email_verification_enforced and unverified", async () => {
  const ctx = makeCtx();
  await enableVerificationGate(ctx);
  const submitFlag = await ctx.store.getFeatureFlag("leaderboard_submit_enabled");
  if (submitFlag) submitFlag.enabled = true;

  const { token } = await register(ctx, "verify-score-block@example.com");
  const res = await request(ctx, "/v1/leaderboards/boards/global_classic/scores", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      replay_id: crypto.randomUUID(),
      initials: "BLK",
      score: 100,
      score_hash: "0".repeat(64),
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.code, "email_not_verified");
});

Deno.test("score submit succeeds after email verified with replay chain", async () => {
  const ctx = makeCtx();
  await enableVerificationGate(ctx);
  const submitFlag = await ctx.store.getFeatureFlag("leaderboard_submit_enabled");
  if (submitFlag) submitFlag.enabled = true;
  const replayFlag = await ctx.store.getFeatureFlag("replay_upload_enabled");
  if (replayFlag) replayFlag.enabled = true;

  const { token, userId } = await register(ctx, "verify-score-ok@example.com");
  (ctx.store as MemoryStore).markEmailVerified(userId);

  const runId = crypto.randomUUID();
  const score = 75000;
  const replayBody = new TextEncoder().encode(JSON.stringify({ inputs: [] }));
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
  const { replay_id } = await initRes.json();
  (ctx.store as MemoryStore).simulateReplayUpload(replay_id, replayBody);
  await request(ctx, `/v1/replays/${replay_id}/complete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      canonical_hash: canonicalHash,
      input_hash: "x",
      duration_ms: 60000,
      score_claim: score,
    }),
  });

  const scoreHash = await computeScoreHash("staging-dev-pepper-change-in-prod", {
    run_id: runId,
    replay_id,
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
      replay_id,
      initials: "OKV",
      score,
      score_hash: scoreHash,
      character_key: "sparky",
      map_id: "classic_default",
      mode: "classic",
    }),
  });
  assertEquals(submitRes.status, 201);
});

Deno.test("resend-verification rejects already verified user", async () => {
  const ctx = makeCtx();
  const { token, userId } = await register(ctx, "verify-already@example.com");
  (ctx.store as MemoryStore).markEmailVerified(userId);

  const res = await request(ctx, "/v1/auth/resend-verification", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "already_verified");
});
