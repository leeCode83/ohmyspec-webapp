/**
 * Dedicated Web Worker running `bge-small-en-v1.5` (`q8` quantized ONNX)
 * strictly offline from vendored `/models/` and `/onnxruntime/` assets.
 */

import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = "/models/";
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = "/onnxruntime/";
  env.backends.onnx.wasm.numThreads = 1;
}

const MODEL_ID = "bge-small-en-v1.5";
const BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

async function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
      local_files_only: true,
      device: "wasm",
    }).catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: "cls", normalize: true });
  return output.tolist() as number[][];
}

interface RpcRequest {
  id: number;
  type: "init" | "embedPassages" | "embedQuery";
  texts?: string[];
  query?: string;
}

self.addEventListener("message", async (event: MessageEvent<RpcRequest>) => {
  const { id, type, texts, query } = event.data;
  try {
    if (type === "init") {
      await getExtractor();
      self.postMessage({ id, ok: true, result: null });
      return;
    }

    if (type === "embedPassages") {
      const vectors = await embedTexts(texts ?? []);
      self.postMessage({ id, ok: true, result: vectors });
      return;
    }

    if (type === "embedQuery") {
      const [vector] = await embedTexts([`${BGE_QUERY_PREFIX}${query ?? ""}`]);
      self.postMessage({ id, ok: true, result: vector });
      return;
    }

    self.postMessage({ id, ok: false, error: `Unknown RPC type: ${String(type)}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id, ok: false, error: message });
  }
});
