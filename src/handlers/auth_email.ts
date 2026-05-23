import type { AppContext } from "../services/store.ts";
import { badRequest } from "../lib/errors.ts";
import { requireAuthUser } from "../lib/auth.ts";
import { assertFeatureEnabled, checkRateLimit } from "../middleware/guards.ts";

export async function handleResendVerification(
  ctx: AppContext,
  request: Request,
): Promise<{ ok: true; message: string }> {
  const user = await requireAuthUser(ctx, request);
  if (user.email_verified) {
    throw badRequest("already_verified", "Email is already verified");
  }

  await assertFeatureEnabled(ctx, "registration_enabled");
  await checkRateLimit(ctx, `resend_verification:${user.id}`, 3);

  await ctx.store.resendVerificationEmail(user.id, user.email);
  return { ok: true, message: "Verification email sent" };
}
