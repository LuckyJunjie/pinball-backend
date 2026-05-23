import type { ApiErrorBody } from "./types.ts";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }

  toBody(): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function badRequest(code: string, message: string, details?: Record<string, unknown>) {
  return new ApiError(400, code, message, details);
}

export function unauthorized(message = "Unauthorized") {
  return new ApiError(401, "unauthorized", message);
}

export function forbidden(code: string, message: string) {
  return new ApiError(403, code, message);
}

export function notFound(message: string) {
  return new ApiError(404, "not_found", message);
}

export function conflict(code: string, message: string) {
  return new ApiError(409, code, message);
}

export function tooManyRequests(message = "Rate limit exceeded") {
  return new ApiError(429, "rate_limit_exceeded", message);
}

export function serviceUnavailable(message: string) {
  return new ApiError(503, "service_unavailable", message);
}

export function payloadTooLarge(code: string, message: string) {
  return new ApiError(413, code, message);
}

export function insufficientStorage(message: string) {
  return new ApiError(507, "replay_quota_exceeded", message);
}
