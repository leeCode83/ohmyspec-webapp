/**
 * Typed RPC bridge to the local `bge-small-en-v1.5-q8` embedding Web Worker.
 * Runs single-threaded WASM offline in the browser with lazy warmup and a
 * non-blocking 1.5 s fallback timeout for chat query embeddings.
 */

/** Lifecycle status of the background embedding Web Worker. */
export type EmbedderStatus = "idle" | "loading" | "ready" | "error";

/** Minimal Worker interface for dependency-injected testing. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  terminate(): void;
}

/** Public RPC interface exposed by {@link createEmbedderBridge}. */
export interface EmbedderBridge {
  getStatus(): EmbedderStatus;
  subscribe(listener: (status: EmbedderStatus) => void): () => void;
  warmup(): Promise<void>;
  embedPassages(texts: string[]): Promise<number[][]>;
  embedQueryWithTimeout(query: string, timeoutMs?: number): Promise<number[] | undefined>;
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

const DEFAULT_QUERY_TIMEOUT_MS = 1500;

/**
 * Creates a typed RPC bridge around a lazy-initialized embedding Web Worker.
 *
 * @param workerFactory Optional factory (defaults to spawning `embedding.worker.ts`).
 * @returns {@link EmbedderBridge} instance.
 */
export function createEmbedderBridge(
  workerFactory?: () => WorkerLike,
): EmbedderBridge {
  let worker: WorkerLike | null = null;
  let status: EmbedderStatus = "idle";
  let initPromise: Promise<void> | null = null;
  let nextId = 1;
  const listeners = new Set<(next: EmbedderStatus) => void>();
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }
  >();

  const setStatus = (next: EmbedderStatus) => {
    status = next;
    listeners.forEach((listener) => listener(next));
  };

  const ensureWorker = (): WorkerLike => {
    if (worker) return worker;
    worker = workerFactory
      ? workerFactory()
      : new Worker(new URL("./embedding.worker.ts", import.meta.url), {
          type: "module",
        });

    worker.addEventListener("message", (event: Event) => {
      const msg = (event as MessageEvent<WorkerResponse>).data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error || "Embedding worker error"));
      }
    });

    worker.addEventListener("error", (event: Event) => {
      const err = new Error((event as ErrorEvent).message || "Embedding worker crashed");
      for (const [id, entry] of pending) {
        pending.delete(id);
        entry.reject(err);
      }
      initPromise = null;
      setStatus("error");
    });

    return worker;
  };

  const callRpc = <T>(type: string, payload?: Record<string, unknown>): Promise<T> => {
    const target = ensureWorker();
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject,
      });
      target.postMessage({ id, type, ...payload });
    });
  };

  const warmup = async (): Promise<void> => {
    if (status === "ready" && initPromise) return initPromise;
    if (initPromise) return initPromise;

    setStatus("loading");
    initPromise = callRpc<null>("init")
      .then(() => {
        setStatus("ready");
      })
      .catch((error) => {
        initPromise = null;
        setStatus("error");
        throw error;
      });
    return initPromise;
  };

  const embedPassages = async (texts: string[]): Promise<number[][]> => {
    if (texts.length === 0) return [];
    await warmup();
    return callRpc<number[][]>("embedPassages", { texts });
  };

  const embedQueryWithTimeout = async (
    query: string,
    timeoutMs = DEFAULT_QUERY_TIMEOUT_MS,
  ): Promise<number[] | undefined> => {
    if (!query.trim()) return undefined;
    try {
      const work = (async () => {
        await warmup();
        return callRpc<number[]>("embedQuery", { query });
      })();

      return await new Promise<number[] | undefined>((resolve) => {
        const timer = setTimeout(() => resolve(undefined), timeoutMs);
        work
          .then((vector) => {
            clearTimeout(timer);
            resolve(vector);
          })
          .catch(() => {
            clearTimeout(timer);
            resolve(undefined);
          });
      });
    } catch {
      return undefined;
    }
  };

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    warmup,
    embedPassages,
    embedQueryWithTimeout,
  };
}

let sharedBridge: EmbedderBridge | null = null;

/**
 * Returns the browser-wide singleton {@link EmbedderBridge} so `/d/[id]`
 * shares one cached `bge-small-en-v1.5-q8` worker instance across navigations.
 */
export function getSharedEmbedderBridge(): EmbedderBridge {
  if (!sharedBridge) {
    sharedBridge = createEmbedderBridge();
  }
  return sharedBridge;
}
