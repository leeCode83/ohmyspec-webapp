import Link from "next/link";
import { notFound } from "next/navigation";
import { Settings } from "lucide-react";
import { CreateDocumentDialog } from "@/components/documents/create-document-dialog";
import { DocumentCard } from "@/components/documents/document-card";
import { ImportDocumentDialog } from "@/components/documents/import-document-dialog";
import { Button } from "@/components/ui/button";
import { getWorkspaceDocuments } from "@/lib/documents/queries";
import { createClient } from "@/lib/supabase/server";

export const instant = false; // document list: RLS-scoped reads (workspace row, documents) resolve per request

/**
 * Workspace document list (dashboard shell spec §4): the workspace's live
 * documents, newest touch first, with the locked-workspace create dialog as
 * the page's single primary (hard-hat) action and a link to the settings
 * subpage. RLS scopes both reads — membership is implied by policy, no
 * client-side ownership checks; an unseen workspace returns no row → 404.
 * Explicit columns only (audit F1). The layout already renders the <main>
 * element, so this page contributes only the inner container.
 */
export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspaces")
    .select("id, name")
    .eq("id", id)
    .maybeSingle();
  if (!workspace) {
    notFound();
  }

  const documents = await getWorkspaceDocuments(id);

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
          <ImportDocumentDialog workspaceId={id} />
          {/* The page's single hard-hat (yellow) accent. */}
          <CreateDocumentDialog workspaceId={id} variant="primary" />
        </div>
      </header>

      <section className="space-y-4">
        <p className="type-label flex items-center gap-3 text-primary">
          <span aria-hidden className="h-px w-8 bg-primary" />
          DOKUMEN
        </p>
        {documents.length === 0 ? (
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
