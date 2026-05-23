import { assertEquals, assertExists } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { sha256Hex } from "../../src/lib/hash.ts";
import { MemoryStore } from "../../src/services/memory_store.ts";
import { DEFAULT_APP_CONFIG, type AppContext } from "../../src/services/store.ts";

function makeCtx(): AppContext {
  return { store: new MemoryStore(true), config: DEFAULT_APP_CONFIG };
}

async function enableReplayUpload(ctx: AppContext): Promise<string> {
  const register = await handleRequest(ctx, new Request("http://test/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "replay@example.com",
      password: "secret123",
      display_name: "RPL",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  }));
  assertEquals(register.status, 201);
  const { session } = await register.json();
  const token = session.access_token as string;

  const flag = await ctx.store.getFeatureFlag("replay_upload_enabled");
  if (flag) flag.enabled = true;

  return token;
}

function request(
  ctx: AppContext,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return handleRequest(ctx, new Request(`http://test${path}`, init));
}

Deno.test("replay init rejected when feature disabled", async () => {
  const ctx = makeCtx();
  const token = await enableReplayUpload(ctx);
  const flag = await ctx.store.getFeatureFlag("replay_upload_enabled");
  if (flag) flag.enabled = false;

  const res = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      map_id: "classic_default",
      size_bytes: 128,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  });
  assertEquals(res.status, 403);
});

Deno.test("replay init → upload → complete round trip", async () => {
  const ctx = makeCtx();
  const token = await enableReplayUpload(ctx);
  const replayBody = new TextEncoder().encode('{"inputs":[],"seed":1}');
  const canonicalHash = await sha256Hex(replayBody);

  const initRes = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      map_id: "classic_default",
      size_bytes: replayBody.byteLength,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  });
  assertEquals(initRes.status, 201);
  const initBody = await initRes.json();
  assertExists(initBody.replay_id);
  assertExists(initBody.upload_url);

  const store = ctx.store as MemoryStore;
  store.simulateReplayUpload(initBody.replay_id, replayBody);

  const completeRes = await request(ctx, `/v1/replays/${initBody.replay_id}/complete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      canonical_hash: canonicalHash,
      input_hash: "abc123",
      duration_ms: 120000,
      score_claim: 50000,
    }),
  });
  assertEquals(completeRes.status, 200);
  const completeBody = await completeRes.json();
  assertEquals(completeBody.validation_status, "accepted");
  assertEquals(completeBody.share_url.includes(initBody.replay_id), true);

  const downloadRes = await request(ctx, `/v1/replays/${initBody.replay_id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(downloadRes.status, 200);
  const downloadBody = await downloadRes.json();
  assertExists(downloadBody.download_url);

  const metaRes = await request(ctx, `/v1/replays/${initBody.replay_id}/meta`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(metaRes.status, 200);
  const metaBody = await metaRes.json();
  assertEquals(metaBody.replay.validation_status, "accepted");
  assertEquals(metaBody.replay.score_claim, 50000);
});

Deno.test("replay complete rejects hash mismatch", async () => {
  const ctx = makeCtx();
  const token = await enableReplayUpload(ctx);
  const replayBody = new TextEncoder().encode('{"inputs":[]}');

  const initRes = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      map_id: "classic_default",
      size_bytes: replayBody.byteLength,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  });
  const { replay_id } = await initRes.json();
  (ctx.store as MemoryStore).simulateReplayUpload(replay_id, replayBody);

  const completeRes = await request(ctx, `/v1/replays/${replay_id}/complete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      canonical_hash: "0".repeat(64),
      input_hash: "abc",
      duration_ms: 1000,
      score_claim: 100,
    }),
  });
  assertEquals(completeRes.status, 400);
});

Deno.test("replay init rejects oversized payload", async () => {
  const ctx = makeCtx();
  const token = await enableReplayUpload(ctx);
  const res = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
      map_id: "classic_default",
      size_bytes: 9999999,
      content_version: "1.0",
      engine_version: "4.5.1",
    }),
  });
  assertEquals(res.status, 413);
});

Deno.test("replay delete returns 204", async () => {
  const ctx = makeCtx();
  const token = await enableReplayUpload(ctx);
  const replayBody = new TextEncoder().encode("{}");
  const hash = await sha256Hex(replayBody);

  const initRes = await request(ctx, "/v1/replays/init", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      run_id: crypto.randomUUID(),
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
      canonical_hash: hash,
      input_hash: "x",
      duration_ms: 1,
      score_claim: 1,
    }),
  });

  const deleteRes = await request(ctx, `/v1/replays/${replay_id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(deleteRes.status, 204);

  const metaRes = await request(ctx, `/v1/replays/${replay_id}/meta`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(metaRes.status, 404);
});

Deno.test("sha256Hex produces lowercase hex", async () => {
  const data = new TextEncoder().encode("pinball");
  const hash = await sha256Hex(data);
  assertEquals(hash.length, 64);
  assertEquals(hash, hash.toLowerCase());
});
