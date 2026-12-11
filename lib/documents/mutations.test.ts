import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDocument,
  deleteDocument,
  PURGE_DENIED_MESSAGE,
  purgeDocument,
  PURGE_STORAGE_FAILURE_MESSAGE,
  renameDocument,
  restoreDocument,
} from "./mutations";

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Chainable supabase-js-style postgrest builder mock: every call records
 * itself and returns the builder; awaiting the builder resolves with
 * `config.result` (update path) and single() resolves `config.singleResult`
 * (insert path), mirroring the real client.
 */
interface MutationBuilder extends PromiseLike<QueryResult> {
  calls: RecordedCall[];
  from(...args: unknown[]): MutationBuilder;
  insert(...args: unknown[]): MutationBuilder;
  update(...args: unknown[]): MutationBuilder;
  select(...args: unknown[]): MutationBuilder;
  eq(...args: unknown[]): MutationBuilder;
  single(): Promise<QueryResult>;
}

function createMutationBuilder(config: {
  result: QueryResult;
  singleResult: QueryResult;
}): MutationBuilder {
  const calls: RecordedCall[] = [];
  const builder: MutationBuilder = {
    calls,
    from: (...args) => {
      calls.push({ method: "from", args });
      return builder;
    },
    insert: (...args) => {
      calls.push({ method: "insert", args });
      return builder;
    },
    update: (...args) => {
      calls.push({ method: "update", args });
      return builder;
    },
    select: (...args) => {
      calls.push({ method: "select", args });
      return builder;
    },
    eq: (...args) => {
      calls.push({ method: "eq", args });
      return builder;
    },
    single: () => {
      calls.push({ method: "single", args: [] });
      return Promise.resolve(config.singleResult);
    },
    then: <TResult1 = QueryResult, TResult2 = never>(
      onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(config.result).then(onFulfilled, onrejected),
  };
  return builder;
}

/** Wraps the builder in a bare Supabase client shape for dependency injection. */
function createMockClient(config: {
  result: QueryResult;
  singleResult: QueryResult;
}) {
  const builder = createMutationBuilder(config);
  const client = { from: vi.fn((...args: unknown[]) => builder.from(...args)) };
  return { builder, client };
}

function callFor(builder: MutationBuilder, method: string): RecordedCall {
  const call = builder.calls.find((c) => c.method === method);
  expect(call, `expected a ${method} call`).toBeDefined();
  return call as RecordedCall;
}

const TITLE_MESSAGE = "Document title must be 1-60 characters";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createDocument", () => {
  it("inserts the exact native payload with a trimmed title and returns the id", async () => {
    const { builder, client } = createMockClient({
      result: { data: null, error: null },
      singleResult: { data: { id: "doc-new" }, error: null },
    });

    const result = await createDocument(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      title: "  PRD Sistem Absensi  ",
      type: "spec",
    });

    expect(result).toEqual({ ok: true, id: "doc-new" });
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "insert",
      "select",
      "single",
    ]);
    expect(callFor(builder, "from").args).toEqual(["documents"]);
    expect(callFor(builder, "insert").args).toEqual([
      {
        workspace_id: "ws-1",
        title: "PRD Sistem Absensi",
        type: "spec",
        source: "native",
        content_md: "",
      },
    ]);
    expect(callFor(builder, "select").args).toEqual(["id"]);
  });

  it("seeds content_md from the picked template", async () => {
    const { builder, client } = createMockClient({
      result: { data: null, error: null },
      singleResult: { data: { id: "doc-tpl" }, error: null },
    });

    const result = await createDocument(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      title: "Dari Template",
      type: "diagram",
      contentMd: "# Diagrams\n```mermaid\nflowchart LR\n  A --> B\n```",
    });

    expect(result).toEqual({ ok: true, id: "doc-tpl" });
    expect(callFor(builder, "insert").args).toEqual([
      expect.objectContaining({ content_md: expect.stringContaining("mermaid") }),
    ]);
  });

  it.each(["", "   "])("rejects the title %r without touching the DB", async (title) => {
    const { client } = createMockClient({
      result: { data: null, error: null },
      singleResult: { data: null, error: null },
    });

    const result = await createDocument(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      title,
      type: "spec",
    });

    expect(result).toEqual({ ok: false, message: TITLE_MESSAGE });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("rejects a 61-character title without touching the DB", async () => {
    const { client } = createMockClient({
      result: { data: null, error: null },
      singleResult: { data: null, error: null },
    });

    const result = await createDocument(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      title: "x".repeat(61),
      type: "spec",
    });

    expect(result).toEqual({ ok: false, message: TITLE_MESSAGE });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("maps the documents_title_valid CHECK violation to the friendly message", async () => {
    const { client } = createMockClient({
      result: { data: null, error: null },
      singleResult: {
        data: null,
        error: {
          code: "23514",
          message:
            'new row for relation "documents" violates check constraint "documents_title_valid"',
        },
      },
    });

    const result = await createDocument(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      title: "PRD Sistem Absensi",
      type: "spec",
    });

    expect(result).toEqual({ ok: false, message: TITLE_MESSAGE });
  });
});

