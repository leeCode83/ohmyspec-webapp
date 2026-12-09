import { describe, expect, it } from "vitest";
import { fixtureBytes } from "../test/import-fixtures";
import { extractCsv, extractMd, extractXlsx } from "./extract";

describe("extractMd", () => {
  it("returns the decoded markdown text", () => {
    expect(extractMd(fixtureBytes("sample.md"))).toContain("# Spec Utama");
  });

  it("strips a leading UTF-8 BOM", () => {
    const result = extractMd(fixtureBytes("sample-bom.md"));
    expect(result).not.toContain("\uFEFF");
    expect(result).toContain("# Judul dengan BOM");
  });
});

describe("extractCsv", () => {
  it("converts a comma CSV into one GFM table with the quoted multiline cell collapsed", () => {
    const result = extractCsv(fixtureBytes("sample.csv"));
    expect(result).toContain("| Nama | Catatan | Nilai |");
    expect(result).toContain("| Alpha | Catatan panjang lanjut baris baru | 10 |");
  });

  it("sniffs a semicolon delimiter", () => {
    expect(extractCsv(fixtureBytes("sample-semicolon.csv"))).toContain("| Gamma | 30 |");
  });

  it("decodes Windows-1252 bytes via the decodeText fallback", () => {
    expect(extractCsv(fixtureBytes("sample-cp1252.csv"))).toContain("| Café | 5 |");
  });

  it("escapes pipes inside cells", () => {
    expect(extractCsv(new TextEncoder().encode("Nama,Nilai\nA|B,5\n"))).toContain("A\\|B");
  });
});

describe("extractXlsx", () => {
  it("renders every non-empty sheet as a `## name` section with a GFM table", () => {
    const result = extractXlsx(fixtureBytes("sample.xlsx"));
    expect(result).toContain("## Data");
    expect(result).not.toContain("## Kosong");
    expect(result).toContain("| Nama | Nilai | Tanggal |");
    expect(result).toContain("| --- | --- | --- |");
    expect(result).toContain("| Alpha | 10 | 2026-01-15 |");
    expect(result).toContain("| Beta | 20 |  |");
  });
});
