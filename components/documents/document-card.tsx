import Link from "next/link";
import {
  CalendarRange,
  ClipboardList,
  File,
  FileText,
  ListChecks,
  Workflow,
  type LucideIcon,
} from "lucide-react";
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

/** Functional icon per document type (revision v2 §8). Shared by the /d/[id] page. */
export const TYPE_ICONS: Record<DocumentSummary["type"], LucideIcon> = {
  spec: FileText,
  urs: ClipboardList,
  plan: CalendarRange,
  tasks: ListChecks,
  diagram: Workflow,
  blank: File,
};

/**
 * Linked document card (dashboard shell spec §4, enriched per revision v2
 * §8): type icon tile, title in font-heading, mono uppercase type chip and
 * relative time. Pure server component — the ISO date string is formatted
 * server-side, so there is no hydration risk.
 */
export function DocumentCard({
  document,
  showWorkspace = false,
}: {
  document: DocumentSummary;
  /** Include the workspace name (dashboard cross-workspace listing). */
  showWorkspace?: boolean;
}) {
  const Icon = TYPE_ICONS[document.type];
  return (
    <Link href={`/d/${document.id}`} className="group block">
      <Card className="h-full transition hover:-translate-y-0.5 hover:border-foreground/40">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] bg-secondary text-secondary-foreground"
            >
              <Icon className="h-4 w-4" />
            </span>
            <Badge variant="secondary" className="type-label">
              {TYPE_LABELS[document.type]}
            </Badge>
          </div>
          <CardTitle className="leading-snug group-hover:underline">
            {document.title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          {showWorkspace && <span className="truncate">{document.workspaceName}</span>}
          <span className="type-label ml-auto shrink-0">
            {formatRelativeTime(document.updatedAt)}
          </span>
        </CardContent>
      </Card>
    </Link>
  );
}
