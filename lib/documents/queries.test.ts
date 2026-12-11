import { beforeEach, describe, expect, it, vi } from "vitest";
import { callFor, mockServerClient } from "@/lib/test/postgrest-mock";
import {
  getDocument,
  getRecentDocuments,
  getWorkspaceDocuments,
} from "./queries";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const USER = { id: "user-1" };

const ROW_OBJECT_EMBED = {
  id: "doc-1",
  title: "PRD Sistem Absensi",
  type: "spec",
  updated_at: "2026-11-27T10:00:00Z",
  workspace_id: "ws-1",
  content_md: "# PRD\nDraft isi dokumen.",
  source: "native",
  file_type: null,
  storage_path: null,
  version: 3,
  locked_by: null,
  locked_at: null,
  workspaces: { name: "Studio Proyek" },
};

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
      source: "native",
      fileType: null,
      storagePath: null,
      version: 3,
      lockedBy: null,
      lockedAt: null,
    });
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "select",
      "is",
      "eq",
      "limit",
      "maybeSingle",
    ]);
    expect(callFor(builder, "select").args).toEqual([
      "id, title, type, updated_at, workspace_id, workspaces!inner(name), content_md, source, file_type, storage_path, version, locked_by, locked_at",
    ]);
    expect(callFor(builder, "eq").args).toEqual(["id", "doc-1"]);
    expect(callFor(builder, "limit").args).toEqual([1]);
  });

  it("maps an imported row's provenance fields to camelCase", async () => {
    mockServerClient(USER, {
      data: {
        ...ROW_OBJECT_EMBED,
        content_md: "# Ringkasan\nTeks hasil ekstraksi.",
        source: "imported",
        file_type: "xlsx",
        storage_path: "imports/ws/doc/sample.xlsx",
      },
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
      contentMd: "# Ringkasan\nTeks hasil ekstraksi.",
      source: "imported",
      fileType: "xlsx",
      storagePath: "imports/ws/doc/sample.xlsx",
      version: 3,
      lockedBy: null,
      lockedAt: null,
    });
  });

  it("returns null when the document is absent", async () => {
    mockServerClient(USER, { data: null, error: null });

    expect(await getDocument("missing")).toBeNull();
  });
});
