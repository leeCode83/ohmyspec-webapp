import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DocumentSummary } from "@/lib/documents/queries";
import { formatRelativeTime } from "@/lib/utils";

/** Mono chip text per document type (dashboard shell spec §4). Shared by the /d/[id] page. */
export const TYPE_LABELS: Record<DocumentSummary["type"], string> = {
  spec: "SPEC",
  urs: "URS",
  plan: "PLAN",
  tasks: "TASKS",
  diagram: "DIAGRAM",
  blank: "BLANK",
};

/**
 * Linked document card (dashboard shell spec §4): title in font-heading,
 * mono uppercase type chip and relative time. Pure server component — the
 * ISO date string is formatted server-side, so there is no hydration risk.
 */
export function DocumentCard({
  document,
  showWorkspace = false,
}: {
  document: DocumentSummary;
  /** Include the workspace name (dashboard cross-workspace listing). */
  showWorkspace?: boolean;
}) {
  return (
    <Link href={`/d/${document.id}`} className="block">
      <Card className="transition hover:-translate-y-0.5 hover:border-foreground/30">
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            <span>{document.title}</span>
            <Badge variant="secondary" className="type-label">
              {TYPE_LABELS[document.type]}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-2 text-muted-foreground">
          {showWorkspace && <span>{document.workspaceName}</span>}
          <span className="type-label ml-auto">
            {formatRelativeTime(document.updatedAt)}
          </span>
        </CardContent>
      </Card>
    </Link>
  );
}
