import { assertEquals } from "@std/assert";
import { handleRequest } from "../../src/app.ts";
import { mergeSavePreview } from "../../src/services/save_merge.ts";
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

async function authToken(ctx: AppContext, email = "save@example.com"): Promise<string> {
  const res = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: "secret123",
      display_name: "SAV",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  assertEquals(res.status, 201);
  const body = await res.json();
  return body.session.access_token as string;
}

async function enableCloudSave(ctx: AppContext): Promise<void> {
  const download = await ctx.store.getFeatureFlag("cloud_save_download_enabled");
  if (download) download.enabled = true;
  const upload = await ctx.store.getFeatureFlag("cloud_save_upload_enabled");
  if (upload) upload.enabled = true;
}

Deno.test("GET /v1/save returns revision 0 for new user", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx);

  const res = await request(ctx, "/v1/save", {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.revision, 0);
  assertEquals(body.etag, "rev-0");
  assertEquals(body.save_data, {});
});

Deno.test("PUT /v1/save creates revision 1 from revision 0", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx, "save-create@example.com");

  const putRes = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({
      schema_version: 1,
      save_data: { coins: 100, upgrades: { flipper: 1 } },
      device_id: "device-a",
    }),
  });
  assertEquals(putRes.status, 200);
  const putBody = await putRes.json();
  assertEquals(putBody.revision, 1);
  assertEquals(putBody.etag, "rev-1");

  const getRes = await request(ctx, "/v1/save", {
    headers: { authorization: `Bearer ${token}` },
  });
  const getBody = await getRes.json();
  assertEquals(getBody.revision, 1);
  assertEquals(getBody.save_data.coins, 100);
});

Deno.test("PUT /v1/save with stale If-Match returns 409 and server copy", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx, "save-conflict@example.com");

  await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({
      schema_version: 1,
      save_data: { coins: 50 },
    }),
  });

  const conflict = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({
      schema_version: 1,
      save_data: { coins: 999 },
    }),
  });
  assertEquals(conflict.status, 409);
  const body = await conflict.json();
  assertEquals(body.error.code, "revision_conflict");
  assertEquals(body.error.details.revision, 1);
  assertEquals(body.error.details.save_data.coins, 50);
});

Deno.test("PUT /v1/save accepts If-Match etag form rev-N", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx, "save-etag@example.com");

  await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({ schema_version: 1, save_data: { coins: 1 } }),
  });

  const res = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "rev-1",
    },
    body: JSON.stringify({ schema_version: 1, save_data: { coins: 2 } }),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.revision, 2);
});

Deno.test("PUT /v1/save rejected when cloud_save_upload_enabled is off", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx, "save-flag@example.com");
  const upload = await ctx.store.getFeatureFlag("cloud_save_upload_enabled");
  if (upload) upload.enabled = false;

  const res = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "if-match": "0",
    },
    body: JSON.stringify({ schema_version: 1, save_data: {} }),
  });
  assertEquals(res.status, 403);
});

Deno.test("POST /v1/save/merge-preview merges coins with max", async () => {
  const ctx = makeCtx();
  const token = await authToken(ctx, "save-merge@example.com");

  const res = await request(ctx, "/v1/save/merge-preview", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      local_save: { coins: 120, upgrades: { flipper: 2 } },
      remote_save: { coins: 80, upgrades: { flipper: 1, bumper: 3 } },
    }),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.merged_save.coins, 120);
  assertEquals(body.merged_save.upgrades.flipper, 2);
  assertEquals(body.merged_save.upgrades.bumper, 3);
  assertEquals(body.notes.length > 0, true);
});

Deno.test("mergeSavePreview unions purchased_characters", () => {
  const result = mergeSavePreview(
    { purchased_characters: ["sparky", "dino"] },
    { purchased_characters: ["dino", "android"] },
  );
  assertEquals(result.merged_save.purchased_characters, ["dino", "android", "sparky"]);
});

Deno.test("PUT /v1/save requires If-Match header", async () => {
  const ctx = makeCtx();
  await enableCloudSave(ctx);
  const token = await authToken(ctx, "save-no-match@example.com");

  const res = await request(ctx, "/v1/save", {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ schema_version: 1, save_data: {} }),
  });
  assertEquals(res.status, 400);
});
