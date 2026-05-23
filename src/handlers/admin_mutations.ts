import type { AppContext } from "../services/store.ts";
import type { FeatureFlag, ServerConfigEntry } from "../lib/types.ts";
import type { SavePutResponse } from "../lib/save_types.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAdminUser } from "../lib/admin_auth.ts";
import { requireAdminReason } from "../lib/admin_mutation_types.ts";
import { assertFeatureEnabled } from "../middleware/guards.ts";

async function assertAdminMutationsEnabled(ctx: AppContext): Promise<void> {
  await assertFeatureEnabled(ctx, "admin_mutations_enabled");
}

export async function handleAdminBanPlayer(
  ctx: AppContext,
  request: Request,
  playerId: string,
): Promise<{ ok: true; banned: boolean }> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "moderator");
  const body = await parseJsonBody<{ banned?: boolean; reason?: string }>(request);
  if (typeof body.banned !== "boolean") {
    throw badRequest("invalid_banned", "banned flag must be boolean");
  }
  const reason = requireAdminReason(body);
  return ctx.store.adminBanPlayer(admin, playerId, body.banned, reason);
}

export async function handleAdminApproveEntry(
  ctx: AppContext,
  request: Request,
  entryId: string,
): Promise<{ ok: true }> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "moderator");
  const body = await parseJsonBody<{ reason?: string }>(request);
  const reason = requireAdminReason(body);
  const result = await ctx.store.adminApproveEntry(admin, entryId, reason);
  if (!result) throw notFound("Entry not found");
  return { ok: true };
}

export async function handleAdminRemoveEntry(
  ctx: AppContext,
  request: Request,
  entryId: string,
): Promise<{ ok: true }> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "moderator");
  const body = await parseJsonBody<{ reason?: string }>(request);
  const reason = requireAdminReason(body);
  const result = await ctx.store.adminRemoveEntry(admin, entryId, reason);
  if (!result) throw notFound("Entry not found");
  return { ok: true };
}

export async function handleAdminInvalidateReplay(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<{ ok: true }> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "moderator");
  const body = await parseJsonBody<{ reason?: string }>(request);
  const reason = requireAdminReason(body);
  const result = await ctx.store.adminInvalidateReplay(admin, replayId, reason);
  if (!result) throw notFound("Replay not found");
  return { ok: true };
}

export async function handleAdminRestoreSave(
  ctx: AppContext,
  request: Request,
  userId: string,
): Promise<SavePutResponse> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "super_admin");
  const body = await parseJsonBody<{ revision_id?: string; reason?: string }>(request);
  if (!body.revision_id) {
    throw badRequest("revision_required", "revision_id is required");
  }
  const reason = requireAdminReason(body);
  const result = await ctx.store.adminRestoreSave(admin, userId, body.revision_id, reason);
  if (!result) throw notFound("Save revision not found");
  return result;
}

export async function handleAdminUpdateFeatureFlag(
  ctx: AppContext,
  request: Request,
  flagKey: string,
): Promise<FeatureFlag> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "liveops");
  const body = await parseJsonBody<{ enabled?: boolean; reason?: string }>(request);
  if (typeof body.enabled !== "boolean") {
    throw badRequest("invalid_enabled", "enabled must be boolean");
  }
  const reason = requireAdminReason(body);
  return ctx.store.adminUpdateFeatureFlag(admin, flagKey, body.enabled, reason);
}

export async function handleAdminUpdateServerConfig(
  ctx: AppContext,
  request: Request,
  configKey: string,
): Promise<ServerConfigEntry> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "liveops");
  const body = await parseJsonBody<{ value?: unknown; reason?: string }>(request);
  if (body.value === undefined) {
    throw badRequest("value_required", "value is required");
  }
  const reason = requireAdminReason(body);
  const result = await ctx.store.adminUpdateServerConfig(admin, configKey, body.value, reason);
  if (!result) throw notFound("Config key not found");
  return result;
}

export async function handleAdminRotateWeeklyBoard(
  ctx: AppContext,
  request: Request,
): Promise<{ board_id: string; previous_board_id: string | null }> {
  await assertAdminMutationsEnabled(ctx);
  const admin = await requireAdminUser(ctx, request, "liveops");
  const body = await parseJsonBody<{ reason?: string }>(request);
  const reason = requireAdminReason(body);
  return ctx.store.rotateWeeklyBoard(admin, reason);
}
