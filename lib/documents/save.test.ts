import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CONFLICT_MESSAGE,
  NETWORK_MESSAGE,
  saveDocumentMd,
} from "./save";

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

interface RecordedCall {
  method: string;
  args: unknown[];
}

/**
 * Chainable supabase-js-style builder mock: every call records itself;
 * awaiting the builder resolves the next result from the queue (the last
 * one repeats), so retry tests need no timers — the sleep seam is a spy.
 */
interface SaveBuilder extends PromiseLike<QueryResult> {
  from(...args: unknown[]): SaveBuilder;
  update(...args: unknown[]): SaveBuilder;
  eq(...args: unknown[]): SaveBuilder;
  select(...args: unknown[]): SaveBuilder;
}

function createSaveClient(results: QueryResult[]) {
  const calls: RecordedCall[] = [];
  let attempt = 0;
  const build = (fromArgs: unknown[]): SaveBuilder => {
    const builder: SaveBuilder = {
      from: (...args) => {
        calls.push({ method: "from", args });
        return builder;
      },
      update: (...args) => {
        calls.push({ method: "update", args });
        return builder;
      },
      eq: (...args) => {
        calls.push({ method: "eq", args });
        return builder;
      },
      select: (...args) => {
        calls.push({ method: "select", args });
        return builder;
      },
      then: <TResult1 = QueryResult, TResult2 = never>(
        onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) => {
        const result = results[Math.min(attempt, results.length - 1)];
        attempt++;
        return Promise.resolve(result).then(onFulfilled, onrejected);
      },
    };
    calls.push({ method: "from", args: fromArgs });
    return builder;
  };
  const client = { from: (...args: unknown[]) => build(args) };
  return { calls, client, attempts: () => attempt };
}

function sleepSpy() {
  const delays: number[] = [];
  return {
    delays,
    sleep: (ms: number) => {
      delays.push(ms);
      return Promise.resolve();
    },
  };
}

const NETWORK_ERROR = { message: "fetch failed" };

beforeEach(() => {});

describe("saveDocumentMd", () => {
  it("saves content_md guarded by version and returns the bumped version", async () => {
    const { calls, client, attempts } = createSaveClient([
      { data: [{ version: 5 }], error: null },
    ]);
    const { delays, sleep } = sleepSpy();

    const result = await saveDocumentMd(
      client as unknown as SupabaseClient,
      "doc-1",
      4,
      "# hello",
      { sleep },
    );

    expect(result).toEqual({ ok: true, version: 5 });
    expect(calls.map((c) => c.method)).toEqual([
      "from",
      "update",
      "eq",
      "eq",
      "select",
    ]);
    expect(calls[1].args).toEqual([{ content_md: "# hello" }]);
    expect(calls[2].args).toEqual(["id", "doc-1"]);
    expect(calls[3].args).toEqual(["version", 4]);
    expect(attempts()).toBe(1);
    expect(delays).toEqual([]);
  });

  it("reports a conflict without retrying when zero rows matched", async () => {
    const { client, attempts } = createSaveClient([{ data: [], error: null }]);
    const { delays, sleep } = sleepSpy();

    const result = await saveDocumentMd(
      client as unknown as SupabaseClient,
      "doc-1",
      4,
      "# hello",
      { sleep },
    );

    expect(result).toEqual({ ok: false, kind: "conflict", message: CONFLICT_MESSAGE });
    expect(attempts()).toBe(1);
    expect(delays).toEqual([]);
  });

  it("retries a network failure with backoff and then succeeds", async () => {
    const { client, attempts } = createSaveClient([
      { data: null, error: NETWORK_ERROR },
      { data: [{ version: 7 }], error: null },
    ]);
    const { delays, sleep } = sleepSpy();

    const result = await saveDocumentMd(
      client as unknown as SupabaseClient,
      "doc-1",
      4,
      "# hello",
      { sleep },
    );

    expect(result).toEqual({ ok: true, version: 7 });
    expect(attempts()).toBe(2);
    expect(delays).toEqual([500]);
  });

  it("gives up after the retries and reports a network failure", async () => {
    const { client, attempts } = createSaveClient([
      { data: null, error: NETWORK_ERROR },
    ]);
    const { delays, sleep } = sleepSpy();

    const result = await saveDocumentMd(
      client as unknown as SupabaseClient,
      "doc-1",
      4,
      "# hello",
      { retries: 2, sleep },
    );

    expect(result).toEqual({ ok: false, kind: "network", message: NETWORK_MESSAGE });
    expect(attempts()).toBe(3);
    expect(delays).toEqual([500, 1000]);
  });
});
