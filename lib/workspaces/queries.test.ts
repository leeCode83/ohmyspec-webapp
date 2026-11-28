import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  callFor,
  mockServerClient,
  type QueryResult,
} from "@/lib/test/postgrest-mock";
import { getWorkspaceDocumentCounts } from "./queries";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getWorkspaceDocumentCounts", () => {
  it("groups live document rows into a per-workspace count", async () => {
    const { builder } = mockServerClient({ id: "user-1" }, {
      data: [
        { workspace_id: "ws-1" },
        { workspace_id: "ws-2" },
        { workspace_id: "ws-1" },
      ],
      error: null,
    } satisfies QueryResult);

    const counts = await getWorkspaceDocumentCounts();

    expect(counts).toEqual({ "ws-1": 2, "ws-2": 1 });
    // RLS scopes the rows to the caller's workspaces; soft-deleted rows must
    // be filtered so counts describe live documents only.
    expect(builder.calls.map((c) => c.method)).toEqual(["from", "select", "is"]);
    expect(callFor(builder, "from").args).toEqual(["documents"]);
    expect(callFor(builder, "select").args).toEqual(["workspace_id"]);
    expect(callFor(builder, "is").args).toEqual(["deleted_at", null]);
  });

  it("returns an empty record when there are no documents", async () => {
    mockServerClient({ id: "user-1" }, { data: [], error: null });

    expect(await getWorkspaceDocumentCounts()).toEqual({});
  });

  it("throws the supabase error instead of swallowing it", async () => {
    mockServerClient({ id: "user-1" }, {
      data: null,
      error: { message: 'relation "documents" does not exist' },
    });

    await expect(getWorkspaceDocumentCounts()).rejects.toEqual({
      message: 'relation "documents" does not exist',
    });
  });
});
