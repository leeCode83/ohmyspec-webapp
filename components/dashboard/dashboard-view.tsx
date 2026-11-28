import Link from "next/link";
import { Folder } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  WorkspaceDocumentCounts,
  WorkspaceSummary,
} from "@/lib/workspaces/queries";

/**
 * Workspace grid (dashboard shell spec §2.6, enriched per revision v2 §8):
 * one card per owned/joined workspace with its role badge and its real live
 * document count. Purely presentational — the page owns the section header
 * and the create action.
 */
export function DashboardView({
  workspaces,
  documentCounts,
}: {
  workspaces: WorkspaceSummary[];
  documentCounts: WorkspaceDocumentCounts;
}) {
  if (workspaces.length === 0) {
    return <p className="text-muted-foreground">Belum ada workspace.</p>;
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {workspaces.map((workspace) => {
        const count = documentCounts[workspace.id] ?? 0;
        return (
          <li key={workspace.id}>
            <Link href={`/w/${workspace.id}`} className="group block">
              <Card className="h-full transition hover:-translate-y-0.5 hover:border-foreground/40">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      aria-hidden
                      className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] bg-secondary text-secondary-foreground"
                    >
                      <Folder className="h-4 w-4" />
                    </span>
                    <Badge variant={workspace.role === "owner" ? "default" : "secondary"}>
                      {workspace.role === "owner" ? "Pemilik" : "Anggota"}
                    </Badge>
                  </div>
                  <CardTitle className="leading-snug group-hover:underline">
                    {workspace.name}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {count === 0 ? "Belum ada dokumen" : `${count} dokumen`}
                </CardContent>
              </Card>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
