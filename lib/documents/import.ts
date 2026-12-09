import type { SupabaseClient } from "@supabase/supabase-js";
import { toUserMessage } from "@/lib/auth/errors";
import { extractDocx, extractPdf } from "./extract-doc";
import { extractCsv, extractMd, extractXlsx } from "./extract";
import { invalidTitle, titleGuardMessage } from "./mutations";
import type { DocumentType } from "./queries";

/** File-size ceiling, uniform across formats (import spec §Key decisions). */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Extracted-markdown ceiling for imported rows; the DB CHECK is the belt. */
const MAX_IMPORTED_MD_BYTES = 4 * 1024 * 1024;

/** Accepted extensions, checked case-insensitively (import spec ladder). */
const ACCEPTED_EXTENSIONS = [".md", ".docx", ".pdf", ".xlsx", ".csv"];

/** Magic bytes for the formats that carry them; md/csv are decode-validated. */
const MAGIC_BYTES: Record<string, number[]> = {
  docx: [0x50, 0x4b, 0x03, 0x04],
  xlsx: [0x50, 0x4b, 0x03, 0x04],
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],
};

/**
 * Result shape for importDocument: the house mutation result plus the
 * storage_path so callers can reference the stored original (import spec
 * §Import sequence).
 */
export type ImportDocumentResult =
  | { ok: true; id: string; storagePath: string }
  | { ok: false; message: string };

/** Everything the import dialog knows before reading the file. */
export interface ImportDocumentInput {
  /** Workspace to import into (RLS scopes the insert and the upload). */
  workspaceId: string;
  /** Client-generated document uuid — built before upload so the storage path exists. */
  documentId: string;
  /** User-chosen document type (same dropdown as new documents). */
  type: DocumentType;
  /** Title prefilled from the filename, editable in the dialog. */
  title: string;
}

/**
 * Prefill the dialog title from the raw file name (import spec decision #4 —
 * title prefilled from the filename, editable): strip the extension (the part
 * before the LAST "."), trim, and cap at 60 characters. A name whose only dot
 * is leading (".gitignore") has no usable base, so the full trimmed name
 * falls through and the title is never empty.
 * @param name The raw file name from the File object.
 * @returns The editable title prefill; never empty for a non-blank name.
 */
export function titleFromFileName(name: string): string {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf(".");
  const base = (dot > 0 ? trimmed.slice(0, dot) : trimmed).trim();
  return base.slice(0, 60);
}

/**
 * The client-side title guard shares its copy with the
 * documents_imported_content_cap CHECK mapping (same pattern as
 * titleGuardMessage): obvious overflows fail identically without a
 * round-trip.
 */
function importedCapMessage(): string {
  return toUserMessage({
    code: "23514",
    message:
      'new row for relation "documents" violates check constraint "documents_imported_content_cap"',
  });
}

/**
 * Reduce a client-provided filename to its last usable segment: strip path
 * separators and any `..`/`.` segments so the client never produces a
 * traversal path (import spec §Import sequence step 2; the storage policy
 * rejects `..` anyway — belt over belt).
 * @param name The raw file name from the File object.
 * @returns The sanitized basename; empty when nothing usable remains.
 */
function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/\\/g, "/")
      .split("/")
      .filter((segment) => segment !== "" && segment !== "." && segment !== "..")
      .pop() ?? ""
  );
}

/**
 * The single import seam (import spec §Import sequence): validate the file
 * cheap-first (size → extension → magic bytes), extract markdown (parse =
 * validation, so a parse failure stores nothing), enforce the 4 MB cap
 * client-side, upload the untouched original, insert the imported row, and
 * compensate with a best-effort storage remove when the insert fails.
 * Runs entirely under the browser session — RLS authorizes both the upload
 * and the insert; there is no server-side parsing.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param file The user-selected file (original bytes are stored untouched).
 * @param input Workspace, client-generated document id, chosen type, title.
 * @returns `{ ok: true, id, storagePath }` or the failure message.
 */
export async function importDocument(
  client: SupabaseClient,
  file: File,
  input: ImportDocumentInput,
): Promise<ImportDocumentResult> {
  if (invalidTitle(input.title)) {
    return { ok: false, message: titleGuardMessage() };
  }
  if (file.size === 0) {
    return { ok: false, message: "The file is empty." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: "The file exceeds the 10 MB limit." };
  }

  const fileName = sanitizeFileName(file.name);
  const extension = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(extension)) {
    return {
      ok: false,
      message: `Unsupported file type. Accepted formats: ${ACCEPTED_EXTENSIONS.join(", ")}.`,
    };
  }
  const fileType = extension.slice(1);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const expectedMagic = MAGIC_BYTES[fileType];
  if (expectedMagic && !expectedMagic.every((byte, index) => bytes[index] === byte)) {
    return { ok: false, message: `This file does not look like a valid ${extension} file.` };
  }

  let markdown: string;
  try {
    switch (fileType) {
      case "md":
        markdown = extractMd(bytes);
        break;
      case "csv":
        markdown = extractCsv(bytes);
        break;
      case "xlsx":
        markdown = extractXlsx(bytes);
        break;
      case "docx":
        markdown = await extractDocx(bytes);
        break;
      default:
        markdown = await extractPdf(bytes);
    }
  } catch (error) {
    // Extractors throw user-ready messages on domain failures (scanned pdf,
    // empty csv); anything else is a parse failure on garbage input.
    const message = error instanceof Error && error.message ? error.message : "Could not read this file.";
    return { ok: false, message };
  }

  if (new TextEncoder().encode(markdown).byteLength > MAX_IMPORTED_MD_BYTES) {
    return { ok: false, message: importedCapMessage() };
  }

  const storagePath = `imports/${input.workspaceId}/${input.documentId}/${fileName}`;
  const { error: uploadError } = await client.storage
    .from("imports")
    .upload(storagePath, file);
  if (uploadError) {
    return { ok: false, message: toUserMessage(uploadError) };
  }

  const { data, error } = await client
    .from("documents")
    .insert({
      workspace_id: input.workspaceId,
      title: input.title.trim(),
      type: input.type,
      source: "imported",
      file_type: fileType,
      storage_path: storagePath,
      content_md: markdown,
    })
    .select("id")
    .single();

  if (error) {
    // Compensating delete (import spec §Import sequence step 6): an object
    // without a row is inert; removal is best-effort, never masks the error.
    try {
      await client.storage.from("imports").remove([storagePath]);
    } catch {
      // leave the orphan object; the future trash purge cleans strays
    }
    return { ok: false, message: toUserMessage(error) };
  }
  return { ok: true, id: data.id, storagePath };
}
