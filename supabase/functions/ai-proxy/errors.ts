import { SsrfValidationError } from "./ssrf.ts";

/** Canonical error codes returned by `ai-proxy` HTTP and streaming responses. */
export type AiProxyErrorCode =
  | "UNAUTHORIZED"
  | "NO_API_KEY"
  | "DOCUMENT_READ_ONLY"
  | "SSRF_BLOCKED"
  | "INVALID_API_KEY"
  | "MODEL_NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_ERROR"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

/** Shared CORS headers attached to all `ai-proxy` responses. */
export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};

/** Structured domain error carrying an HTTP status and canonical error code. */
export class AiProxyError extends Error {
  readonly code: AiProxyErrorCode;
  readonly status: number;

  /**
   * Creates a new `AiProxyError`.
   *
   * @param code Canonical machine-readable error code.
   * @param message Safe user-facing error description.
   * @param status HTTP status code.
   */
  constructor(code: AiProxyErrorCode, message: string, status = 400) {
    super(message);
    this.name = "AiProxyError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Redacts common API key and Bearer token patterns so secrets never leak in
 * logs or normalized error messages.
 *
 * @param text Raw error message or text.
 * @returns Sanitized text with secret tokens replaced by `[REDACTED]`.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{6,}|AIza[A-Za-z0-9_-]{6,})\b/g, "[REDACTED]");
}

/**
 * Builds a JSON `Response` with shared CORS headers.
 *
 * @param body JSON-serializable payload.
 * @param status HTTP status code (defaults to `200`).
 * @returns Standard `Response` with `Content-Type: application/json`.
 */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

/**
 * Builds a structured JSON error `Response` with shared CORS headers.
 *
 * @param code Canonical error code.
 * @param message Human-readable error message.
 * @param status HTTP status code.
 * @returns JSON `Response` `{ code, message }`.
 */
export function jsonError(
  code: AiProxyErrorCode,
  message: string,
  status: number,
): Response {
  return jsonResponse({ code, message: redactSecrets(message) }, status);
}

/**
 * Normalizes upstream provider, SSRF, timeout, or domain errors into a
 * structured `{ status, code, message }` tuple without leaking secrets or stacks.
 *
 * @param error Unknown thrown value from a handler or upstream provider call.
 * @returns Normalized error descriptor.
 */
export function normalizeUpstreamError(error: unknown): {
  status: number;
  code: AiProxyErrorCode;
  message: string;
} {
  if (error instanceof AiProxyError) {
    return {
      status: error.status,
      code: error.code,
      message: redactSecrets(error.message),
    };
  }

  if (error instanceof SsrfValidationError) {
    return {
      status: 400,
      code: "SSRF_BLOCKED",
      message: error.message,
    };
  }

  if (error instanceof DOMException && error.name === "TimeoutError") {
    return {
      status: 504,
      code: "UPSTREAM_TIMEOUT",
      message: "AI provider request timed out",
    };
  }

  const record = typeof error === "object" && error !== null
    ? (error as {
      statusCode?: unknown;
      status?: unknown;
      message?: unknown;
      lastError?: unknown;
      cause?: unknown;
    })
    : {};

  // Unwrap AI SDK RetryError (lastError) or wrapped cause if outer error has no status.
  if (
    typeof record.statusCode !== "number" &&
    typeof record.status !== "number" &&
    (record.lastError || record.cause)
  ) {
    return normalizeUpstreamError(record.lastError ?? record.cause);
  }

  const statusCode = typeof record.statusCode === "number"
    ? record.statusCode
    : typeof record.status === "number"
    ? record.status
    : undefined;
  const rawMessage = typeof record.message === "string"
    ? redactSecrets(record.message)
    : "AI provider request failed";

  if (statusCode === 401 || statusCode === 403) {
    return {
      status: 400,
      code: "INVALID_API_KEY",
      message: "API key was rejected by the provider",
    };
  }
  if (statusCode === 404) {
    return {
      status: 400,
      code: "MODEL_NOT_FOUND",
      message: "Model or endpoint not found on the provider",
    };
  }
  if (statusCode === 429) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      message: "Provider rate limit or quota exceeded",
    };
  }

  return {
    status: 502,
    code: "UPSTREAM_ERROR",
    message: rawMessage,
  };
}
