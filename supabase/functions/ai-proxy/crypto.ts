import { decodeBase64, encodeBase64 } from "@std/encoding/base64";

const PAYLOAD_VERSION_PREFIX = "v1:";
const IV_BYTE_LENGTH = 12;
const KEY_BYTE_LENGTH = 32;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Context bound as Additional Authenticated Data (AAD) for key isolation. */
export interface ByokCryptoContext {
  userId: string;
  provider: string;
}

/**
 * Decodes and imports a 32-byte base64-encoded AES-256-GCM key.
 *
 * @param base64Key Base64-encoded 256-bit key material from `BYOK_ENCRYPTION_KEY`.
 * @param usage Permitted Web Crypto key usage.
 * @returns Imported `CryptoKey` ready for AES-GCM operations.
 * @throws {Error} If the key is missing or not exactly 32 bytes.
 */
async function importAesKey(
  base64Key: string,
  usage: "encrypt" | "decrypt",
): Promise<CryptoKey> {
  if (!base64Key) {
    throw new Error("BYOK_ENCRYPTION_KEY is not configured");
  }
  const rawBytes = decodeBase64(base64Key.trim());
  if (rawBytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error(
      `BYOK_ENCRYPTION_KEY must decode to ${KEY_BYTE_LENGTH} bytes (got ${rawBytes.byteLength})`,
    );
  }
  return await crypto.subtle.importKey(
    "raw",
    rawBytes,
    { name: "AES-GCM" },
    false,
    [usage],
  );
}

/**
 * Builds deterministic Additional Authenticated Data bound to the owning user
 * and provider slot so ciphertext cannot be transplanted across rows.
 *
 * @param context User ID and provider identifier.
 * @returns UTF-8 encoded AAD bytes.
 */
function buildAad(context: ByokCryptoContext): Uint8Array {
  return textEncoder.encode(`${context.userId}:${context.provider}`);
}

/**
 * Encrypts a plaintext API key using AES-256-GCM with a fresh random 12-byte IV
 * and AAD bound to `(userId, provider)`.
 *
 * @param plaintext Raw API key secret.
 * @param context Owning user ID and provider slot.
 * @param base64Key 32-byte base64-encoded server encryption key.
 * @returns Version-prefixed ciphertext payload (`v1:<base64(iv || ciphertext+tag)>`).
 */
export async function encryptApiKey(
  plaintext: string,
  context: ByokCryptoContext,
  base64Key: string,
): Promise<string> {
  const key = await importAesKey(base64Key, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const aad = buildAad(context);
  const encoded = textEncoder.encode(plaintext);

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad as BufferSource },
    key,
    encoded,
  );

  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(IV_BYTE_LENGTH + cipherBytes.byteLength);
  combined.set(iv, 0);
  combined.set(cipherBytes, IV_BYTE_LENGTH);

  return `${PAYLOAD_VERSION_PREFIX}${encodeBase64(combined)}`;
}

/**
 * Decrypts a version-prefixed AES-256-GCM API key payload, verifying both the
 * GCM authentication tag and the `(userId, provider)` AAD binding.
 *
 * @param payload Versioned ciphertext string stored in `user_ai_configs`.
 * @param context Owning user ID and provider slot.
 * @param base64Key 32-byte base64-encoded server encryption key.
 * @returns Decrypted plaintext API key.
 * @throws {Error} On unsupported version, malformed payload, or authentication failure.
 */
export async function decryptApiKey(
  payload: string,
  context: ByokCryptoContext,
  base64Key: string,
): Promise<string> {
  if (!payload.startsWith(PAYLOAD_VERSION_PREFIX)) {
    throw new Error("Unsupported encrypted key version");
  }

  const combined = decodeBase64(payload.slice(PAYLOAD_VERSION_PREFIX.length));
  if (combined.byteLength <= IV_BYTE_LENGTH) {
    throw new Error("Malformed encrypted key payload");
  }

  const iv = combined.subarray(0, IV_BYTE_LENGTH);
  const ciphertext = combined.subarray(IV_BYTE_LENGTH);
  const key = await importAesKey(base64Key, "decrypt");
  const aad = buildAad(context);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: aad as BufferSource },
    key,
    ciphertext,
  );

  return textDecoder.decode(plainBuffer);
}

/**
 * Formats an API key into a non-reversible masked hint showing at most the
 * final four characters (e.g. `••••a1b2`).
 *
 * @param apiKey Raw API key string.
 * @returns Masked display hint safe to return to the browser.
 */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length < 4) {
    return "••••";
  }
  return `••••${trimmed.slice(-4)}`;
}
