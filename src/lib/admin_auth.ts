import type { AppContext } from "../services/store.ts";
import type { AdminRole, AdminUser } from "./admin_types.ts";
import { adminRoleAtLeast } from "./admin_types.ts";
import { forbidden } from "./errors.ts";
import { requireAuthUser } from "./auth.ts";
import { assertFeatureEnabled } from "../middleware/guards.ts";

export async function requireAdminUser(
  ctx: AppContext,
  request: Request,
  minimumRole: AdminRole = "viewer",
): Promise<AdminUser> {
  await assertFeatureEnabled(ctx, "admin_api_enabled");
  const user = await requireAuthUser(ctx, request);
  const admin = await ctx.store.getAdminUser(user.id);
  if (!admin) {
    throw forbidden("admin_required", "Admin access required");
  }
  if (!adminRoleAtLeast(admin.role, minimumRole)) {
    throw forbidden("insufficient_admin_role", `Requires '${minimumRole}' role or higher`);
  }
  return admin;
}
