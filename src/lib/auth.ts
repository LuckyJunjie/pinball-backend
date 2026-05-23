import type { AppContext } from "../services/store.ts";
import type { AuthUser } from "../lib/types.ts";
import { unauthorized } from "../lib/errors.ts";
import { getBearerToken } from "../lib/http.ts";

export async function requireAuthUser(ctx: AppContext, request: Request): Promise<AuthUser> {
  const token = getBearerToken(request);
  if (!token) {
    throw unauthorized();
  }
  const user = await ctx.store.getUserFromToken(token);
  if (!user) {
    throw unauthorized();
  }
  return user;
}
