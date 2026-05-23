import type { AppContext } from "../services/store.ts";
import { forbidden, serviceUnavailable } from "../lib/errors.ts";
import { compareSemver } from "../lib/semver.ts";

export async function assertNotInMaintenance(ctx: AppContext): Promise<void> {
  const flag = await ctx.store.getFeatureFlag("maintenance_mode");
  if (flag?.enabled) {
    throw serviceUnavailable("Service is in maintenance mode");
  }
}

export async function assertClientVersionAllowed(
  ctx: AppContext,
  clientVersion: string | null,
): Promise<void> {
  if (!clientVersion) {
    return;
  }
  const policy = await ctx.store.getClientVersionPolicy();
  if (policy.blocked_client_versions.includes(clientVersion)) {
    throw forbidden("client_version_blocked", "Client version is blocked");
  }
  if (compareSemver(clientVersion, policy.min_supported_client_version) < 0) {
    throw forbidden("client_version_unsupported", "Client version is too old");
  }
}

export async function assertFeatureEnabled(ctx: AppContext, key: string): Promise<void> {
  const flag = await ctx.store.getFeatureFlag(key);
  if (!flag?.enabled) {
    throw forbidden("feature_disabled", `Feature '${key}' is disabled`);
  }
}

export async function assertEmailVerified(ctx: AppContext, userId: string): Promise<void> {
  const flag = await ctx.store.getFeatureFlag("email_verification_enforced");
  if (!flag?.enabled) {
    return;
  }
  const verified = await ctx.store.isEmailVerified(userId);
  if (!verified) {
    throw forbidden("email_not_verified", "Email verification required");
  }
}

export async function assertNotBanned(ctx: AppContext, userId: string): Promise<void> {
  if (await ctx.store.isPlayerBanned(userId)) {
    throw forbidden("player_banned", "Account is banned");
  }
}

export async function checkRateLimit(
  ctx: AppContext,
  bucketKey: string,
  limit: number,
  windowMs = 3_600_000,
): Promise<void> {
  await ctx.store.incrementRateLimit(bucketKey, limit, windowMs);
}
