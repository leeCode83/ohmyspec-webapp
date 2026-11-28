import { describe, expect, it } from "vitest";
import { decodeText, stripBom } from "./decode";

describe("decodeText", () => {
  it("decodes valid UTF-8 including multibyte characters", () => {
    const bytes = new TextEncoder().encode("Spec — naïve café");
    expect(decodeText(bytes)).toBe("Spec — naïve café");
  });

  it("falls back to Windows-1252 when bytes are not valid UTF-8", () => {
    // A lone 0xE9 is invalid UTF-8; Windows-1252 reads it as é (import
    // spec §Extraction contracts — Excel CSV exports are commonly CP1252).
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe("Café");
  });
});

describe("stripBom", () => {
  it("removes a leading UTF-8 BOM", () => {
    expect(stripBom("\uFEFF# Judul\n")).toBe("# Judul\n");
  });

  it("keeps text without a BOM unchanged", () => {
    expect(stripBom("plain text")).toBe("plain text");
  });
});
