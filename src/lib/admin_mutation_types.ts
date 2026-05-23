import { badRequest } from "./errors.ts";

export function requireAdminReason(body: { reason?: string }): string {
  const reason = body.reason?.trim();
  if (!reason || reason.length < 3) {
    throw badRequest("reason_required", "A reason of at least 3 characters is required");
  }
  return reason;
}
