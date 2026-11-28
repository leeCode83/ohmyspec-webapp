import { FilePlus2, FolderPlus } from "lucide-react";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { CreateWorkspaceDialog } from "@/components/dashboard/create-workspace-dialog";
import { CreateDocumentDialog } from "@/components/documents/create-document-dialog";
import { DocumentCard } from "@/components/documents/document-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getProfileName } from "@/lib/auth/profile";
import { getRecentDocuments } from "@/lib/documents/queries";
import { formatDateLong } from "@/lib/utils";
import {
  getMyWorkspaces,
  getWorkspaceDocumentCounts,
} from "@/lib/workspaces/queries";

export const instant = false; // blocking route: dashboard reads auth-scoped RLS rows per request

/**
 * Dashboard home (dashboard shell spec §4, revision v2 §8): greeting header
 * with the screen's one hard-hat action (Dokumen baru), recent documents
 * across all workspaces, and the workspace grid with real live counts.
 * With zero workspaces the sections collapse into one welcome panel whose
 * create dialog auto-opens — the removed onboarding's replacement. Reads
 * are RLS-scoped per request; getMyWorkspaces/getProfileName dedupe with
 * the (app) layout via React cache().
 */
export default async function DashboardPage() {
  const [workspaces, documents, userName, documentCounts] = await Promise.all([
    getMyWorkspaces(),
    getRecentDocuments(8),
    getProfileName(),
    getWorkspaceDocumentCounts(),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-6">
        <div className="space-y-1">
          <p className="type-label text-muted-foreground">{formatDateLong()}</p>
          <h1 className="font-heading text-2xl font-bold">
            {userName ? `Selamat datang, ${userName}` : "Selamat datang"}
          </h1>
        </div>
        {workspaces.length > 0 && (
          <CreateDocumentDialog workspaces={workspaces} variant="primary" />
        )}
      </header>

      {workspaces.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <span
              aria-hidden
              className="flex h-12 w-12 items-center justify-center rounded-[var(--radius)] bg-secondary text-secondary-foreground"
            >
              <FolderPlus className="h-6 w-6" />
            </span>
            <div className="space-y-1">
              <h2 className="font-heading text-xl font-bold">
                Selamat datang di OhmySpec
              </h2>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Buat workspace pertama untuk mulai mengelola dokumen. Sudah
                diundang tim? Gunakan &quot;Gabung pakai kode&quot; di sidebar.
              </p>
            </div>
            <CreateWorkspaceDialog
              autoOpen
              title="Buat workspace pertama"
              trigger={<Button>Buat workspace</Button>}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <section aria-label="Dokumen terbaru" className="space-y-4">
            <h2 className="type-label flex items-center gap-3 text-primary">
              <span aria-hidden className="h-px w-8 bg-primary" />
              Dokumen terbaru
              <span className="text-muted-foreground">· {documents.length}</span>
            </h2>
            {documents.length === 0 ? (
              <Card className="border-dashed">
                <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                  <span
                    aria-hidden
                    className="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] bg-secondary text-secondary-foreground"
                  >
                    <FilePlus2 className="h-5 w-5" />
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Belum ada dokumen. Buat dokumen pertama untuk mulai bekerja.
                  </p>
                  <CreateDocumentDialog
                    workspaces={workspaces}
                    trigger={<Button variant="outline">Buat dokumen</Button>}
                  />
                </CardContent>
              </Card>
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
            <div className="flex items-center justify-between gap-4">
              <h2 className="type-label flex items-center gap-3 text-primary">
                <span aria-hidden className="h-px w-8 bg-primary" />
                Workspace
                <span className="text-muted-foreground">· {workspaces.length}</span>
              </h2>
              <CreateWorkspaceDialog
                trigger={<Button variant="outline">Buat workspace</Button>}
              />
            </div>
            <DashboardView workspaces={workspaces} documentCounts={documentCounts} />
          </section>
        </>
      )}
    </div>
  );
}
