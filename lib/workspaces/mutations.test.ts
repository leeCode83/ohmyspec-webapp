import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createWorkspace,
  deleteWorkspace,
  joinWorkspace,
  leaveWorkspace,
  removeMember,
  renameWorkspace,
} from "./mutations";

type QueryResult = { data: unknown; error: { message: string } | null };

interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Minimal client stub for the workspace mutations: `rpc` resolves
 * `config.rpc` and records its call; the postgrest builder (from/update/
 * delete/eq) records each link and awaits `config.from`.
 */
function createMockClient(config: {
  rpc?: QueryResult;
  from?: QueryResult;
}) {
  const calls: RecordedCall[] = [];
  const builder = {
    update: (...args: unknown[]) => {
      calls.push({ method: "update", args });
      return builder;
    },
    delete: () => {
      calls.push({ method: "delete", args: [] });
      return builder;
    },
    eq: (...args: unknown[]) => {
      calls.push({ method: "eq", args });
      return builder;
    },
    then: <TResult1 = QueryResult, TResult2 = never>(
      onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) =>
      Promise.resolve(config.from ?? { data: null, error: null }).then(
        onFulfilled,
        onrejected,
      ),
  };
  const client = {
    rpc: vi.fn((fn: string, args: Record<string, unknown>) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return Promise.resolve(config.rpc ?? { data: null, error: null });
    }),
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
  };
  return { calls, client };
}

function callFor(calls: RecordedCall[], method: string): RecordedCall {
  const call = calls.find((c) => c.method === method);
  expect(call, `expected a ${method} call`).toBeDefined();
  return call as RecordedCall;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createWorkspace", () => {
  it("calls the create_workspace RPC with the raw name and passes the uuid through", async () => {
    const { calls, client } = createMockClient({
      rpc: { data: "ws-new", error: null },
    });

    const result = await createWorkspace(client as unknown as SupabaseClient, {
      name: "Rapat Arsitektur",
    });

    expect(result).toEqual({ ok: true, id: "ws-new" });
    expect(callFor(calls, "rpc").args).toEqual([
      "create_workspace",
      { p_name: "Rapat Arsitektur" },
    ]);
  });

  it("carries the raw RPC error on failure", async () => {
    const { client } = createMockClient({
      rpc: { data: null, error: { message: "Workspace name cannot be empty" } },
    });

    const result = await createWorkspace(client as unknown as SupabaseClient, {
      name: "   ",
    });

    expect(result).toEqual({
      ok: false,
      error: { message: "Workspace name cannot be empty" },
    });
  });
});

describe("joinWorkspace", () => {
  it("calls the join_workspace RPC with the code exactly as given", async () => {
    const { calls, client } = createMockClient({
      rpc: { data: "ws-joined", error: null },
    });

    const result = await joinWorkspace(client as unknown as SupabaseClient, {
      inviteCode: " ABC123 ",
    });

    expect(result).toEqual({ ok: true, id: "ws-joined" });
    expect(callFor(calls, "rpc").args).toEqual([
      "join_workspace",
      { p_invite_code: " ABC123 " },
    ]);
  });
});

describe("renameWorkspace", () => {
  it("updates the trimmed name for the workspace id and resolves the id", async () => {
    const { calls, client } = createMockClient({
      from: { data: null, error: null },
    });

    const result = await renameWorkspace(client as unknown as SupabaseClient, {
      id: "ws-1",
      name: "  Nama Baru  ",
    });

    expect(result).toEqual({ ok: true, id: "ws-1" });
    expect(calls.map((c) => c.method)).toEqual(["from", "update", "eq"]);
    expect(callFor(calls, "from").args).toEqual(["workspaces"]);
    expect(callFor(calls, "update").args).toEqual([{ name: "Nama Baru" }]);
    expect(callFor(calls, "eq").args).toEqual(["id", "ws-1"]);
  });

  it("carries the raw update error on failure", async () => {
    const { client } = createMockClient({
      from: { data: null, error: { message: "Not authorized" } },
    });

    const result = await renameWorkspace(client as unknown as SupabaseClient, {
      id: "ws-1",
      name: "Nama Baru",
    });

    expect(result).toEqual({ ok: false, error: { message: "Not authorized" } });
  });
});

describe("deleteWorkspace", () => {
  it("calls the delete_workspace RPC with the ws argument", async () => {
    const { calls, client } = createMockClient({});

    const result = await deleteWorkspace(
      client as unknown as SupabaseClient,
      "ws-1",
    );

    expect(result).toEqual({ ok: true, id: "ws-1" });
    expect(callFor(calls, "rpc").args).toEqual([
      "delete_workspace",
      { ws: "ws-1" },
    ]);
  });
});

describe("removeMember", () => {
  it("calls the remove_member RPC with ws and user_id", async () => {
    const { calls, client } = createMockClient({});

    const result = await removeMember(client as unknown as SupabaseClient, {
      workspaceId: "ws-1",
      userId: "u-2",
    });

    expect(result).toEqual({ ok: true, id: "ws-1" });
    expect(callFor(calls, "rpc").args).toEqual([
      "remove_member",
      { ws: "ws-1", user_id: "u-2" },
    ]);
  });
});

describe("leaveWorkspace", () => {
  it("deletes the caller's own membership row and resolves the id", async () => {
    const { calls, client } = createMockClient({
      from: { data: null, error: null },
    });

    const result = await leaveWorkspace(
      client as unknown as SupabaseClient,
      "ws-1",
      "u-2",
    );

    expect(result).toEqual({ ok: true, id: "ws-1" });
    expect(calls.map((c) => c.method)).toEqual([
      "from",
      "delete",
      "eq",
      "eq",
    ]);
    expect(callFor(calls, "from").args).toEqual(["workspace_members"]);
    expect(callFor(calls, "eq").args).toEqual(["workspace_id", "ws-1"]);
    expect(calls.filter((c) => c.method === "eq")[1].args).toEqual([
      "user_id",
      "u-2",
    ]);
  });

  it("carries the raw delete error on failure", async () => {
    const { client } = createMockClient({
      from: { data: null, error: { message: "The owner cannot leave or remove themselves" } },
    });

    const result = await leaveWorkspace(
      client as unknown as SupabaseClient,
      "ws-1",
      "u-owner",
    );

    expect(result).toEqual({
      ok: false,
      error: { message: "The owner cannot leave or remove themselves" },
    });
  });
});
