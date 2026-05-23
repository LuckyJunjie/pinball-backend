import type { AppContext } from "./services/store.ts";
import { emptyResponse, getClientVersion, handleError, jsonResponse } from "./lib/http.ts";
import {
  handleAuthLogin,
  handleAuthLogout,
  handleAuthMe,
  handleAuthRefresh,
  handleAuthRegister,
  handleBoardTop,
  handleBoardsList,
  handleHealth,
  handlePublicConfig,
} from "./handlers/v1.ts";
import {
  handleReplayComplete,
  handleReplayDelete,
  handleReplayDownload,
  handleReplayInit,
  handleReplayMeta,
} from "./handlers/replays.ts";
import { handleScoreSubmit } from "./handlers/scores.ts";
import { handleGetSave, handlePutSave, handleSaveMergePreview } from "./handlers/save.ts";
import { handleResendVerification } from "./handlers/auth_email.ts";
import {
  handlePasswordResetConfirm,
  handlePasswordResetRequest,
} from "./handlers/auth_password.ts";
import {
  handleGdprDeleteCancel,
  handleGdprDeleteRequest,
  handleGdprDeleteStatus,
  handleGdprExport,
} from "./handlers/gdpr.ts";
import {
  handleAdminAuditLog,
  handleAdminBoardEntries,
  handleAdminDashboardMetrics,
  handleAdminPlayerDetail,
  handleAdminReplayDetail,
  handleAdminSearchPlayers,
} from "./handlers/admin.ts";
import {
  handleAdminApproveEntry,
  handleAdminBanPlayer,
  handleAdminInvalidateReplay,
  handleAdminRemoveEntry,
  handleAdminRestoreSave,
  handleAdminRotateWeeklyBoard,
  handleAdminUpdateFeatureFlag,
  handleAdminUpdateServerConfig,
} from "./handlers/admin_mutations.ts";
import {
  handleOpsChecklistComplete,
  handleOpsChecklistReset,
  handleOpsReadiness,
  handlePublicLaunchGate,
} from "./handlers/ops_gate.ts";
import { assertClientVersionAllowed, assertNotInMaintenance } from "./middleware/guards.ts";
import { tryServeStatic } from "./static_server.ts";

