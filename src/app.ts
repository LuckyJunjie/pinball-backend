import type { AppContext } from "./services/store.ts";
import { handleError, getClientVersion, jsonResponse } from "./lib/http.ts";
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
import { assertClientVersionAllowed, assertNotInMaintenance } from "./middleware/guards.ts";

export async function handleRequest(ctx: AppContext, request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    await assertNotInMaintenance(ctx);
    await assertClientVersionAllowed(ctx, getClientVersion(request));

    if (request.method === "GET" && path === "/v1/health") {
      return jsonResponse(await handleHealth(ctx));
    }

    if (request.method === "GET" && path === "/v1/config/public") {
      return jsonResponse(await handlePublicConfig(ctx));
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

    if (request.method === "GET" && path === "/v1/leaderboards/boards") {
      return jsonResponse(await handleBoardsList(ctx));
    }

    const boardTopMatch = path.match(/^\/v1\/leaderboards\/boards\/([^/]+)\/top$/);
    if (request.method === "GET" && boardTopMatch) {
      return jsonResponse(await handleBoardTop(ctx, decodeURIComponent(boardTopMatch[1]), url));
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
