import { describe, expect, it } from "vitest";
import { extractDocx, extractPdf } from "./extract-doc";
import { fixtureBytes } from "../test/import-fixtures";

describe("extractDocx", () => {
  it("converts headings, paragraphs and tables to markdown", async () => {
    const markdown = await extractDocx(fixtureBytes("sample.docx"));

    expect(markdown).toContain("# Spec Utama");
    expect(markdown).toContain("Paragraf pembuka spesifikasi.");
    // GFM table with a flattened header row — mammoth emits <p> inside <td>,
    // so without the cell-flattening rule rows would contain raw newlines
    // and break the table (import spec §Extraction contracts).
    expect(markdown).toContain("| Fitur | Status |");
    expect(markdown).toContain("| --- | --- |");
    expect(markdown).toContain("| Import | Selesai |");
  });

  it("drops images instead of embedding base64 data URLs", async () => {
    const markdown = await extractDocx(fixtureBytes("sample.docx"));

    // Spec decision: images dropped, base64 never reaches content_md.
    expect(markdown).not.toContain("data:image");
  });
});

describe("extractPdf", () => {
  it("extracts text from every page, joined with blank lines", async () => {
    const markdown = await extractPdf(fixtureBytes("sample.pdf"));

    expect(markdown).toContain("Ringkasan eksekusi");
    expect(markdown).toContain("Halaman kedua");
    expect(markdown).toContain("\n\n");
  });

  it("rejects scanned PDFs with no text layer", async () => {
    // Spec: no OCR in the import pipeline; scanned input is rejected with a
    // user-facing message instead of silently importing garbage.
    await expect(extractPdf(fixtureBytes("scanned.pdf"))).rejects.toThrow(
      /no text layer/i,
    );
  });
});
