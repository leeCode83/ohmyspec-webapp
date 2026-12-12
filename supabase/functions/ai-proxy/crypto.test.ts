import { assertEquals, assertNotEquals, assertRejects } from "@std/assert";
import { decryptApiKey, encryptApiKey, maskApiKey } from "./crypto.ts";

const TEST_KEY_A = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const TEST_KEY_B = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
const CONTEXT = { userId: "11111111-1111-1111-1111-111111111111", provider: "deepseek" };

Deno.test("encryptApiKey and decryptApiKey round-trip plaintext with version prefix", async () => {
  const plaintext = "sk-deepseek-secret-value-1234";
  const encrypted = await encryptApiKey(plaintext, CONTEXT, TEST_KEY_A);

  assertEquals(encrypted.startsWith("v1:"), true);
  const decrypted = await decryptApiKey(encrypted, CONTEXT, TEST_KEY_A);
  assertEquals(decrypted, plaintext);
});

Deno.test("encryptApiKey uses a fresh random IV on every call", async () => {
  const plaintext = "sk-same-key-twice";
  const first = await encryptApiKey(plaintext, CONTEXT, TEST_KEY_A);
  const second = await encryptApiKey(plaintext, CONTEXT, TEST_KEY_A);

  assertNotEquals(first, second);
});

Deno.test("decryptApiKey rejects wrong encryption key", async () => {
  const encrypted = await encryptApiKey("sk-secret", CONTEXT, TEST_KEY_A);

  await assertRejects(() => decryptApiKey(encrypted, CONTEXT, TEST_KEY_B));
});

Deno.test("decryptApiKey rejects mismatched userId or provider AAD", async () => {
  const encrypted = await encryptApiKey("sk-secret", CONTEXT, TEST_KEY_A);

  await assertRejects(() =>
    decryptApiKey(encrypted, { ...CONTEXT, userId: "22222222-2222-2222-2222-222222222222" }, TEST_KEY_A)
  );
  await assertRejects(() =>
    decryptApiKey(encrypted, { ...CONTEXT, provider: "openai" }, TEST_KEY_A)
  );
});

Deno.test("decryptApiKey rejects tampered ciphertext or invalid key length", async () => {
  const encrypted = await encryptApiKey("sk-secret", CONTEXT, TEST_KEY_A);
  const tampered = encrypted.slice(0, -4) + "AAAA";

  await assertRejects(() => decryptApiKey(tampered, CONTEXT, TEST_KEY_A));
  await assertRejects(() => encryptApiKey("sk-secret", CONTEXT, btoa("short-key")));
});

Deno.test("maskApiKey returns last 4 chars with bullet prefix", () => {
  assertEquals(maskApiKey("sk-1234567890abcd"), "••••abcd");
  assertEquals(maskApiKey("abcd"), "••••abcd");
  assertEquals(maskApiKey("ab"), "••••");
});
