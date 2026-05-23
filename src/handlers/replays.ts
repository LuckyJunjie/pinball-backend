import type { AppContext } from "../services/store.ts";
import type {
  ReplayCompleteResponse,
  ReplayDownloadResponse,
  ReplayInitResponse,
  ReplayMetaResponse,
} from "../lib/replay_types.ts";
import { notFound } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAuthUser } from "../lib/auth.ts";
import {
  buildShareUrl,
  getReplayLimits,
  replayQuotaExceeded,
  replayTooLarge,
  validateReplayCompleteBody,
  validateReplayInitBody,
} from "../services/replay_helpers.ts";
import { assertFeatureEnabled, checkRateLimit } from "../middleware/guards.ts";

export async function handleReplayInit(
  ctx: AppContext,
  request: Request,
): Promise<ReplayInitResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "replay_upload_enabled");
  const limits = await getReplayLimits(ctx);
  await checkRateLimit(ctx, `replay_upload:${user.id}`, limits.uploadRateLimitPerHour);

  const body = validateReplayInitBody(await parseJsonBody(request));
  if (body.size_bytes > limits.maxReplaySizeBytes) {
    throw replayTooLarge();
  }
  const count = await ctx.store.countUserReplays(user.id);
  if (count >= limits.maxReplaysPerUser) {
    throw replayQuotaExceeded();
  }

  return ctx.store.initReplay(user.id, body);
}

export async function handleReplayComplete(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<ReplayCompleteResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "replay_upload_enabled");

  const body = validateReplayCompleteBody(await parseJsonBody(request));
  const result = await ctx.store.completeReplay(user.id, replayId, body);
  return { ...result, share_url: buildShareUrl(ctx, result.replay_id) };
}

export async function handleReplayDownload(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<ReplayDownloadResponse> {
  const token = request.headers.get("authorization");
  let userId: string | null = null;
  if (token?.startsWith("Bearer ")) {
    const user = await ctx.store.getUserFromToken(token.slice("Bearer ".length).trim());
    userId = user?.id ?? null;
  }

  const download = await ctx.store.getReplayDownload(userId, replayId);
  if (!download) {
    throw notFound(`Replay '${replayId}' not found`);
  }
  return download;
}

export async function handleReplayMeta(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<ReplayMetaResponse> {
  const token = request.headers.get("authorization");
  let userId: string | null = null;
  if (token?.startsWith("Bearer ")) {
    const user = await ctx.store.getUserFromToken(token.slice("Bearer ".length).trim());
    userId = user?.id ?? null;
  }

  const replay = await ctx.store.getReplay(userId, replayId);
  if (!replay) {
    throw notFound(`Replay '${replayId}' not found`);
  }
  const { storage_key: _storageKey, ...meta } = replay;
  return { replay: meta };
}

export async function handleReplayDelete(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<void> {
  const user = await requireAuthUser(ctx, request);
  const deleted = await ctx.store.deleteReplay(user.id, replayId);
  if (!deleted) {
    throw notFound(`Replay '${replayId}' not found`);
  }
}
