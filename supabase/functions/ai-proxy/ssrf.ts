const LOCAL_DEV_HOSTS = new Set(["localhost", "127.0.0.1", "host.docker.internal"]);
const BLOCKED_HOST_SUFFIXES = [".local", ".internal", ".localhost", ".arpa"];

/** Options controlling custom endpoint SSRF validation. */
export interface SsrfValidationOptions {
  /** Permits `http://localhost`, `127.0.0.1`, and `host.docker.internal` for local dev. */
  allowLocalEndpoints?: boolean;
}

/** Error thrown when a custom AI endpoint URL violates SSRF security rules. */
export class SsrfValidationError extends Error {
  readonly code = "SSRF_BLOCKED";

  /**
   * Creates a new `SsrfValidationError`.
   *
   * @param message Human-readable reason the URL was rejected.
   */
  constructor(message: string) {
    super(message);
    this.name = "SsrfValidationError";
  }
}

/**
 * Parses an IPv4 dotted-quad string into a 32-bit unsigned integer, or returns
 * `null` if the hostname is not a literal IPv4 address.
 *
 * @param host Normalized hostname string.
 * @returns Unsigned 32-bit integer or `null`.
 */
function parseIpv4(host: string): number | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = (result << 8) | octet;
  }
  return result >>> 0;
}

/**
 * Returns true if an IPv4 address falls inside loopback, private RFC 1918,
 * link-local / cloud metadata, CGNAT, or reserved ranges.
 *
 * @param ip32 Unsigned 32-bit IPv4 integer.
 * @returns Whether the IPv4 address is blocked.
 */
function isBlockedIpv4(ip32: number): boolean {
  const first = (ip32 >>> 24) & 0xff;
  const second = (ip32 >>> 16) & 0xff;

  if (first === 0) return true; // 0.0.0.0/8
  if (first === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (first === 127) return true; // 127.0.0.0/8 (loopback)
  if (first === 169 && second === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (first === 192 && second === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (first >= 224) return true; // Multicast & reserved
  return false;
}

/**
 * Returns true if an IPv6 literal targets loopback, unspecified, link-local,
 * unique-local, or IPv4-mapped private addresses.
 *
 * @param host Normalized hostname without square brackets.
 * @returns Whether the IPv6 address is blocked.
 */
function isBlockedIpv6(host: string): boolean {
  if (!host.includes(":")) return false;
  const lower = host.toLowerCase();

  if (lower === "::1" || lower === "::" || lower === "0:0:0:0:0:0:0:1") {
    return true;
  }
  // Link-local fe80::/10 (fe80..febf) and unique-local fc00::/7 (fc..fd)
  if (/^fe[89ab][0-9a-f]:/i.test(lower) || /^f[cd][0-9a-f]{2}:/i.test(lower)) {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    const ip32 = parseIpv4(mapped);
    return ip32 === null ? true : isBlockedIpv4(ip32);
  }
  return false;
}

/**
 * Validates and normalizes a user-supplied Custom OpenAI-compatible base URL
 * against SSRF rules.
 *
 * - Requires `https:` in production; rejects embedded credentials (`user:pass@`).
 * - Blocks loopback, RFC 1918 private networks, link-local / cloud metadata,
 *   and `.local`/`.internal` hostnames.
 * - When `allowLocalEndpoints` is `true`, permits `http://localhost`,
 *   `http://127.0.0.1`, and `http://host.docker.internal` for local LLM dev.
 *
 * @param rawUrl User-provided endpoint URL.
 * @param options Optional local-development override flags.
 * @returns Normalized URL string without trailing slashes.
 * @throws {SsrfValidationError} If the URL is malformed or violates SSRF policy.
 */
export function validateCustomBaseUrl(
  rawUrl: string,
  options: SsrfValidationOptions = {},
): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfValidationError("Custom base URL is not a valid URL");
  }

  if (parsed.username || parsed.password) {
    throw new SsrfValidationError("Custom base URL must not contain embedded credentials");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isLocalDevHost = options.allowLocalEndpoints === true && LOCAL_DEV_HOSTS.has(hostname);

  if (isLocalDevHost) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new SsrfValidationError("Custom base URL must use HTTP or HTTPS");
    }
    return parsed.toString().replace(/\/+$/, "");
  }

  if (parsed.protocol !== "https:") {
    throw new SsrfValidationError("Custom base URL must use HTTPS");
  }

  if (
    LOCAL_DEV_HOSTS.has(hostname) ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new SsrfValidationError("Custom base URL cannot target local or internal hosts");
  }

  const ipv4 = parseIpv4(hostname);
  if (ipv4 !== null && isBlockedIpv4(ipv4)) {
    throw new SsrfValidationError("Custom base URL cannot target private or metadata IP ranges");
  }

  if (isBlockedIpv6(hostname)) {
    throw new SsrfValidationError("Custom base URL cannot target private or loopback IPv6 ranges");
  }

  return parsed.toString().replace(/\/+$/, "");
}
