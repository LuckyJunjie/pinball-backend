import type { AppContext } from "./store.ts";
import { badRequest, ApiError } from "../lib/errors.ts";
import type { ReplayCompleteInput, ReplayInitInput } from "../lib/replay_types.ts";

export interface ReplayLimits {
  maxReplaysPerUser: number;
  maxReplaySizeBytes: number;
  uploadRateLimitPerHour: number;
}

export async function getReplayLimits(ctx: AppContext): Promise<ReplayLimits> {
  const maxReplays = await ctx.store.getServerConfig("max_replays_per_user");
  const maxSizeKb = await ctx.store.getServerConfig("max_replay_size_kb");
  const rateLimit = await ctx.store.getServerConfig("replay_upload_rate_limit_per_hour");
  return {
    maxReplaysPerUser: Number(maxReplays?.value ?? 50),
    maxReplaySizeBytes: Number(maxSizeKb?.value ?? 512) * 1024,
    uploadRateLimitPerHour: Number(rateLimit?.value ?? ctx.config.replayUploadRateLimitPerHour),
  };
}

export function validateReplayInitBody(body: Partial<ReplayInitInput>): ReplayInitInput {
  if (
    !body.run_id || !body.map_id || body.size_bytes === undefined || !body.content_version ||
    !body.engine_version
  ) {
    throw badRequest(
      "invalid_body",
      "run_id, map_id, size_bytes, content_version, engine_version required",
    );
  }
  if (!Number.isFinite(body.size_bytes) || body.size_bytes <= 0) {
    throw badRequest("invalid_body", "size_bytes must be a positive number");
  }
  return body as ReplayInitInput;
}

export function validateReplayCompleteBody(body: Partial<ReplayCompleteInput>): ReplayCompleteInput {
  if (
    !body.canonical_hash || !body.input_hash || body.duration_ms === undefined ||
    body.score_claim === undefined
  ) {
    throw badRequest(
      "invalid_body",
      "canonical_hash, input_hash, duration_ms, score_claim required",
    );
  }
  if (body.duration_ms < 0) {
    throw badRequest("invalid_body", "duration_ms must be non-negative");
  }
  if (body.score_claim < 0) {
    throw badRequest("invalid_body", "score_claim must be non-negative");
  }
  return body as ReplayCompleteInput;
}

export function buildShareUrl(ctx: AppContext, replayId: string): string {
  return `${ctx.config.shareBaseUrl.replace(/\/$/, "")}/r/${replayId}`;
}

export function replayQuotaExceeded(message = "Replay storage quota exceeded") {
  return new ApiError(507, "replay_quota_exceeded", message);
}

export function replayTooLarge(message = "Replay exceeds maximum size") {
  return new ApiError(413, "replay_too_large", message);
}
