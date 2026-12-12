import { CORS_HEADERS, jsonError, normalizeUpstreamError } from "./errors.ts";
import { handleChatRoute } from "./handlers/chat.ts";
import { handleInlineRoute } from "./handlers/inline.ts";
import { handleKeysRoute } from "./handlers/keys.ts";
import type { AiProxyDeps } from "./types.ts";

/**
 * Strips Supabase Edge Function prefixes (`/functions/v1/ai-proxy` or
 * `/ai-proxy`) so routing works identically in unit tests and hosted runtime.
 *
 * @param pathname Raw request URL pathname.
 * @returns Normalized sub-path (e.g. `/keys`, `/chat`, `/inline`).
 */
function normalizeSubPath(pathname: string): string {
  const withoutFn = pathname
    .replace(/^\/functions\/v1\/ai-proxy(?=\/|$)/, "")
    .replace(/^\/ai-proxy(?=\/|$)/, "");
  return withoutFn || "/";
}

/**
 * Main HTTP request handler for the `ai-proxy` Edge Function. Accepts
 * injected dependencies for deterministic unit/handler testing.
 *
 * @param req Incoming HTTP `Request`.
 * @param deps Injected Supabase, crypto, and fetch dependencies.
 * @returns HTTP `Response` with CORS headers attached.
 */
export async function handleAiProxyRequest(
  req: Request,
  deps: AiProxyDeps,
): Promise<Response> {
  if (req.method.toUpperCase() === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    const caller = await deps.authenticateUser(req.headers.get("Authorization"));
    if (!caller) {
      return jsonError("UNAUTHORIZED", "Authentication required", 401);
    }

    const subPath = normalizeSubPath(new URL(req.url).pathname);

    if (subPath === "/keys" || subPath.startsWith("/keys/")) {
      return await handleKeysRoute(req, subPath, caller.userId, deps);
    }

    if (subPath === "/chat") {
      return await handleChatRoute(req, caller, deps);
    }

    if (subPath === "/inline") {
      return await handleInlineRoute(req, caller, deps);
    }

    return jsonError("NOT_FOUND", "Route not found", 404);
  } catch (error) {
    const normalized = normalizeUpstreamError(error);
    return jsonError(normalized.code, normalized.message, normalized.status);
  }
}
