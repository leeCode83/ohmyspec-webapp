import { assertEquals, assertThrows } from "@std/assert";
import { validateCustomBaseUrl } from "./ssrf.ts";

Deno.test("validateCustomBaseUrl allows public HTTPS endpoints and trims trailing slash", () => {
  assertEquals(
    validateCustomBaseUrl("  https://api.example.com/v1/  "),
    "https://api.example.com/v1",
  );
});

Deno.test("validateCustomBaseUrl rejects non-HTTPS, embedded credentials, and malformed URLs", () => {
  assertThrows(() => validateCustomBaseUrl("not-a-url"));
  assertThrows(() => validateCustomBaseUrl("http://api.example.com/v1"));
  assertThrows(() => validateCustomBaseUrl("ftp://api.example.com/v1"));
  assertThrows(() => validateCustomBaseUrl("https://user:pass@api.example.com/v1"));
});

Deno.test("validateCustomBaseUrl blocks loopback, private, and cloud metadata addresses in production", () => {
  const blocked = [
    "https://127.0.0.1/v1",
    "https://localhost:11434/v1",
    "https://[::1]/v1",
    "https://10.0.0.5/v1",
    "https://172.16.0.1/v1",
    "https://172.31.255.254/v1",
    "https://192.168.1.10/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://[fe80::1]/v1",
    "https://[fc00::1]/v1",
    "https://0.0.0.0/v1",
    "https://ollama.local/v1",
    "https://llm.internal/v1",
    "https://host.docker.internal:11434/v1",
  ];

  for (const url of blocked) {
    assertThrows(() => validateCustomBaseUrl(url), Error, undefined, `Expected block for ${url}`);
  }
});

Deno.test("validateCustomBaseUrl permits local dev hosts only when allowLocalEndpoints is true", () => {
  assertEquals(
    validateCustomBaseUrl("http://localhost:11434/v1/", { allowLocalEndpoints: true }),
    "http://localhost:11434/v1",
  );
  assertEquals(
    validateCustomBaseUrl("http://127.0.0.1:1234/v1", { allowLocalEndpoints: true }),
    "http://127.0.0.1:1234/v1",
  );
  assertEquals(
    validateCustomBaseUrl("http://host.docker.internal:11434/v1", { allowLocalEndpoints: true }),
    "http://host.docker.internal:11434/v1",
  );

  // Cloud metadata and RFC 1918 remain blocked even in local dev mode
  assertThrows(() =>
    validateCustomBaseUrl("https://169.254.169.254/v1", { allowLocalEndpoints: true })
  );
  assertThrows(() =>
    validateCustomBaseUrl("https://10.0.0.1/v1", { allowLocalEndpoints: true })
  );
});
