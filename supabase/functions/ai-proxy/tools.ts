import { tool } from "ai";
import { z } from "zod";
import type { WorkspaceDb, WorkspaceDocumentRow } from "./types.ts";

/** Maximum character/byte budget for a single `read_document` tool response. */
export const READ_DOCUMENT_MAX_CHARS = 24 * 1024;

/** Canonical six OhmySpec document template types. */
export const DOCUMENT_TYPES = [
  "spec",
  "urs",
  "plan",
  "tasks",
  "diagram",
  "blank",
] as const;

/**
 * Canonical M2/M3 editability rule: a document is editable iff it is native
 * or an imported `.md` file.
 *
 * @param doc Workspace document row.
 * @returns `true` if markdown edits and inline rewrites are permitted.
 */
export function isDocumentEditable(
  doc: Pick<WorkspaceDocumentRow, "source" | "file_type">,
): boolean {
  return doc.source === "native" || (doc.source === "imported" && doc.file_type === "md");
}

/**
 * Truncates large markdown text cleanly to stay within prompt token budgets.
 *
 * @param text Raw markdown content.
 * @param maxChars Maximum character length (defaults to 24 KB).
 * @returns Truncated text and flag indicating whether truncation occurred.
 */
export function truncateForPrompt(
  text: string,
  maxChars = READ_DOCUMENT_MAX_CHARS,
): { content: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { content: text, truncated: false };
  }
  return {
    content: `${text.slice(0, maxChars)}\n\n[TRUNCATED: document exceeds 24 KB prompt budget]`,
    truncated: true,
  };
}

/**
 * Builds the Vercel AI SDK tool map for `/ai-proxy/chat`.
 *
 * Read-only tools (`search_workspace`, `read_document`) execute against the
 * caller's RLS-enforced `WorkspaceDb`. Mutating tools (`propose_*`) never
 * write to Postgres and only emit structured confirmation payloads.
 * `propose_edit_document` is registered **only** when `isEditable` is true.
 */
export function buildWorkspaceTools(params: {
  db: WorkspaceDb;
  workspaceId: string;
  activeDoc: WorkspaceDocumentRow;
  isEditable: boolean;
  queryEmbedding?: number[];
}) {
  const { db, workspaceId, activeDoc, isEditable, queryEmbedding } = params;

  const baseTools = {
    search_workspace: tool({
      description:
        "Search live documents in the current workspace by topic or keyword to find related specs and decisions.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(200),
        limit: z.number().int().min(1).max(10).optional(),
      }),
      execute: async ({ query, limit = 5 }) => {
        const textHits = await db.searchLiveDocuments(workspaceId, query, limit);
        const semanticHits = queryEmbedding
          ? await db.matchDocumentChunks(workspaceId, queryEmbedding, 0.35, limit)
          : [];

        return {
          semanticMatches: semanticHits.map((c) => ({
            documentId: c.document_id,
            title: c.document_title,
            headingContext: c.heading_context,
            excerpt: c.chunk_text,
            similarity: Number(c.similarity.toFixed(3)),
          })),
          keywordMatches: textHits.map((d) => ({
            documentId: d.id,
            title: d.title,
            type: d.type,
            excerpt: d.content_md.slice(0, 600),
          })),
        };
      },
    }),

    read_document: tool({
      description:
        "Fetch the full markdown content of a live document in the current workspace by documentId or titleQuery.",
      inputSchema: z.object({
        documentId: z.string().uuid().optional(),
        titleQuery: z.string().trim().min(1).max(120).optional(),
      }),
      execute: async ({ documentId, titleQuery }) => {
        if (!documentId && !titleQuery) {
          return { found: false, reason: "Provide documentId or titleQuery." };
        }
        const doc = documentId
          ? await db.getLiveDocument(workspaceId, documentId)
          : await db.findLiveDocumentByTitle(workspaceId, titleQuery!);

        if (!doc) {
          return { found: false, reason: "Document not found or in trash." };
        }

        const { content, truncated } = truncateForPrompt(doc.content_md);
        return {
          found: true,
          documentId: doc.id,
          title: doc.title,
          type: doc.type,
          truncated,
          contentMd: content,
        };
      },
    }),

    propose_create_document: tool({
      description:
        "Propose creating a new document in the workspace. Requires explicit user confirmation in the UI.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(60),
        type: z.enum(DOCUMENT_TYPES),
        contentMd: z.string(),
        summary: z.string().trim().min(1).max(300),
      }),
      execute: ({ title, type, contentMd, summary }) => ({
        status: "pending_confirmation" as const,
        workspaceId,
        title,
        type,
        contentMd,
        summary,
      }),
    }),

    propose_delete_document: tool({
      description:
        "Propose moving a live workspace document to Trash. Requires explicit user confirmation in the UI.",
      inputSchema: z.object({
        documentId: z.string().uuid(),
        reason: z.string().trim().min(1).max(300),
      }),
      execute: async ({ documentId, reason }) => {
        const target = await db.getLiveDocument(workspaceId, documentId);
        if (!target) {
          return {
            status: "not_found" as const,
            documentId,
            reason: "Target document was not found or is already in Trash.",
          };
        }
        return {
          status: "pending_confirmation" as const,
          documentId: target.id,
          title: target.title,
          reason,
        };
      },
    }),
  };

  const proposeEditTool = tool({
    description:
      "Propose an edit to the active editable document as a complete replacement markdown body. Never mutates directly; shows a redline diff for user confirmation.",
    inputSchema: z.object({
      summary: z.string().trim().min(1).max(300),
      proposedMarkdown: z.string(),
    }),
    execute: ({ summary, proposedMarkdown }) => ({
      status: "pending_confirmation" as const,
      documentId: activeDoc.id,
      baseVersion: activeDoc.version,
      summary,
      proposedMarkdown,
    }),
  });

  if (!isEditable) {
    return baseTools as typeof baseTools & {
      propose_edit_document?: typeof proposeEditTool;
    };
  }

  return {
    ...baseTools,
    propose_edit_document: proposeEditTool,
  };
}
