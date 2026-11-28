import { DashboardView } from "@/components/dashboard/dashboard-view";
import { CreateDocumentDialog } from "@/components/documents/create-document-dialog";
import { DocumentCard } from "@/components/documents/document-card";
import { getRecentDocuments } from "@/lib/documents/queries";
import { getMyWorkspaces } from "@/lib/workspaces/queries";

export const instant = false; // blocking route: dashboard reads auth-scoped RLS rows per request

/**
 * Dashboard home (dashboard shell spec §4): h1 Beranda with the screen's one
 * hard-hat action (Dokumen baru), recent documents across all workspaces
 * (cards show their workspace since the listing is cross-workspace) and the
 * WORKSPACE section reusing DashboardView as-is. Every read is RLS-scoped
 * per request; this getMyWorkspaces call dedupes with the (app) layout's via
 * React cache(). The content div supplies the readable max-width and padding
 * inside the shell's <main>.
 */
export default async function DashboardPage() {
  const workspaces = await getMyWorkspaces();
  const documents = await getRecentDocuments(8);

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-heading text-2xl font-bold">Beranda</h1>
        <CreateDocumentDialog workspaces={workspaces} variant="primary" />
      </header>

      <section aria-label="Dokumen terbaru" className="space-y-4">
        <h2 className="type-label flex items-center gap-3 text-primary">
          <span aria-hidden className="h-px w-8 bg-primary" />
          Dokumen terbaru
        </h2>
        {documents.length === 0 ? (
          <p className="text-muted-foreground">
            Belum ada dokumen. Buat dokumen pertama untuk mulai bekerja.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {documents.map((document) => (
              <li key={document.id}>
                <DocumentCard document={document} showWorkspace />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Workspace" className="space-y-4">
        <h2 className="type-label flex items-center gap-3 text-primary">
          <span aria-hidden className="h-px w-8 bg-primary" />
          Workspace
        </h2>
        <DashboardView workspaces={workspaces} />
      </section>
    </div>
  );
}
