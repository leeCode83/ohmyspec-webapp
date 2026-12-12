import { createSupabaseDeps } from "./auth.ts";
import { handleAiProxyRequest } from "./router.ts";

Deno.serve((req: Request) => handleAiProxyRequest(req, createSupabaseDeps()));