describe("renameDocument", () => {
  it("updates the title for the given id and resolves the id", async () => {
    const { builder, client } = createMockClient({
      result: { data: [], error: null },
      singleResult: { data: null, error: null },
    });

    const result = await renameDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      title: "  Judul Baru  ",
    });

    expect(result).toEqual({ ok: true, id: "doc-1" });
    expect(builder.calls.map((c) => c.method)).toEqual(["from", "update", "eq"]);
    expect(callFor(builder, "update").args).toEqual([{ title: "Judul Baru" }]);
    expect(callFor(builder, "eq").args).toEqual(["id", "doc-1"]);
  });

  it("rejects a whitespace-only title without touching the DB", async () => {
    const { client } = createMockClient({
      result: { data: null, error: null },
      singleResult: { data: null, error: null },
    });

    const result = await renameDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      title: "   ",
    });

    expect(result).toEqual({ ok: false, message: TITLE_MESSAGE });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("maps whitelisted backend messages through verbatim", async () => {
    const { client } = createMockClient({
      result: { data: null, error: { message: "Not authorized" } },
      singleResult: { data: null, error: null },
    });

    const result = await renameDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      title: "Judul Baru",
    });

    expect(result).toEqual({ ok: false, message: "Not authorized" });
  });
});

describe("deleteDocument", () => {
  it("stamps deleted_at for the given id and resolves the id", async () => {
    const { builder, client } = createMockClient({
      result: { data: [], error: null },
      singleResult: { data: null, error: null },
    });

    const result = await deleteDocument(
      client as unknown as SupabaseClient,
      "doc-1",
    );

    expect(result).toEqual({ ok: true, id: "doc-1" });
    expect(builder.calls.map((c) => c.method)).toEqual(["from", "update", "eq"]);
    expect(callFor(builder, "update").args).toEqual([
      { deleted_at: expect.any(String) },
    ]);
    expect(callFor(builder, "eq").args).toEqual(["id", "doc-1"]);
  });

  it("stays idempotent when the document is already deleted (0 rows)", async () => {
    const { client } = createMockClient({
      result: { data: [], error: null },
      singleResult: { data: null, error: null },
    });

    const result = await deleteDocument(
      client as unknown as SupabaseClient,
      "doc-1",
    );

    expect(result).toEqual({ ok: true, id: "doc-1" });
  });

  it("maps unknown errors behind the generic message", async () => {
    const { client } = createMockClient({
      result: { data: null, error: { message: 'relation "documents" does not exist' } },
      singleResult: { data: null, error: null },
    });

    const result = await deleteDocument(
      client as unknown as SupabaseClient,
      "doc-1",
    );

    expect(result).toEqual({ ok: false, message: "Something went wrong" });
  });
});

describe("restoreDocument", () => {
  it("clears deleted_at for the given id and resolves the id", async () => {
    const { builder, client } = createMockClient({
      result: { data: [], error: null },
      singleResult: { data: null, error: null },
    });

    const result = await restoreDocument(
      client as unknown as SupabaseClient,
      "doc-1",
    );

    expect(result).toEqual({ ok: true, id: "doc-1" });
    expect(builder.calls.map((c) => c.method)).toEqual(["from", "update", "eq"]);
    expect(callFor(builder, "update").args).toEqual([{ deleted_at: null }]);
    expect(callFor(builder, "eq").args).toEqual(["id", "doc-1"]);
  });

  it("maps unknown errors behind the generic message", async () => {
    const { client } = createMockClient({
      result: { data: null, error: { message: 'relation "documents" does not exist' } },
      singleResult: { data: null, error: null },
    });

    const result = await restoreDocument(
      client as unknown as SupabaseClient,
      "doc-1",
    );

    expect(result).toEqual({ ok: false, message: "Something went wrong" });
  });
});

