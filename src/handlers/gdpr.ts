import type { AppContext } from "../services/store.ts";
import type {
  GdprDeleteRequestResponse,
  GdprDeleteStatusResponse,
  GdprExportResponse,
} from "../lib/gdpr_types.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAuthUser } from "../lib/auth.ts";
import { assertFeatureEnabled, checkRateLimit } from "../middleware/guards.ts";

export async function handleGdprExport(
  ctx: AppContext,
  request: Request,
): Promise<GdprExportResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "gdpr_export_enabled");
  await checkRateLimit(ctx, `gdpr_export:${user.id}`, 3);

  const data = await ctx.store.exportUserData(user.id);
  await ctx.store.logPrivacyEvent(user.id, "gdpr.export", { exported_at: data.exported_at });
  return data;
}

export async function handleGdprDeleteRequest(
  ctx: AppContext,
  request: Request,
): Promise<GdprDeleteRequestResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "gdpr_delete_enabled");

  const body = await parseJsonBody<{ confirm?: boolean; reason?: string }>(request);
  if (body.confirm !== true) {
    throw badRequest("confirmation_required", "Set confirm:true to request account deletion");
  }

  await checkRateLimit(ctx, `gdpr_delete:${user.id}`, 1, 86_400_000);
  const result = await ctx.store.requestAccountDeletion(user.id, body.reason);
  await ctx.store.logPrivacyEvent(user.id, "gdpr.delete_requested", {
    scheduled_hard_delete_at: result.scheduled_hard_delete_at,
  });
  return result;
}

export async function handleGdprDeleteCancel(
  ctx: AppContext,
  request: Request,
): Promise<{ ok: true; message: string }> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "gdpr_delete_enabled");

  const cancelled = await ctx.store.cancelAccountDeletion(user.id);
  if (!cancelled) {
    throw notFound("No pending account deletion request");
  }
  return { ok: true, message: "Account deletion cancelled" };
}

export async function handleGdprDeleteStatus(
  ctx: AppContext,
  request: Request,
): Promise<GdprDeleteStatusResponse> {
  const user = await requireAuthUser(ctx, request);
  const status = await ctx.store.getAccountDeletionStatus(user.id);
  if (!status) {
    throw notFound("No account deletion request found");
  }
  return status;
}
