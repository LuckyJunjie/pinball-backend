import type { AppContext } from "../services/store.ts";
import type {
  SaveGetResponse,
  SaveMergePreviewInput,
  SaveMergePreviewResponse,
  SavePutInput,
  SavePutResponse,
} from "../lib/save_types.ts";
import { parseIfMatchRevision } from "../lib/save_types.ts";
import { badRequest } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAuthUser } from "../lib/auth.ts";
import { assertFeatureEnabled, assertEmailVerified, checkRateLimit } from "../middleware/guards.ts";
import { mergeSavePreview } from "../services/save_merge.ts";

export async function getSaveUploadRateLimit(ctx: AppContext): Promise<number> {
  const entry = await ctx.store.getServerConfig("save_upload_rate_limit_per_hour");
  return Number(entry?.value ?? ctx.config.saveUploadRateLimitPerHour);
}

export async function handleGetSave(ctx: AppContext, request: Request): Promise<SaveGetResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "cloud_save_download_enabled");
  return ctx.store.getPlayerSave(user.id);
}

export async function handlePutSave(
  ctx: AppContext,
  request: Request,
): Promise<SavePutResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "cloud_save_upload_enabled");
  await assertEmailVerified(ctx, user.id);

  const rateLimit = await getSaveUploadRateLimit(ctx);
  await checkRateLimit(ctx, `save_upload:${user.id}`, rateLimit);

  const ifMatch = parseIfMatchRevision(request.headers.get("if-match"));
  if (ifMatch === null) {
    throw badRequest("missing_if_match", "If-Match header with revision is required");
  }

  const body = await parseJsonBody<Partial<SavePutInput>>(request);
  if (body.schema_version === undefined || !body.save_data) {
    throw badRequest("invalid_body", "schema_version and save_data are required");
  }
  if (typeof body.save_data !== "object" || Array.isArray(body.save_data)) {
    throw badRequest("invalid_body", "save_data must be a JSON object");
  }

  return ctx.store.putPlayerSave(user.id, ifMatch, {
    schema_version: body.schema_version,
    save_data: body.save_data as Record<string, unknown>,
    device_id: body.device_id,
  });
}

export async function handleSaveMergePreview(
  ctx: AppContext,
  request: Request,
): Promise<SaveMergePreviewResponse> {
  await requireAuthUser(ctx, request);
  const body = await parseJsonBody<Partial<SaveMergePreviewInput>>(request);
  if (!body.local_save || !body.remote_save) {
    throw badRequest("invalid_body", "local_save and remote_save are required");
  }
  if (typeof body.local_save !== "object" || typeof body.remote_save !== "object") {
    throw badRequest("invalid_body", "local_save and remote_save must be objects");
  }
  return mergeSavePreview(
    body.local_save as Record<string, unknown>,
    body.remote_save as Record<string, unknown>,
  );
}
