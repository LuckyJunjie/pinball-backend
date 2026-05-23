import type { AppContext } from "../services/store.ts";
import type { OpsReadinessResponse } from "../lib/ops_gate_types.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAdminUser } from "../lib/admin_auth.ts";
import { requireAdminReason } from "../lib/admin_mutation_types.ts";
import { assertFeatureEnabled } from "../middleware/guards.ts";

export async function handleOpsReadiness(
  ctx: AppContext,
  request: Request,
): Promise<OpsReadinessResponse> {
  await requireAdminUser(ctx, request);
  return ctx.store.getOpsReadiness();
}

export async function handleOpsChecklistComplete(
  ctx: AppContext,
  request: Request,
  itemId: string,
): Promise<OpsReadinessResponse> {
  await assertFeatureEnabled(ctx, "admin_mutations_enabled");
  const admin = await requireAdminUser(ctx, request, "liveops");
  const body = await parseJsonBody<{ reason?: string; notes?: string }>(request);
  const reason = requireAdminReason(body);
  const updated = await ctx.store.completeOpsGateItem(admin, itemId, reason, body.notes ?? null);
  if (!updated) {
    throw notFound("Ops gate checklist item not found");
  }
  return updated;
}

export async function handleOpsChecklistReset(
  ctx: AppContext,
  request: Request,
  itemId: string,
): Promise<OpsReadinessResponse> {
  await assertFeatureEnabled(ctx, "admin_mutations_enabled");
  const admin = await requireAdminUser(ctx, request, "super_admin");
  const body = await parseJsonBody<{ reason?: string }>(request);
  const reason = requireAdminReason(body);
  const updated = await ctx.store.resetOpsGateItem(admin, itemId, reason);
  if (!updated) {
    throw notFound("Ops gate checklist item not found");
  }
  return updated;
}

export async function handlePublicLaunchGate(
  ctx: AppContext,
  request: Request,
): Promise<{ public_launch_ready: boolean; blockers: string[] }> {
  if (request.method !== "GET") {
    throw badRequest("method_not_allowed", "GET only");
  }
  const readiness = await ctx.store.getOpsReadiness();
  return {
    public_launch_ready: readiness.public_launch_ready,
    blockers: readiness.blockers,
  };
}