export async function handleRequest(ctx: AppContext, request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    const staticResponse = await tryServeStatic(path, request.method);
    if (staticResponse) {
      return staticResponse;
    }

    await assertNotInMaintenance(ctx);
    await assertClientVersionAllowed(ctx, getClientVersion(request));

    if (request.method === "GET" && path === "/v1/health") {
      return jsonResponse(await handleHealth(ctx));
    }

    if (request.method === "GET" && path === "/v1/config/public") {
      return jsonResponse(await handlePublicConfig(ctx));
    }

    if (request.method === "GET" && path === "/v1/ops/public-launch-gate") {
      return jsonResponse(await handlePublicLaunchGate(ctx, request));
    }

    if (request.method === "POST" && path === "/v1/auth/register") {
      return jsonResponse(await handleAuthRegister(ctx, request), 201);
    }
    if (request.method === "POST" && path === "/v1/auth/login") {
      return jsonResponse(await handleAuthLogin(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/auth/refresh") {
      return jsonResponse(await handleAuthRefresh(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/auth/logout") {
      return jsonResponse(await handleAuthLogout(ctx, request));
    }
    if (request.method === "GET" && path === "/v1/auth/me") {
      return jsonResponse(await handleAuthMe(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/auth/resend-verification") {
      return jsonResponse(await handleResendVerification(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/auth/password-reset") {
      return jsonResponse(await handlePasswordResetRequest(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/auth/password-reset/confirm") {
      return jsonResponse(await handlePasswordResetConfirm(ctx, request));
    }

    if (request.method === "POST" && path === "/v1/me/export") {
      return jsonResponse(await handleGdprExport(ctx, request));
    }
    if (request.method === "GET" && path === "/v1/me/delete/status") {
      return jsonResponse(await handleGdprDeleteStatus(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/me/delete/cancel") {
      return jsonResponse(await handleGdprDeleteCancel(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/me/delete") {
      return jsonResponse(await handleGdprDeleteRequest(ctx, request));
    }

    if (request.method === "GET" && path === "/v1/admin/dashboard/metrics") {
      return jsonResponse(await handleAdminDashboardMetrics(ctx, request));
    }
    if (request.method === "GET" && path === "/v1/admin/players") {
      return jsonResponse(await handleAdminSearchPlayers(ctx, request, url));
    }
    const adminPlayerMatch = path.match(/^\/v1\/admin\/players\/([^/]+)$/);
    if (request.method === "GET" && adminPlayerMatch) {
      return jsonResponse(
        await handleAdminPlayerDetail(ctx, request, decodeURIComponent(adminPlayerMatch[1])),
      );
    }
    const adminBoardEntriesMatch = path.match(/^\/v1\/admin\/boards\/([^/]+)\/entries$/);
    if (request.method === "GET" && adminBoardEntriesMatch) {
      return jsonResponse(
        await handleAdminBoardEntries(ctx, request, decodeURIComponent(adminBoardEntriesMatch[1]), url),
      );
    }
    const adminReplayMatch = path.match(/^\/v1\/admin\/replays\/([^/]+)$/);
    if (request.method === "GET" && adminReplayMatch) {
      return jsonResponse(
        await handleAdminReplayDetail(ctx, request, decodeURIComponent(adminReplayMatch[1])),
      );
    }
    if (request.method === "GET" && path === "/v1/admin/audit-log") {
      return jsonResponse(await handleAdminAuditLog(ctx, request, url));
    }

    const adminBanMatch = path.match(/^\/v1\/admin\/players\/([^/]+)\/ban$/);
    if (request.method === "POST" && adminBanMatch) {
      return jsonResponse(
        await handleAdminBanPlayer(ctx, request, decodeURIComponent(adminBanMatch[1])),
      );
    }
    const adminApproveEntryMatch = path.match(/^\/v1\/admin\/entries\/([^/]+)\/approve$/);
    if (request.method === "POST" && adminApproveEntryMatch) {
      return jsonResponse(
        await handleAdminApproveEntry(ctx, request, decodeURIComponent(adminApproveEntryMatch[1])),
      );
    }
    const adminRemoveEntryMatch = path.match(/^\/v1\/admin\/entries\/([^/]+)\/remove$/);
    if (request.method === "POST" && adminRemoveEntryMatch) {
      return jsonResponse(
        await handleAdminRemoveEntry(ctx, request, decodeURIComponent(adminRemoveEntryMatch[1])),
      );
    }
    const adminInvalidateReplayMatch = path.match(/^\/v1\/admin\/replays\/([^/]+)\/invalidate$/);
    if (request.method === "POST" && adminInvalidateReplayMatch) {
      return jsonResponse(
        await handleAdminInvalidateReplay(
          ctx,
          request,
          decodeURIComponent(adminInvalidateReplayMatch[1]),
        ),
      );
    }
    const adminRestoreSaveMatch = path.match(/^\/v1\/admin\/saves\/([^/]+)\/restore$/);
    if (request.method === "POST" && adminRestoreSaveMatch) {
      return jsonResponse(
        await handleAdminRestoreSave(ctx, request, decodeURIComponent(adminRestoreSaveMatch[1])),
      );
    }
    const adminFlagMatch = path.match(/^\/v1\/admin\/config\/flags\/([^/]+)$/);
    if (request.method === "PUT" && adminFlagMatch) {
      return jsonResponse(
        await handleAdminUpdateFeatureFlag(ctx, request, decodeURIComponent(adminFlagMatch[1])),
      );
    }
    const adminConfigMatch = path.match(/^\/v1\/admin\/config\/server\/([^/]+)$/);
    if (request.method === "PUT" && adminConfigMatch) {
      return jsonResponse(
        await handleAdminUpdateServerConfig(ctx, request, decodeURIComponent(adminConfigMatch[1])),
      );
    }

    if (request.method === "POST" && path === "/v1/admin/boards/weekly/rotate") {
      return jsonResponse(await handleAdminRotateWeeklyBoard(ctx, request));
    }

    if (request.method === "GET" && path === "/v1/admin/ops/readiness") {
      return jsonResponse(await handleOpsReadiness(ctx, request));
    }
    const opsCompleteMatch = path.match(/^\/v1\/admin\/ops\/checklist\/([^/]+)\/complete$/);
    if (request.method === "POST" && opsCompleteMatch) {
      return jsonResponse(
        await handleOpsChecklistComplete(ctx, request, decodeURIComponent(opsCompleteMatch[1])),
      );
    }
    const opsResetMatch = path.match(/^\/v1\/admin\/ops\/checklist\/([^/]+)\/reset$/);
    if (request.method === "POST" && opsResetMatch) {
      return jsonResponse(
        await handleOpsChecklistReset(ctx, request, decodeURIComponent(opsResetMatch[1])),
      );
    }

    if (request.method === "GET" && path === "/v1/leaderboards/boards") {
      return jsonResponse(await handleBoardsList(ctx));
    }

    const boardTopMatch = path.match(/^\/v1\/leaderboards\/boards\/([^/]+)\/top$/);
    if (request.method === "GET" && boardTopMatch) {
      return jsonResponse(await handleBoardTop(ctx, decodeURIComponent(boardTopMatch[1]), url));
    }

    const boardScoreMatch = path.match(/^\/v1\/(?:leaderboards\/boards|boards)\/([^/]+)\/scores$/);
    if (request.method === "POST" && boardScoreMatch) {
      return jsonResponse(
        await handleScoreSubmit(ctx, request, decodeURIComponent(boardScoreMatch[1])),
        201,
      );
    }

    if (request.method === "GET" && path === "/v1/save") {
      return jsonResponse(await handleGetSave(ctx, request));
    }
    if (request.method === "PUT" && path === "/v1/save") {
      return jsonResponse(await handlePutSave(ctx, request));
    }
    if (request.method === "POST" && path === "/v1/save/merge-preview") {
      return jsonResponse(await handleSaveMergePreview(ctx, request));
    }

    if (request.method === "POST" && path === "/v1/replays/init") {
      return jsonResponse(await handleReplayInit(ctx, request), 201);
    }

    const replayCompleteMatch = path.match(/^\/v1\/replays\/([^/]+)\/complete$/);
    if (request.method === "POST" && replayCompleteMatch) {
      return jsonResponse(
        await handleReplayComplete(ctx, request, decodeURIComponent(replayCompleteMatch[1])),
      );
    }

    const replayMetaMatch = path.match(/^\/v1\/replays\/([^/]+)\/meta$/);
    if (request.method === "GET" && replayMetaMatch) {
      return jsonResponse(await handleReplayMeta(ctx, request, decodeURIComponent(replayMetaMatch[1])));
    }

    const replayIdMatch = path.match(/^\/v1\/replays\/([^/]+)$/);
    if (replayIdMatch) {
      const replayId = decodeURIComponent(replayIdMatch[1]);
      if (request.method === "GET") {
        return jsonResponse(await handleReplayDownload(ctx, request, replayId));
      }
      if (request.method === "DELETE") {
        await handleReplayDelete(ctx, request, replayId);
        return emptyResponse(204);
      }
    }

    return jsonResponse({ error: { code: "not_found", message: "Route not found" } }, 404);
  } catch (error) {
    return handleError(error);
  }
}

function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}
