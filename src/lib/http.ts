import type { ApiErrorBody } from "./types.ts";
import { ApiError } from "./errors.ts";
import { SaveRevisionConflictError } from "./save_types.ts";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
};

export function jsonResponse(body: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

export function emptyResponse(status = 204): Response {
  return new Response(null, { status });
}

export function errorResponse(error: ApiError): Response {
  return jsonResponse(error.toBody(), error.status);
}

export function handleError(error: unknown): Response {
  if (error instanceof ApiError) {
    return errorResponse(error);
  }
  if (error instanceof SaveRevisionConflictError) {
    return jsonResponse(error.toBody(), error.status);
  }
  console.error("Unhandled error:", error);
  const body: ApiErrorBody = {
    error: { code: "internal_error", message: "Internal server error" },
  };
  return new Response(JSON.stringify(body), { status: 500, headers: JSON_HEADERS });
}

export function parseJsonBody<T>(request: Request): Promise<T> {
  return request.json() as Promise<T>;
}

export function getBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length).trim() || null;
}

export function getClientVersion(request: Request): string | null {
  return request.headers.get("x-client-version");
}

export function getRequestId(request: Request): string {
  return request.headers.get("x-request-id") ?? crypto.randomUUID();
}
