import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import {
  getDocument,
  getRecentDocuments,
  getWorkspaceDocuments,
} from "./queries";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Chainable supabase-js-style postgrest builder mock: every filter method
 * records its call and returns itself; awaiting the builder resolves with
 * `result`, and maybeSingle() resolves a fresh object like the real client.
 */
interface QueryBuilder extends PromiseLike<QueryResult> {
  calls: RecordedCall[];
  from(...args: unknown[]): QueryBuilder;
  select(...args: unknown[]): QueryBuilder;
  is(...args: unknown[]): QueryBuilder;
  eq(...args: unknown[]): QueryBuilder;
  order(...args: unknown[]): QueryBuilder;
  limit(...args: unknown[]): QueryBuilder;
  maybeSingle(): Promise<QueryResult>;
}

function createQueryBuilder(result: QueryResult): QueryBuilder {
  const calls: RecordedCall[] = [];
  const builder: QueryBuilder = {
    calls,
    from: (...args) => {
      calls.push({ method: "from", args });
      return builder;
    },
    select: (...args) => {
      calls.push({ method: "select", args });
      return builder;
    },
    is: (...args) => {
      calls.push({ method: "is", args });
      return builder;
    },
    eq: (...args) => {
      calls.push({ method: "eq", args });
      return builder;
    },
    order: (...args) => {
      calls.push({ method: "order", args });
      return builder;
    },
    limit: (...args) => {
      calls.push({ method: "limit", args });
      return builder;
    },
    maybeSingle: () => {
      calls.push({ method: "maybeSingle", args: [] });
      return Promise.resolve({ data: result.data, error: result.error });
    },
    then: <TResult1 = QueryResult, TResult2 = never>(
      onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) =>
      Promise.resolve({ data: result.data, error: result.error }).then(
        onFulfilled,
        onrejected,
      ),
  };
  return builder;
}

/** Stubs createClient to a session-bound client around one query builder. */
function mockServerClient(user: { id: string } | null, result: QueryResult) {
  const builder = createQueryBuilder(result);
  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
    },
    from: vi.fn((...args: unknown[]) => builder.from(...args)),
  };
  vi.mocked(createClient).mockResolvedValue(client as unknown as SupabaseClient);
  return { builder, client };
}

const USER = { id: "user-1" };

const ROW_OBJECT_EMBED = {
  id: "doc-1",
  title: "PRD Sistem Absensi",
  type: "spec",
  updated_at: "2026-11-27T10:00:00Z",
  workspace_id: "ws-1",
  content_md: "# PRD\nDraft isi dokumen.",
  workspaces: { name: "Studio Proyek" },
};

function callFor(builder: QueryBuilder, method: string): RecordedCall {
  const call = builder.calls.find((c) => c.method === method);
  expect(call, `expected a ${method} call`).toBeDefined();
  return call as RecordedCall;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getRecentDocuments", () => {
  it("maps rows into summaries ordered by updated_at desc with the limit applied", async () => {
    const { builder } = mockServerClient(USER, {
      data: [ROW_OBJECT_EMBED],
      error: null,
    });

    const result = await getRecentDocuments(3);

    expect(result).toEqual([
      {
        id: "doc-1",
        title: "PRD Sistem Absensi",
        type: "spec",
        updatedAt: "2026-11-27T10:00:00Z",
        workspaceId: "ws-1",
        workspaceName: "Studio Proyek",
      },
    ]);
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "select",
      "is",
      "order",
      "limit",
    ]);
    expect(callFor(builder, "from").args).toEqual(["documents"]);
    expect(callFor(builder, "select").args).toEqual([
      "id, title, type, updated_at, workspace_id, workspaces!inner(name)",
    ]);
    expect(callFor(builder, "is").args).toEqual(["deleted_at", null]);
    expect(callFor(builder, "order").args).toEqual([
      "updated_at",
      { ascending: false },
    ]);
    expect(callFor(builder, "limit").args).toEqual([3]);
  });

  it("applies the default limit of 8", async () => {
    const { builder } = mockServerClient(USER, { data: [], error: null });

    await getRecentDocuments();

    expect(callFor(builder, "limit").args).toEqual([8]);
  });

  it("normalizes the workspaces embed when PostgREST returns a single object", async () => {
    mockServerClient(USER, { data: [ROW_OBJECT_EMBED], error: null });

    const result = await getRecentDocuments();

    expect(result[0]?.workspaceName).toBe("Studio Proyek");
  });

  it("normalizes the workspaces embed when supabase-js models it as an array", async () => {
    mockServerClient(USER, {
      data: [
        {
          ...ROW_OBJECT_EMBED,
          id: "doc-2",
          workspaces: [{ name: "Studio Proyek" }],
        },
      ],
      error: null,
    });

    const result = await getRecentDocuments();

    expect(result[0]?.workspaceName).toBe("Studio Proyek");
  });

  it("returns an empty list when there are no documents", async () => {
    mockServerClient(USER, { data: [], error: null });

    expect(await getRecentDocuments()).toEqual([]);
  });

  it("returns an empty list when the caller has no session (defensive)", async () => {
    const { client } = mockServerClient(null, { data: null, error: null });

    expect(await getRecentDocuments()).toEqual([]);
    expect(client.from).not.toHaveBeenCalled();
  });

  it("throws the supabase error instead of swallowing it", async () => {
    mockServerClient(USER, {
      data: null,
      error: { message: 'relation "documents" does not exist' },
    });

    await expect(getRecentDocuments()).rejects.toEqual({
      message: 'relation "documents" does not exist',
    });
  });
});

describe("getWorkspaceDocuments", () => {
  it("scopes the listing to the given workspace and maps rows", async () => {
    const { builder } = mockServerClient(USER, {
      data: [ROW_OBJECT_EMBED],
      error: null,
    });

    const result = await getWorkspaceDocuments("ws-1");

    expect(result).toHaveLength(1);
    expect(result[0]?.workspaceName).toBe("Studio Proyek");
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "select",
      "is",
      "eq",
      "order",
    ]);
    expect(callFor(builder, "eq").args).toEqual(["workspace_id", "ws-1"]);
  });
});

describe("getDocument", () => {
  it("returns the mapped document via a limited maybeSingle lookup", async () => {
    const { builder } = mockServerClient(USER, {
      data: ROW_OBJECT_EMBED,
      error: null,
    });

    const result = await getDocument("doc-1");

    expect(result).toEqual({
      id: "doc-1",
      title: "PRD Sistem Absensi",
      type: "spec",
      updatedAt: "2026-11-27T10:00:00Z",
      workspaceId: "ws-1",
      workspaceName: "Studio Proyek",
      contentMd: "# PRD\nDraft isi dokumen.",
    });
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "select",
      "is",
      "eq",
      "limit",
      "maybeSingle",
    ]);
    expect(callFor(builder, "eq").args).toEqual(["id", "doc-1"]);
    expect(callFor(builder, "limit").args).toEqual([1]);
  });

  it("returns null when the document is absent", async () => {
    mockServerClient(USER, { data: null, error: null });

    expect(await getDocument("missing")).toBeNull();
  });
});
