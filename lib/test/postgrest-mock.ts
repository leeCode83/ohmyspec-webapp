import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";

export type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

export interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Chainable supabase-js-style postgrest builder mock: every filter method
 * records its call and returns itself; awaiting the builder resolves with
 * `result`, and maybeSingle() resolves a fresh object like the real client.
 * Shared by the client→server query tests (documents, workspaces, profile)
 * so every suite asserts against one identical wire shape.
 */
export interface QueryBuilder extends PromiseLike<QueryResult> {
  calls: RecordedCall[];
  from(...args: unknown[]): QueryBuilder;
  select(...args: unknown[]): QueryBuilder;
  is(...args: unknown[]): QueryBuilder;
  eq(...args: unknown[]): QueryBuilder;
  order(...args: unknown[]): QueryBuilder;
  limit(...args: unknown[]): QueryBuilder;
  maybeSingle(): Promise<QueryResult>;
}

export function createQueryBuilder(result: QueryResult): QueryBuilder {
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
export function mockServerClient(user: { id: string } | null, result: QueryResult) {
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

export function callFor(builder: QueryBuilder, method: string): RecordedCall {
  const call = builder.calls.find((c) => c.method === method);
  expect(call, `expected a ${method} call`).toBeDefined();
  return call as RecordedCall;
}
