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
import { buildWorkspaceTools, isDocumentEditable } from "../tools.ts";
import type { WorkspaceDocumentRow } from "../types.ts";

const NATIVE_DOC: WorkspaceDocumentRow = {
  id: "d1111111-1111-1111-1111-111111111111",
  workspace_id: TEST_WORKSPACE_ID,
  title: "Auth Spec",
  type: "spec",
  source: "native",
  file_type: null,
  version: 3,
  content_md: "# Auth\nUse Supabase JWT and RLS.",
  deleted_at: null,
};

const READONLY_PDF_DOC: WorkspaceDocumentRow = {
  id: "d2222222-2222-2222-2222-222222222222",
  workspace_id: TEST_WORKSPACE_ID,
  title: "Legacy Architecture.pdf",
  type: "spec",
  source: "imported",
  file_type: "pdf",
  version: 1,
  content_md: "Extracted PDF text",
  deleted_at: null,
};

const TRASHED_DOC: WorkspaceDocumentRow = {
  ...NATIVE_DOC,
  id: "d3333333-3333-3333-3333-333333333333",
  title: "Deleted Spec",
  deleted_at: "2026-12-01T00:00:00Z",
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

function mockOpenAiSseFetch(
  tokens: string[],
  onRequest?: (body: Record<string, unknown>, signal?: AbortSignal) => void,
): typeof fetch {
  return (_input, init) => {
    if (init?.body && typeof init.body === "string" && onRequest) {
      onRequest(JSON.parse(init.body), init.signal ?? undefined);
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const token of tokens) {
          const chunk = {
            id: "chatcmpl-1",
            object: "chat.completion.chunk",
            choices: [{ index: 0, delta: { content: token }, finish_reason: null }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
        }
        const doneChunk = {
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(doneChunk)}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    return Promise.resolve(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
  };
}

function chatRequest(body: unknown, signal?: AbortSignal): Request {
  return new Request("http://localhost/ai-proxy/chat", {
    method: "POST",
    signal,
    headers: {
      Authorization: "Bearer valid-jwt",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

Deno.test("POST /chat returns 422 NO_API_KEY when user has no saved key", async () => {
  const deps = createMockDeps({
    db: createInMemoryWorkspaceDb({ documents: [NATIVE_DOC] }),
  });

  const res = await handleAiProxyRequest(
    chatRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: NATIVE_DOC.id,
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Hi" }] }],
    }),
    deps,
  );

  assertEquals(res.status, 422);
  assertEquals((await res.json()).code, "NO_API_KEY");
});

Deno.test("POST /chat returns 404 when document is missing or trashed", async () => {
  const store = await seedUserKey();
  const deps = createMockDeps({
    configStore: store,
    db: createInMemoryWorkspaceDb({ documents: [TRASHED_DOC] }),
  });

  const res = await handleAiProxyRequest(
    chatRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: TRASHED_DOC.id,
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Hi" }] }],
    }),
    deps,
  );

  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "NOT_FOUND");
});

Deno.test("POST /chat injects RAG chunks into delimited prompt and streams response with CORS", async () => {
  const store = await seedUserKey();
  let capturedBody: Record<string, unknown> = {};

  const deps = createMockDeps({
    configStore: store,
    db: createInMemoryWorkspaceDb({
      documents: [NATIVE_DOC],
      chunks: [
        {
          chunk_id: "c1",
          document_id: "d9999999-9999-9999-9999-999999999999",
          document_title: "Payments Spec",
          document_type: "spec",
          heading_context: "Security > Keys",
          chunk_text: "Use AES-256-GCM for all stored keys.",
          similarity: 0.91,
        },
      ],
    }),
    fetch: mockOpenAiSseFetch(["Hello ", "world!"], (body) => {
      capturedBody = body;
    }),
  });

  const res = await handleAiProxyRequest(
    chatRequest({
      workspaceId: TEST_WORKSPACE_ID,
      documentId: NATIVE_DOC.id,
      queryEmbedding: new Array(384).fill(0.05),
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Check payments" }] }],
    }),
    deps,
  );

  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
  const text = await res.text();
  assertStringIncludes(text, "Hello ");
  assertStringIncludes(text, "world!");

  const serializedReq = JSON.stringify(capturedBody);
  assertStringIncludes(serializedReq, "Payments Spec");
  assertStringIncludes(serializedReq, "Use AES-256-GCM for all stored keys.");
});

Deno.test("buildWorkspaceTools gates propose_edit_document by editability and executes tools safely", async () => {
  assertEquals(isDocumentEditable(NATIVE_DOC), true);
  assertEquals(isDocumentEditable(READONLY_PDF_DOC), false);

  const hugeContent = "A".repeat(30_000);
  const db = createInMemoryWorkspaceDb({
    documents: [
      NATIVE_DOC,
      READONLY_PDF_DOC,
      TRASHED_DOC,
      {
        id: "d4444444-4444-4444-4444-444444444444",
        workspace_id: TEST_WORKSPACE_ID,
        title: "Huge Spec",
        type: "spec",
        source: "native",
        file_type: null,
        version: 1,
        content_md: hugeContent,
        deleted_at: null,
      },
    ],
  });

  const readOnlyTools = buildWorkspaceTools({
    db,
    workspaceId: TEST_WORKSPACE_ID,
    activeDoc: READONLY_PDF_DOC,
    isEditable: false,
  });
  assertEquals("propose_edit_document" in readOnlyTools, false);
  assertEquals("propose_create_document" in readOnlyTools, true);

  const editableTools = buildWorkspaceTools({
    db,
    workspaceId: TEST_WORKSPACE_ID,
    activeDoc: NATIVE_DOC,
    isEditable: true,
  });
  assertEquals("propose_edit_document" in editableTools, true);

  // read_document truncates > 24 KB cleanly and refuses trashed docs
  const hugeRes = await editableTools.read_document.execute!(
    { titleQuery: "Huge Spec" },
    { toolCallId: "tc-1", messages: [] },
  );
  assertEquals((hugeRes as { truncated: boolean }).truncated, true);
  assertEquals((hugeRes as { contentMd: string }).contentMd.length < 25_000, true);

  const trashedRes = await editableTools.read_document.execute!(
    { documentId: TRASHED_DOC.id },
    { toolCallId: "tc-2", messages: [] },
  );
  assertEquals((trashedRes as { found: boolean }).found, false);

  // Proposal tools emit pending_confirmation without mutating DB
  const editProposal = await editableTools.propose_edit_document!.execute!(
    { summary: "Add RLS note", proposedMarkdown: "# Auth\nRLS enforced." },
    { toolCallId: "tc-3", messages: [] },
  );
  assertEquals(editProposal, {
    status: "pending_confirmation",
    documentId: NATIVE_DOC.id,
    baseVersion: NATIVE_DOC.version,
    summary: "Add RLS note",
    proposedMarkdown: "# Auth\nRLS enforced.",
  });

  const createProposal = await editableTools.propose_create_document.execute!(
    {
      title: "API Plan",
      type: "plan",
      contentMd: "# Plan",
      summary: "Draft API plan",
    },
    { toolCallId: "tc-4", messages: [] },
  );
  assertEquals((createProposal as { status: string }).status, "pending_confirmation");

  const deleteProposal = await editableTools.propose_delete_document.execute!(
    { documentId: READONLY_PDF_DOC.id, reason: "Outdated import" },
    { toolCallId: "tc-5", messages: [] },
  );
  assertEquals(deleteProposal, {
    status: "pending_confirmation",
    documentId: READONLY_PDF_DOC.id,
    title: READONLY_PDF_DOC.title,
    reason: "Outdated import",
  });
});
