import type { AppContext } from "../services/store.ts";
import type {
  AuthMeResponse,
  AuthSessionResponse,
  BoardListResponse,
  BoardTopResponse,
  HealthResponse,
  PublicConfigResponse,
} from "../lib/types.ts";
import { badRequest, notFound, unauthorized } from "../lib/errors.ts";
import { getBearerToken, parseJsonBody } from "../lib/http.ts";
import type { AuthCredentials, AuthRegisterInput } from "../services/store.ts";
import { assertConsentVersionsCurrent, loadLegalConfig } from "../services/privacy_consent.ts";

export async function handleHealth(ctx: AppContext): Promise<HealthResponse> {
  const dbOk = await ctx.store.ping();
  const envEntry = await ctx.store.getServerConfig("environment");
  return {
    status: dbOk ? "ok" : "degraded",
    version: ctx.config.version,
    environment: String(envEntry?.value ?? ctx.config.environment),
    checks: {
      database: dbOk ? "ok" : "error",
      storage: "skipped",
    },
  };
}

export async function handlePublicConfig(ctx: AppContext): Promise<PublicConfigResponse> {
  const flags = await ctx.store.listFeatureFlags();
  const policy = await ctx.store.getClientVersionPolicy();
  const maintenance = flags.find((f) => f.key === "maintenance_mode");
  const feature_flags: Record<string, boolean> = {};
  for (const flag of flags) {
    if (flag.key !== "maintenance_mode") {
      feature_flags[flag.key] = flag.enabled;
    }
  }
  return {
    feature_flags,
    client_version_policy: policy,
    maintenance_mode: maintenance?.enabled ?? false,
    legal: await loadLegalConfig(ctx),
  };
}

export async function handleAuthRegister(
  ctx: AppContext,
  request: Request,
): Promise<AuthSessionResponse> {
  const body = await parseJsonBody<Partial<AuthRegisterInput>>(request);
  if (!body.email || !body.password || !body.display_name || !body.tos_version || !body.privacy_version) {
    throw badRequest("invalid_body", "email, password, display_name, tos_version, privacy_version required");
  }
  await assertConsentVersionsCurrent(ctx, body.tos_version, body.privacy_version);
  const session = await ctx.store.register(body as AuthRegisterInput);
  return { session };
}

export async function handleAuthLogin(
  ctx: AppContext,
  request: Request,
): Promise<AuthSessionResponse> {
  const body = await parseJsonBody<Partial<AuthCredentials>>(request);
  if (!body.email || !body.password) {
    throw badRequest("invalid_body", "email and password required");
  }
  const session = await ctx.store.login(body as AuthCredentials);
  return { session };
}

export async function handleAuthRefresh(
  ctx: AppContext,
  request: Request,
): Promise<AuthSessionResponse> {
  const body = await parseJsonBody<{ refresh_token?: string }>(request);
  if (!body.refresh_token) {
    throw badRequest("invalid_body", "refresh_token required");
  }
  const session = await ctx.store.refresh(body.refresh_token);
  return { session };
}

export async function handleAuthLogout(ctx: AppContext, request: Request): Promise<{ ok: true }> {
  const token = getBearerToken(request);
  if (token) {
    await ctx.store.logout(token);
  }
  return { ok: true };
}

export async function handleAuthMe(ctx: AppContext, request: Request): Promise<AuthMeResponse> {
  const token = getBearerToken(request);
  if (!token) {
    throw unauthorized();
  }
  const user = await ctx.store.getUserFromToken(token);
  if (!user) {
    throw unauthorized();
  }
  const profile = await ctx.store.getProfile(user.id);
  return { user, profile };
}

export async function handleBoardsList(ctx: AppContext): Promise<BoardListResponse> {
  const boards = await ctx.store.listBoards();
  return { boards };
}

export async function handleBoardTop(
  ctx: AppContext,
  boardId: string,
  url: URL,
): Promise<BoardTopResponse> {
  const board = await ctx.store.getBoard(boardId);
  if (!board) {
    throw notFound(`Board '${boardId}' not found`);
  }
  const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit") ?? "25", 10), 1), 100);
  const offset = Math.max(Number.parseInt(url.searchParams.get("offset") ?? "0", 10), 0);
  const { entries, total } = await ctx.store.listBoardEntries(boardId, limit, offset);
  return {
    board_id: board.id,
    entries: entries.map((entry, index) => ({
      rank: offset + index + 1,
      initials: entry.initials,
      score: entry.score,
      character_key: entry.character_key,
      map_id: entry.map_id,
      submitted_at: entry.submitted_at,
    })),
    pagination: { limit, offset, total },
  };
}
