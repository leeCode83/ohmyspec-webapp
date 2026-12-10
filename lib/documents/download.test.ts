import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadImportedOriginal,
  markdownBlob,
  markdownFileName,
  originalFileName,
} from "./download";

type DownloadResult = {
  data: Blob | null;
  error: { message: string; code?: string } | null;
};

/**
 * Bare Supabase client shape for dependency injection: a recording storage
 * double for bucket "imports" only (download.ts never touches PostgREST),
 * same style as import.test.ts's createImportClient.
 */
function createDownloadClient(result: DownloadResult) {
  const download = vi.fn().mockResolvedValue(result);
  const from = vi.fn(() => ({ download }));
  const client = {
    storage: { from },
  };
  return { client: client as unknown as SupabaseClient, download, from };
}

const PATH = "imports/ws-1/doc-1/sample.xlsx";
const BLOB = new Blob(["xlsx bytes"], {
  type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("originalFileName", () => {
  it("returns the last non-empty path segment", () => {
    expect(originalFileName("imports/ws-1/doc-1/sample.xlsx")).toBe(
      "sample.xlsx",
    );
  });

  it("ignores trailing slashes", () => {
    expect(originalFileName("imports/ws-1/doc-1/laporan.pdf/")).toBe(
      "laporan.pdf",
    );
  });
});

describe("downloadImportedOriginal", () => {
  it("downloads the original from the imports bucket and returns its blob", async () => {
    const { client, download, from } = createDownloadClient({
      data: BLOB,
      error: null,
    });

    const result = await downloadImportedOriginal(client, PATH);

    expect(from).toHaveBeenCalledWith("imports");
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0][0]).toBe(PATH);
    expect(result).toEqual({ ok: true, blob: BLOB });
  });

  it("maps a storage error through toUserMessage instead of throwing", async () => {
    const { client } = createDownloadClient({
      data: null,
      error: { code: "403", message: "row-level security" },
    });

    const result = await downloadImportedOriginal(client, PATH);

    expect(result).toEqual({ ok: false, message: "Something went wrong" });
  });
});

describe("markdownFileName", () => {
  it("derives a dashed lowercase .md name from the title", () => {
    expect(markdownFileName("PRD Sistem Absensi")).toBe("prd-sistem-absensi.md");
  });

  it("collapses runs of separators into one dash and trims the edges", () => {
    expect(markdownFileName("  Spesifikasi / v2: FINAL!  ")).toBe(
      "spesifikasi-v2-final.md",
    );
  });

  it("keeps letters, numbers, dashes and underscores", () => {
    expect(markdownFileName("URS_Modul-A2")).toBe("urs_modul-a2.md");
  });

  it("falls back to dokumen.md for a degenerate title", () => {
    expect(markdownFileName("///")).toBe("dokumen.md");
    expect(markdownFileName("")).toBe("dokumen.md");
  });
});

describe("markdownBlob", () => {
  it("wraps markdown content as a text/markdown blob", () => {
    const blob = markdownBlob("# PRD\nIsi.");
    expect(blob.type).toBe("text/markdown;charset=utf-8");
  });
});
