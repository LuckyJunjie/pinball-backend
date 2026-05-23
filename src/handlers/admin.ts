import type { AppContext } from "../services/store.ts";
import type {
  AdminAuditLogResponse,
  AdminBoardEntriesResponse,
  AdminDashboardMetrics,
  AdminPlayerDetail,
  AdminReplayDetailResponse,
} from "../lib/admin_types.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { requireAdminUser } from "../lib/admin_auth.ts";

function parsePagination(url: URL, defaultLimit = 25): { limit: number; offset: number } {
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? defaultLimit)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
  if (Number.isNaN(limit) || Number.isNaN(offset)) {
    throw badRequest("invalid_pagination", "limit and offset must be numbers");
  }
  return { limit, offset };
}

export async function handleAdminDashboardMetrics(
  ctx: AppContext,
  request: Request,
): Promise<AdminDashboardMetrics> {
  await requireAdminUser(ctx, request);
  return ctx.store.getAdminDashboardMetrics();
}

export async function handleAdminSearchPlayers(
  ctx: AppContext,
  request: Request,
  url: URL,
): Promise<{ players: Awaited<ReturnType<AppContext["store"]["searchAdminPlayers"]>>["players"]; pagination: { limit: number; offset: number; total: number } }> {
  await requireAdminUser(ctx, request);
  const { limit, offset } = parsePagination(url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const result = await ctx.store.searchAdminPlayers(query, limit, offset);
  return { players: result.players, pagination: { limit, offset, total: result.total } };
}

export async function handleAdminPlayerDetail(
  ctx: AppContext,
  request: Request,
  playerId: string,
): Promise<AdminPlayerDetail> {
  await requireAdminUser(ctx, request);
  const detail = await ctx.store.getAdminPlayerDetail(playerId);
  if (!detail) {
    throw notFound("Player not found");
  }
  return detail;
}

export async function handleAdminBoardEntries(
  ctx: AppContext,
  request: Request,
  boardId: string,
  url: URL,
): Promise<AdminBoardEntriesResponse> {
  await requireAdminUser(ctx, request);
  const { limit, offset } = parsePagination(url);
  const validationStatus = url.searchParams.get("validation_status") ?? undefined;
  const result = await ctx.store.listAdminBoardEntries(boardId, validationStatus, limit, offset);
  if (!result) {
    throw notFound("Board not found");
  }
  return {
    board_id: boardId,
    entries: result.entries,
    pagination: { limit, offset, total: result.total },
  };
}

export async function handleAdminReplayDetail(
  ctx: AppContext,
  request: Request,
  replayId: string,
): Promise<AdminReplayDetailResponse> {
  await requireAdminUser(ctx, request);
  const detail = await ctx.store.getAdminReplayDetail(replayId);
  if (!detail) {
    throw notFound("Replay not found");
  }
  return detail;
}

export async function handleAdminAuditLog(
  ctx: AppContext,
  request: Request,
  url: URL,
): Promise<AdminAuditLogResponse> {
  await requireAdminUser(ctx, request);
  const { limit, offset } = parsePagination(url, 50);
  const result = await ctx.store.listAdminAuditLog(limit, offset);
  return {
    entries: result.entries,
    pagination: { limit, offset, total: result.total },
  };
}
