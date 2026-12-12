import { describe, expect, it } from "vitest";
import { toAiUserMessage } from "./errors";

describe("toAiUserMessage", () => {
  it("maps known ai-proxy error codes to Indonesian user messages", () => {
    expect(toAiUserMessage("NO_API_KEY")).toContain("API key belum diatur");
    expect(toAiUserMessage("INVALID_API_KEY")).toContain("API key ditolak");
    expect(toAiUserMessage("MODEL_NOT_FOUND")).toContain("Model");
    expect(toAiUserMessage("RATE_LIMITED")).toContain("Batas");
    expect(toAiUserMessage("SSRF_BLOCKED")).toContain("URL");
    expect(toAiUserMessage("DOCUMENT_READ_ONLY")).toContain("baca saja");
    expect(toAiUserMessage("UPSTREAM_TIMEOUT")).toContain("waktu");
  });

  it("falls back to provided message or generic Indonesian error", () => {
    expect(toAiUserMessage("UNKNOWN_CODE", "Custom msg")).toBe("Custom msg");
    expect(toAiUserMessage(undefined)).toContain("Terjadi kesalahan");
  });
});