describe("purgeDocument", () => {
  /** Delete-capable builder + storage mock, shared shape with the factory above. */
  function createPurgeClient(config: {
    deleteResult: QueryResult;
    storageResult?: { error: { message: string } | null };
  }) {
    const calls: RecordedCall[] = [];
    const remove = vi.fn().mockResolvedValue(config.storageResult ?? { error: null });
    const storageFrom = vi.fn(() => ({ remove }));
    const builder = {
      calls,
      from: (...args: unknown[]) => {
        calls.push({ method: "from", args });
        return builder as never;
      },
      delete: (...args: unknown[]) => {
        calls.push({ method: "delete", args });
        return builder as never;
      },
      eq: (...args: unknown[]) => {
        calls.push({ method: "eq", args });
        return builder as never;
      },
      select: (...args: unknown[]) => {
        calls.push({ method: "select", args });
        return builder as never;
      },
      then: <TResult1 = QueryResult, TResult2 = never>(
        onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) => Promise.resolve(config.deleteResult).then(onFulfilled, onrejected),
    };
    const client = {
      from: vi.fn((...args: unknown[]) => builder.from(...args)),
      storage: { from: storageFrom },
    };
    return { calls, client, remove, storageFrom };
  }

  it("deletes the row before removing the stored original", async () => {
    const { calls, client, remove, storageFrom } = createPurgeClient({
      deleteResult: { data: [{ id: "doc-1" }], error: null },
    });

    const result = await purgeDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      storagePath: "imports/ws/doc/sample.docx",
    });

    expect(result).toEqual({ ok: true, id: "doc-1" });
    expect(calls.map((c) => c.method)).toEqual(["from", "delete", "eq", "select"]);
    expect(calls[0].args).toEqual(["documents"]);
    expect(calls[2].args).toEqual(["id", "doc-1"]);
    expect(storageFrom).toHaveBeenCalledWith("imports");
    expect(remove).toHaveBeenCalledWith(["imports/ws/doc/sample.docx"]);
    // Row DELETE is the single gate: it must happen before the Storage step.
    const deleteIndex = calls.findIndex((c) => c.method === "delete");
    expect(remove.mock.invocationCallOrder[0]).toBeGreaterThan(
      calls.slice(0, deleteIndex + 1).length,
    );
  });

  it("purges a native document without touching Storage", async () => {
    const { client, remove } = createPurgeClient({
      deleteResult: { data: [{ id: "doc-1" }], error: null },
    });

    const result = await purgeDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      storagePath: null,
    });

    expect(result).toEqual({ ok: true, id: "doc-1" });
    expect(remove).not.toHaveBeenCalled();
  });

  it("reports the owner-only denial without touching Storage on zero rows", async () => {
    const { client, remove } = createPurgeClient({
      deleteResult: { data: [], error: null },
    });

    const result = await purgeDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      storagePath: "imports/ws/doc/sample.docx",
    });

    expect(result).toEqual({ ok: false, message: PURGE_DENIED_MESSAGE });
    expect(remove).not.toHaveBeenCalled();
  });

  it("surfaces a Storage failure after the row is already purged", async () => {
    const { client, remove } = createPurgeClient({
      deleteResult: { data: [{ id: "doc-1" }], error: null },
      storageResult: { error: { message: "bucket unavailable" } },
    });

    const result = await purgeDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      storagePath: "imports/ws/doc/sample.docx",
    });

    expect(result).toEqual({ ok: false, message: PURGE_STORAGE_FAILURE_MESSAGE });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("maps a delete error behind the generic message", async () => {
    const { client, remove } = createPurgeClient({
      deleteResult: { data: null, error: { message: "fetch failed" } },
    });

    const result = await purgeDocument(client as unknown as SupabaseClient, {
      id: "doc-1",
      storagePath: "imports/ws/doc/sample.docx",
    });

    expect(result).toEqual({ ok: false, message: "Something went wrong" });
    expect(remove).not.toHaveBeenCalled();
  });
});
