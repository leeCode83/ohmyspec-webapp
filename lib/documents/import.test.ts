import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureFile } from "@/lib/test/import-fixtures";
import { importDocument, titleFromFileName } from "./import";

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Chainable insert-path builder: importDocument only uses
 * insert().select().single(), mirroring createDocument's insert shape.
 */
interface InsertBuilder extends PromiseLike<QueryResult> {
  calls: RecordedCall[];
  from(...args: unknown[]): InsertBuilder;
  insert(...args: unknown[]): InsertBuilder;
  select(...args: unknown[]): InsertBuilder;
  single(): Promise<QueryResult>;
}

function createInsertBuilder(singleResult: QueryResult): InsertBuilder {
  const calls: RecordedCall[] = [];
  const builder: InsertBuilder = {
    calls,
    from: (...args) => {
      calls.push({ method: "from", args });
      return builder;
    },
    insert: (...args) => {
      calls.push({ method: "insert", args });
      return builder;
    },
    select: (...args) => {
      calls.push({ method: "select", args });
      return builder;
    },
    single: () => {
      calls.push({ method: "single", args: [] });
      return Promise.resolve(singleResult);
    },
    then: <TResult1 = QueryResult, TResult2 = never>(
      onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(singleResult).then(onFulfilled, onrejected),
  };
  return builder;
}

const INSERT_OK: QueryResult = { data: { id: "new-id" }, error: null };

/**
 * Bare Supabase client shape for dependency injection: PostgREST builder
 * under from() plus a recording storage double for bucket "imports".
 */
function createImportClient(singleResult: QueryResult = INSERT_OK) {
  const builder = createInsertBuilder(singleResult);
  const upload = vi.fn().mockResolvedValue({ data: { path: "recorded" }, error: null });
  const remove = vi.fn().mockResolvedValue({ data: {}, error: null });
  const client = {
    from: vi.fn((...args: unknown[]) => builder.from(...args)),
    storage: { from: vi.fn(() => ({ upload, remove })) },
  };
  return { client: client as unknown as SupabaseClient, builder, upload, remove };
}

const CTX = {
  workspaceId: "ws-1",
  documentId: "doc-1",
  type: "spec",
  title: "Imported doc",
} as const;

/** Calls the seam with the context every test shares. */
function run(client: SupabaseClient, file: File) {
  return importDocument(client, file, { ...CTX });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("importDocument — validation ladder", () => {
  it("rejects a zero-byte file before any call", async () => {
    const { client, builder, upload } = createImportClient();
    const result = await run(client, new File([new Uint8Array(0)], "empty.md"));

    expect(result).toEqual({ ok: false, message: "The file is empty." });
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects a file over 10 MB before any call", async () => {
    const { client, builder, upload } = createImportClient();
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.md");
    const result = await run(client, file);

    expect(result).toEqual({ ok: false, message: "The file exceeds the 10 MB limit." });
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects unsupported extensions naming the accepted formats", async () => {
    const { client, builder, upload } = createImportClient();
    for (const name of ["old.xls", "sheet.ods", "note.pages"]) {
      const result = await run(client, new File([new Uint8Array([1])], name));
      expect(result.ok).toBe(false);
      expect((result as { message: string }).message).toContain(".md, .docx, .pdf, .xlsx, .csv");
    }
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects a title outside the 1-60 guard without any call", async () => {
    const { client, builder, upload } = createImportClient();
    const result = await importDocument(
      client,
      fixtureFile("sample.md"),
      { ...CTX, title: "x".repeat(61) },
    );

    expect(result.ok).toBe(false);
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects content whose bytes do not match the extension before extraction", async () => {
    const { client, builder, upload } = createImportClient();
    const fakeDocx = new File([new TextEncoder().encode("plain text")], "fake.docx");
    const result = await run(client, fakeDocx);

    expect(result.ok).toBe(false);
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });

  it("sanitizes path separators and .. segments out of the stored name", async () => {
    const { client, upload } = createImportClient();
    const evil = new File([new TextEncoder().encode("# ok")], "..\\..\\evil.md");
    const result = await run(client, evil);

    expect(result).toEqual({
      ok: true,
      id: "new-id",
      storagePath: "imports/ws-1/doc-1/evil.md",
    });
    expect(upload.mock.calls[0][0]).toBe("imports/ws-1/doc-1/evil.md");
  });

  it("rejects markdown over the 4 MB cap before uploading", async () => {
    const { client, builder, upload } = createImportClient();
    const huge = new File([new TextEncoder().encode("x".repeat(4 * 1024 * 1024 + 1))], "huge.md");
    const result = await run(client, huge);

    expect(result).toEqual({
      ok: false,
      message: "Imported document text is too large (max 4 MB)",
    });
    expect(builder.calls).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("importDocument — happy paths", () => {
  it("uploads the untouched original then inserts the imported row", async () => {
    const { client, builder, upload } = createImportClient();
    const file = fixtureFile("sample.md");
    const result = await run(client, file);

    expect(result).toEqual({
      ok: true,
      id: "new-id",
      storagePath: "imports/ws-1/doc-1/sample.md",
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toBe("imports/ws-1/doc-1/sample.md");
    expect(upload.mock.calls[0][1]).toBe(file);
    expect(builder.calls.map((c) => c.method)).toEqual(["from", "insert", "select", "single"]);
    expect(builder.calls[0].args[0]).toBe("documents");
    expect(builder.calls[1].args[0]).toEqual({
      workspace_id: "ws-1",
      title: "Imported doc",
      type: "spec",
      source: "imported",
      file_type: "md",
      storage_path: "imports/ws-1/doc-1/sample.md",
      content_md: expect.any(String),
    });
  });

  it("extracts real docx content into the inserted content_md", async () => {
    const { client, builder } = createImportClient();
    const result = await run(client, fixtureFile("sample.docx"));

    expect(result).toEqual({
      ok: true,
      id: "new-id",
      storagePath: "imports/ws-1/doc-1/sample.docx",
    });
    const payload = builder.calls[1].args[0] as { file_type: string; content_md: string };
    expect(payload.file_type).toBe("docx");
    expect(payload.content_md).toContain("# Spec Utama");
    expect(payload.content_md).not.toContain("data:image");
  });

  it("rejects a scanned pdf with the no-text-layer message", async () => {
    const { client, upload } = createImportClient();
    const result = await run(client, fixtureFile("scanned.pdf"));

    expect(result.ok).toBe(false);
    expect((result as { message: string }).message).toMatch(/no text layer/i);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("importDocument — compensation", () => {
  it("removes the uploaded object when the insert fails", async () => {
    const insertFail: QueryResult = {
      data: null,
      error: {
        code: "23514",
        message:
          'new row for relation "documents" violates check constraint "documents_imported_content_cap"',
      },
    };
    const { client, upload, remove } = createImportClient(insertFail);
    const result = await run(client, fixtureFile("sample.md"));

    expect(result).toEqual({
      ok: false,
      message: "Imported document text is too large (max 4 MB)",
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(["imports/ws-1/doc-1/sample.md"]);
  });

  it("still fails cleanly when the compensating remove throws", async () => {
    const insertFail: QueryResult = {
      data: null,
      error: { code: "403", message: "row-level security" },
    };
    const { client, remove } = createImportClient(insertFail);
    remove.mockRejectedValue(new Error("storage offline"));
    const result = await run(client, fixtureFile("sample.md"));

    expect(result.ok).toBe(false);
    expect((result as { message: string }).message).toBe("Something went wrong");
  });
});

describe("titleFromFileName", () => {
  it("strips the extension and trims surrounding whitespace", () => {
    expect(titleFromFileName("sample.docx")).toBe("sample");
    expect(titleFromFileName("  spasi.md  ")).toBe("spasi");
  });

  it("keeps interior dots in the base name", () => {
    expect(titleFromFileName("Semua Spesifikasi v2 (final).docx")).toBe(
      "Semua Spesifikasi v2 (final)",
    );
  });

  it("passes a name without an extension through, trimmed", () => {
    expect(titleFromFileName("README")).toBe("README");
  });

  it("falls back to the full name when the only dot is leading", () => {
    expect(titleFromFileName(".gitignore")).toBe(".gitignore");
    expect(titleFromFileName(".hidden.md")).toBe(".hidden");
  });

  it("caps the result at 60 characters", () => {
    expect(titleFromFileName(`${"a".repeat(70)}.md`)).toBe("a".repeat(60));
  });
});
