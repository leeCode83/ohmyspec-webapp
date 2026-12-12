import { describe, expect, it, vi } from "vitest";
import { createEmbedderBridge, type WorkerLike } from "./embedder-bridge";

function createFakeWorker(opts?: {
  failInitOnce?: boolean;
  queryDelayMs?: number;
}): { worker: WorkerLike; sentTypes: string[] } {
  let onMessage: ((ev: MessageEvent) => void) | null = null;
  let onError: ((ev: ErrorEvent) => void) | null = null;
  let initFailed = false;
  const sentTypes: string[] = [];

  const worker: WorkerLike = {
    postMessage(msg: unknown) {
      const payload = msg as { id: number; type: string; texts?: string[]; query?: string };
      sentTypes.push(payload.type);

      if (payload.type === "init") {
        if (opts?.failInitOnce && !initFailed) {
          initFailed = true;
          queueMicrotask(() => {
            onMessage?.({
              data: { id: payload.id, ok: false, error: "WASM load failed" },
            } as MessageEvent);
          });
          return;
        }
        queueMicrotask(() => {
          onMessage?.({ data: { id: payload.id, ok: true, result: null } } as MessageEvent);
        });
        return;
      }

      if (payload.type === "embedPassages") {
        const vectors = (payload.texts ?? []).map(() => Array(384).fill(0.1));
        queueMicrotask(() => {
          onMessage?.({ data: { id: payload.id, ok: true, result: vectors } } as MessageEvent);
        });
        return;
      }

      if (payload.type === "embedQuery") {
        const respond = () => {
          onMessage?.({
            data: { id: payload.id, ok: true, result: Array(384).fill(0.2) },
          } as MessageEvent);
        };
        if (opts?.queryDelayMs) {
          setTimeout(respond, opts.queryDelayMs);
        } else {
          queueMicrotask(respond);
        }
      }
    },
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      const fn = listener as (ev: Event) => void;
      if (type === "message") onMessage = fn as (ev: MessageEvent) => void;
      if (type === "error") onError = fn as (ev: ErrorEvent) => void;
    },
    removeEventListener() {},
    terminate() {},
  };

  void onError;
  return { worker, sentTypes };
}

describe("createEmbedderBridge", () => {
  it("deduplicates concurrent warmup calls into a single init RPC", async () => {
    const { worker, sentTypes } = createFakeWorker();
    const bridge = createEmbedderBridge(() => worker);

    await Promise.all([bridge.warmup(), bridge.warmup()]);
    expect(bridge.getStatus()).toBe("ready");
    expect(sentTypes.filter((t) => t === "init")).toHaveLength(1);
  });

  it("resets init state on error so a subsequent call retries cleanly", async () => {
    const { worker } = createFakeWorker({ failInitOnce: true });
    const bridge = createEmbedderBridge(() => worker);

    await expect(bridge.warmup()).rejects.toThrow("WASM load failed");
    expect(bridge.getStatus()).toBe("error");

    await bridge.warmup();
    expect(bridge.getStatus()).toBe("ready");
  });

  it("returns query embedding when fast and falls back to undefined on timeout", async () => {
    const fast = createEmbedderBridge(() => createFakeWorker().worker);
    const vec = await fast.embedQueryWithTimeout("auth spec", 500);
    expect(vec).toHaveLength(384);

    vi.useFakeTimers();
    const slow = createEmbedderBridge(() => createFakeWorker({ queryDelayMs: 5000 }).worker);
    const pending = slow.embedQueryWithTimeout("auth spec", 50);
    await vi.advanceTimersByTimeAsync(60);
    await expect(pending).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
