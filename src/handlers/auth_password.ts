import type { AppContext } from "../services/store.ts";
import type { PasswordResetConfirmInput, PasswordResetResponse } from "../lib/password_reset_types.ts";
import {
  validateNewPassword,
  validatePasswordResetEmail,
} from "../lib/password_reset_types.ts";
import { badRequest, unauthorized } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { assertFeatureEnabled, checkRateLimit } from "../middleware/guards.ts";

const GENERIC_RESET_MESSAGE =
  "If the email is registered, a password reset link has been sent";

export async function getPasswordResetRateLimit(ctx: AppContext): Promise<number> {
  const entry = await ctx.store.getServerConfig("password_reset_rate_limit_per_hour");
  return Number(entry?.value ?? ctx.config.passwordResetRateLimitPerHour);
}

export async function handlePasswordResetRequest(
  ctx: AppContext,
  request: Request,
): Promise<PasswordResetResponse> {
  await assertFeatureEnabled(ctx, "password_reset_enabled");

  const body = await parseJsonBody<{ email?: string }>(request);
  let email: string;
  try {
    email = validatePasswordResetEmail(body.email);
  } catch (error) {
    const code = error instanceof Error ? error.message : "invalid_body";
    if (code === "invalid_email") {
      throw badRequest("invalid_email", "Valid email address required");
    }
    throw badRequest("invalid_body", "email is required");
  }

  const rateLimit = await getPasswordResetRateLimit(ctx);
  await checkRateLimit(ctx, `password_reset:${email}`, rateLimit);

  await ctx.store.requestPasswordReset(email, ctx.config.passwordResetRedirectUrl);
  return { ok: true, message: GENERIC_RESET_MESSAGE };
}

export async function handlePasswordResetConfirm(
  ctx: AppContext,
  request: Request,
): Promise<PasswordResetResponse> {
  await assertFeatureEnabled(ctx, "password_reset_enabled");

  const body = await parseJsonBody<Partial<PasswordResetConfirmInput>>(request);
  if (!body.access_token || !body.refresh_token) {
    throw badRequest("invalid_body", "access_token and refresh_token are required");
  }

  let newPassword: string;
  try {
    newPassword = validateNewPassword(body.new_password);
  } catch {
    throw badRequest("weak_password", "new_password must be at least 8 characters");
  }

  await checkRateLimit(ctx, `password_reset_confirm:${body.access_token.slice(0, 16)}`, 5);

  try {
    await ctx.store.confirmPasswordReset(body.access_token, body.refresh_token, newPassword);
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_recovery_token") {
      throw unauthorized("Invalid or expired recovery token");
    }
    throw error;
  }

  return { ok: true, message: "Password updated successfully" };
}
