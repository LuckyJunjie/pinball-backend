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

Deno.test("POST /v1/auth/password-reset returns generic success", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "unknown@example.com" }),
  });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ok, true);
  assertEquals(body.message.includes("If the email is registered"), true);
});

Deno.test("POST /v1/auth/password-reset rejects invalid email", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "not-an-email" }),
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "invalid_email");
});

Deno.test("POST /v1/auth/password-reset rejected when feature disabled", async () => {
  const ctx = makeCtx();
  const flag = await ctx.store.getFeatureFlag("password_reset_enabled");
  if (flag) flag.enabled = false;

  const res = await request(ctx, "/v1/auth/password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "user@example.com" }),
  });
  assertEquals(res.status, 403);
});

Deno.test("password reset confirm updates password and login succeeds", async () => {
  const ctx = makeCtx();
  const email = "reset-flow@example.com";
  const oldPassword = "secret123";
  const newPassword = "newsecret99";

  const register = await request(ctx, "/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: oldPassword,
      display_name: "RST",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
    }),
  });
  const { session } = await register.json();

  const confirm = await request(ctx, "/v1/auth/password-reset/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      new_password: newPassword,
    }),
  });
  assertEquals(confirm.status, 200);

  const oldLogin = await request(ctx, "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: oldPassword }),
  });
  assertEquals(oldLogin.status, 401);

  const newLogin = await request(ctx, "/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: newPassword }),
  });
  assertEquals(newLogin.status, 200);
});

Deno.test("password reset confirm rejects weak password", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/password-reset/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      access_token: "access_fake",
      refresh_token: "refresh_fake",
      new_password: "short",
    }),
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error.code, "weak_password");
});

Deno.test("password reset confirm rejects invalid recovery token", async () => {
  const ctx = makeCtx();
  const res = await request(ctx, "/v1/auth/password-reset/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      access_token: "access_invalid_token",
      refresh_token: "refresh_invalid_token",
      new_password: "validpass1",
    }),
  });
  assertEquals(res.status, 401);
});

Deno.test("password reset request is rate limited", async () => {
  const ctx = makeCtx();
  const email = "rate-limit@example.com";
  for (let i = 0; i < 3; i += 1) {
    const res = await request(ctx, "/v1/auth/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    assertEquals(res.status, 200);
  }
  const blocked = await request(ctx, "/v1/auth/password-reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  assertEquals(blocked.status, 429);
});
