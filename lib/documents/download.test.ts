import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { downloadImportedOriginal, originalFileName } from "./download";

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
