import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Agent skill kit (third-party, must not be linted or edited):
    ".agents/**",
    // Vendored local AI model & ONNX Runtime Web WASM assets:
    "public/models/**",
    "public/onnxruntime/**",
  ]),
]);

export default eslintConfig;
