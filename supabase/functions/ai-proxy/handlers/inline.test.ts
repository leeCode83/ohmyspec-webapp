import { assertEquals, assertStringIncludes } from "@std/assert";
import { encryptApiKey } from "../crypto.ts";
import { handleAiProxyRequest } from "../router.ts";
import {
  createInMemoryConfigStore,
  createInMemoryWorkspaceDb,
  createMockDeps,
  TEST_ENCRYPTION_KEY,
  TEST_USER_ID,
  TEST_WORKSPACE_ID,
} from "../test_helpers.ts";
import type { WorkspaceDocumentRow } from "../types.ts";

const EDITABLE_MD_DOC: WorkspaceDocumentRow = {
  id: "d1111111-1111-1111-1111-111111111111",
  workspace_id: TEST_WORKSPACE_ID,
  title: "Imported Spec.md",
  type: "spec",
  source: "imported",
  file_type: "md",
  version: 1,
  content_md: "# Spec\nSome prose to refine.",
  deleted_at: null,
};

const READONLY_DOCX_DOC: WorkspaceDocumentRow = {
  id: "d2222222-2222-2222-2222-222222222222",
  workspace_id: TEST_WORKSPACE_ID,
  title: "Legacy.docx",
  type: "spec",
  source: "imported",
  file_type: "docx",
  version: 1,
  content_md: "Read-only extracted text",
  deleted_at: null,
};

async function seedUserKey() {
  const store = createInMemoryConfigStore();
  const encryptedApiKey = await encryptApiKey(
    "sk-test-deepseek-1234",
    { userId: TEST_USER_ID, provider: "deepseek" },
    TEST_ENCRYPTION_KEY,
  );
  await store.upsertConfig({
    userId: TEST_USER_ID,
    provider: "deepseek",
    label: null,
    baseUrl: null,
    defaultModel: "deepseek-flash",
    encryptedApiKey,
    keyHint: "••••1234",
    isActive: true,
  });
  return store;
}

function mockStreamFetch(
  tokens: string[],
  onRequest?: (body: Record<string, unknown>) => void,
): typeof fetch {
  return (_input, init) => {
    if (init?.body && typeof init.body === "string" && onRequest) {
      onRequest(JSON.parse(init.body));
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const token of tokens) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                id: "chatcmpl-inline",
                object: "chat.completion.chunk",
                choices: [{ index: 0, delta: { content: token }, finish_reason: null }],
              })}\n\n`,
            ),
          );
        }
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              id: "chatcmpl-inline",
              object: "chat.completion.chunk",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })}\n\n`,
          ),
        );
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    return Promise.resolve(
      new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } }),
    );
  };
}

function inlineRequest(body: unknown): Request {
  return new Request("http://localhost/ai-proxy/inline", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-jwt",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

Deno.test("POST /inline rejects missing key (422) and read-only documents (403 DOCUMENT_READ_ONLY)", async () => {
  const noKeyDeps = createMockDeps({
    db: createInMemoryWorkspaceDb({ documents: [EDITABLE_MD_DOC] }),
  });
  const noKeyRes = await handleAiProxyRequest(
    inlineRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: EDITABLE_MD_DOC.id,
      action: "summarize",
      selectedText: "Hello world",
    }),
    noKeyDeps,
  );
  assertEquals(noKeyRes.status, 422);
  assertEquals((await noKeyRes.json()).code, "NO_API_KEY");

  const store = await seedUserKey();
  const roDeps = createMockDeps({
    configStore: store,
    db: createInMemoryWorkspaceDb({ documents: [READONLY_DOCX_DOC] }),
  });
  const roRes = await handleAiProxyRequest(
    inlineRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: READONLY_DOCX_DOC.id,
      action: "improve",
      selectedText: "Read-only extracted text",
    }),
    roDeps,
  );
  assertEquals(roRes.status, 403);
  assertEquals((await roRes.json()).code, "DOCUMENT_READ_ONLY");
});

Deno.test("POST /inline rejects invalid action, empty selection, and > 32 KB selection", async () => {
  const store = await seedUserKey();
  const deps = createMockDeps({
    configStore: store,
    db: createInMemoryWorkspaceDb({ documents: [EDITABLE_MD_DOC] }),
  });

  const badActionRes = await handleAiProxyRequest(
    inlineRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: EDITABLE_MD_DOC.id,
      action: "rewrite_everything",
      selectedText: "Text",
    }),
    deps,
  );
  assertEquals(badActionRes.status, 400);

  const emptyRes = await handleAiProxyRequest(
    inlineRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: EDITABLE_MD_DOC.id,
      action: "summarize",
      selectedText: "   ",
    }),
    deps,
  );
  assertEquals(emptyRes.status, 400);

  const oversizedRes = await handleAiProxyRequest(
    inlineRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: EDITABLE_MD_DOC.id,
      action: "summarize",
      selectedText: "x".repeat(32 * 1024 + 1),
    }),
    deps,
  );
  assertEquals(oversizedRes.status, 400);
});

Deno.test("POST /inline streams replacement markdown for all 5 actions on editable docs", async () => {
  const store = await seedUserKey();
  const actions = [
    "summarize",
    "expand",
    "improve",
    "to_table",
    "to_acceptance_criteria",
  ] as const;

  for (const action of actions) {
    let capturedBody: Record<string, unknown> = {};
    const deps = createMockDeps({
      configStore: store,
      db: createInMemoryWorkspaceDb({ documents: [EDITABLE_MD_DOC] }),
      fetch: mockStreamFetch([`Result for ${action}`], (body) => {
        capturedBody = body;
      }),
    });

    const res = await handleAiProxyRequest(
      inlineRequest({
        workspaceId: TEST_WORKSPACE_ID,
        documentId: EDITABLE_MD_DOC.id,
        action,
        selectedText: "Users sign in with email and password.",
        surroundingContext: "## Auth Flow",
      }),
      deps,
    );

    assertEquals(res.status, 200);
    assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
    const text = await res.text();
    assertStringIncludes(text, `Result for ${action}`);
    assertEquals(capturedBody.tools, undefined);
  }
});
