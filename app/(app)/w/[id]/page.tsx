import Link from "next/link";
import { notFound } from "next/navigation";
import { Settings } from "lucide-react";
import { CreateDocumentDialog } from "@/components/documents/create-document-dialog";
import { DocumentCard, TYPE_ICONS, TYPE_LABELS } from "@/components/documents/document-card";
import { ImportDocumentDialog } from "@/components/documents/import-document-dialog";
import { TrashActions } from "@/components/documents/trash-actions";
import { Button } from "@/components/ui/button";
import {
  getWorkspaceDeletedDocuments,
  getWorkspaceDocuments,
} from "@/lib/documents/queries";
import { createClient } from "@/lib/supabase/server";
import { formatRelativeTime } from "@/lib/utils";

export const instant = false; // document list: RLS-scoped reads (workspace row, documents) resolve per request

/**
 * Workspace document list (dashboard shell spec §4 + editor M2 trash
 * segment): the workspace's live documents, newest touch first, with the
 * locked-workspace create dialog as the page's single primary (hard-hat)
 * action and a link to the settings subpage. `?view=trash` swaps the live
 * grid for the trash segment — soft-deleted documents with restore (any
 * member) and permanent purge (Owner only in the UI; the owner-only RLS
 * policy is the real gate). RLS scopes all reads — membership is implied
 * by policy, no client-side ownership checks; an unseen workspace returns
 * no row → 404. Explicit columns only (audit F1).
 */
export default async function WorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const { view } = await searchParams;
  const trashView = view === "trash";
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspaces")
    .select("id, name")
    .eq("id", id)
    .maybeSingle();
  if (!workspace) {
    notFound();
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: membership } = user
    ? await supabase
        .from("workspace_members")
        .select("role")
        .eq("workspace_id", id)
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle()
    : { data: null };
  const isOwner = membership?.role === "owner";

  const [documents, deletedDocuments] = await Promise.all([
    getWorkspaceDocuments(id),
    getWorkspaceDeletedDocuments(id),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold">{workspace.name}</h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/w/${id}/settings`}>
              <Settings aria-hidden />
              Pengaturan
            </Link>
          </Button>
          {!trashView && (
            <>
              <ImportDocumentDialog workspaceId={id} />
              {/* The page's single hard-hat (yellow) accent. */}
              <CreateDocumentDialog workspaceId={id} variant="primary" />
            </>
          )}
        </div>
      </header>

      <section className="space-y-4">
        <p className="type-label flex items-center gap-3 text-primary">
          <span aria-hidden className="h-px w-8 bg-primary" />
          DOKUMEN
        </p>
        <div className="flex items-center gap-1" role="tablist">
          <Button asChild variant={trashView ? "ghost" : "secondary"} size="sm">
            <Link href={`/w/${id}`}>Dokumen</Link>
          </Button>
          <Button asChild variant={trashView ? "secondary" : "ghost"} size="sm">
            <Link href={`/w/${id}?view=trash`}>Sampah</Link>
          </Button>
        </div>

        {trashView ? (
          deletedDocuments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Sampah kosong. Dokumen yang dihapus akan menunggu di sini.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {deletedDocuments.map((document) => {
                const TypeIcon = TYPE_ICONS[document.type];
                return (
                  <div
                    key={document.id}
                    className="flex flex-col gap-3 rounded-[var(--radius)] border border-border bg-muted/30 p-4"
                  >
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <TypeIcon aria-hidden className="h-4 w-4" />
                      <span className="type-label">
                        {TYPE_LABELS[document.type]}
                      </span>
                    </div>
                    <p className="font-heading font-medium">{document.title}</p>
                    <p className="text-xs text-muted-foreground">
                      Dihapus {formatRelativeTime(document.deletedAt)}
                    </p>
                    <TrashActions
                      documentId={document.id}
                      storagePath={document.storagePath}
                      isOwner={isOwner}
                    />
                  </div>
                );
              })}
            </div>
          )
        ) : documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada dokumen di workspace ini. Gunakan tombol Dokumen baru di
            atas untuk membuat dokumen pertama.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {documents.map((document) => (
              <DocumentCard
                key={document.id}
                document={document}
                showWorkspace={false}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
