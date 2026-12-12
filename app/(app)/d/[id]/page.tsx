import Link from "next/link";
import { notFound } from "next/navigation";
import { TYPE_ICONS, TYPE_LABELS } from "@/components/documents/document-card";
import { DocumentActions } from "@/components/documents/document-actions";
import { DocumentWorkspaceShell } from "@/components/documents/ai/document-workspace-shell";
import { MarkdownPreview } from "@/components/documents/markdown-preview";
import { OriginalFilePreview } from "@/components/documents/original-file-preview";
import { Badge } from "@/components/ui/badge";
import { isDocumentEditable } from "@/lib/ai/inline-actions";
import { originalFileName } from "@/lib/documents/download";
import { getDocument } from "@/lib/documents/queries";
import { formatRelativeTime } from "@/lib/utils";

export const instant = false; // blocking route: RLS-scoped reads need the request's session cookies

/**
 * Document page (dashboard shell spec §4 row /d/[id] + editor M2 spec):
 * workspace kicker, title, type chip + relative time, actions, then the
 * body per provenance — imported PDF/DOCX render the untouched original,
 * imported XLSX/CSV keep the read-only extraction preview, and everything
 * editable (native + imported .md) opens the TipTap editor island.
 */
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = await getDocument(id);
  if (!doc) {
    notFound();
  }
  const TypeIcon = TYPE_ICONS[doc.type];

  const isEditable = isDocumentEditable({
    source: doc.source,
    fileType: doc.fileType,
  });

  const headerSlot = (
    <header className="space-y-3">
      <p className="type-label flex items-center gap-3 text-primary">
        <span aria-hidden className="h-px w-8 bg-primary" />
        <Link href={`/w/${doc.workspaceId}`} className="hover:underline">
          {doc.workspaceName}
        </Link>
      </p>
      <h1 className="font-heading text-2xl font-bold">{doc.title}</h1>
      <div className="flex items-center gap-3 text-muted-foreground">
        <span
          aria-hidden
          className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] bg-secondary text-secondary-foreground"
        >
          <TypeIcon className="h-4 w-4" />
        </span>
        <Badge variant="secondary" className="type-label">
          {TYPE_LABELS[doc.type]}
        </Badge>
        {doc.source === "imported" && doc.storagePath && (
          <>
            <Badge variant="secondary" className="type-label">
              IMPOR
            </Badge>
            <span className="type-label">{originalFileName(doc.storagePath)}</span>
          </>
        )}
        <span className="type-label">{formatRelativeTime(doc.updatedAt)}</span>
      </div>
    </header>
  );

  const actionsSlot = (
    <DocumentActions
      id={doc.id}
      title={doc.title}
      source={doc.source}
      contentMd={doc.contentMd}
      storagePath={doc.storagePath}
    />
  );

  const readOnlyBodySlot =
    doc.source === "imported" && doc.storagePath && (doc.fileType === "pdf" || doc.fileType === "docx") ? (
      <OriginalFilePreview storagePath={doc.storagePath} fileType={doc.fileType} />
    ) : doc.source === "imported" && (doc.fileType === "xlsx" || doc.fileType === "csv") ? (
      <MarkdownPreview content={doc.contentMd} />
    ) : undefined;

  return (
    <DocumentWorkspaceShell
      documentId={doc.id}
      workspaceId={doc.workspaceId}
      isEditable={isEditable}
      initialContentMd={doc.contentMd}
      initialVersion={doc.version}
      initialLockedBy={doc.lockedBy}
      headerSlot={headerSlot}
      actionsSlot={actionsSlot}
      readOnlyBodySlot={readOnlyBodySlot}
    />
  );
}
