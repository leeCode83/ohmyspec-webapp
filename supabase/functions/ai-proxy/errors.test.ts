import { assertEquals } from "@std/assert";
import {
  AiProxyError,
  jsonError,
  normalizeUpstreamError,
  redactSecrets,
} from "./errors.ts";
import { SsrfValidationError } from "./ssrf.ts";

Deno.test("normalizeUpstreamError maps HTTP 401/403, 404, 429, timeout, and SSRF cleanly", () => {
  assertEquals(
    normalizeUpstreamError({ statusCode: 401, message: "Invalid key sk-secret123" }).code,
    "INVALID_API_KEY",
  );
  assertEquals(
    normalizeUpstreamError({ statusCode: 403, message: "Forbidden" }).code,
    "INVALID_API_KEY",
  );
  assertEquals(
    normalizeUpstreamError({ statusCode: 404, message: "Model not found" }).code,
    "MODEL_NOT_FOUND",
  );
  assertEquals(
    normalizeUpstreamError({ statusCode: 429, message: "Rate limit exceeded" }).code,
    "RATE_LIMITED",
  );
  assertEquals(
    normalizeUpstreamError(new DOMException("Timed out", "TimeoutError")).code,
    "UPSTREAM_TIMEOUT",
  );
  assertEquals(
    normalizeUpstreamError(new SsrfValidationError("Blocked")).code,
    "SSRF_BLOCKED",
  );
  assertEquals(
    normalizeUpstreamError(new AiProxyError("NO_API_KEY", "No key", 422)).code,
    "NO_API_KEY",
  );
});

Deno.test("redactSecrets strips API key and Bearer token patterns", () => {
  const input = "Upstream rejected Bearer sk-proj-abc123456789xyz and key AIzaSyD-1234567890";
  const redacted = redactSecrets(input);

  assertEquals(redacted.includes("sk-proj-abc123456789xyz"), false);
  assertEquals(redacted.includes("AIzaSyD-1234567890"), false);
  assertEquals(redacted.includes("[REDACTED]"), true);
});

Deno.test("jsonError returns structured JSON with CORS headers", async () => {
  const res = jsonError("NO_API_KEY", "Configure an API key", 422);

  assertEquals(res.status, 422);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(await res.json(), {
    code: "NO_API_KEY",
    message: "Configure an API key",
  });
});
