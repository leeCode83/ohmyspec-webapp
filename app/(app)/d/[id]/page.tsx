import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentActions } from "@/components/documents/document-actions";
import { Badge } from "@/components/ui/badge";
import { getDocument, type DocumentType } from "@/lib/documents/queries";
import { createClient } from "@/lib/supabase/server";
import { formatRelativeTime } from "@/lib/utils";

export const instant = false; // blocking route: RLS-scoped reads need the request's session cookies

/** Mono chip text per document type — mirrors DocumentCard's TYPE_LABELS (kept local: card file is not page-owned). */
const TYPE_LABELS: Record<DocumentType, string> = {
  spec: "SPEC",
  urs: "URS",
  plan: "PLAN",
  tasks: "TASKS",
  diagram: "DIAGRAM",
  blank: "BLANK",
};

/**
 * Minimal document page (dashboard shell spec §4 row /d/[id]): workspace
 * kicker, title, type chip + relative time, rename/delete actions, and a
 * read-only content preview. Real editor is a later task.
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

  // getDocument returns the shared list shape (DocumentSummary) without the
  // body, so the page fetches content_md itself with the same conventions
  // as the queries layer: explicit columns, RLS-scoped, throw on error.
  const supabase = await createClient();
  const { data: body, error } = await supabase
    .from("documents")
    .select("content_md")
    .is("deleted_at", null)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  const contentMd = body?.content_md ?? "";

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-3">
        <p className="type-label flex items-center gap-3 text-primary">
          <span aria-hidden className="h-px w-8 bg-primary" />
          <Link href={`/w/${doc.workspaceId}`} className="hover:underline">
            {doc.workspaceName}
          </Link>
        </p>
        <h1 className="font-heading text-2xl font-bold">{doc.title}</h1>
        <div className="flex items-center gap-3 text-muted-foreground">
          <Badge variant="secondary" className="type-label">
            {TYPE_LABELS[doc.type]}
          </Badge>
          <span className="type-label">{formatRelativeTime(doc.updatedAt)}</span>
        </div>
      </header>
      <DocumentActions id={doc.id} title={doc.title} />
      {contentMd ? (
        <pre className="font-mono text-sm whitespace-pre-wrap">{contentMd}</pre>
      ) : (
        <p className="text-sm text-muted-foreground">
          Dokumen masih kosong. Editor sedang dikembangkan.
        </p>
      )}
    </main>
  );
}
