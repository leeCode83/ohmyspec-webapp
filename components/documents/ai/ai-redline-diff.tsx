"use client";

import { Expand } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { computeLineDiff } from "@/lib/ai/diff";

/**
 * Renders a Blueprint redline diff (`-` in redline tint, `+` in green tint)
 * with `+N / -M` counters and an optional **Perbesar** wide modal.
 */
export function AiRedlineDiff({
  original,
  proposed,
  title = "Pratinjau Perubahan",
  maxPreviewLines = 18,
  allowExpand = true,
}: {
  original: string;
  proposed: string;
  title?: string;
  maxPreviewLines?: number;
  allowExpand?: boolean;
}) {
  const diff = useMemo(() => computeLineDiff(original, proposed), [original, proposed]);
  const [showAll, setShowAll] = useState(false);

  const visibleLines = showAll ? diff.lines : diff.lines.slice(0, maxPreviewLines);
  const hasMore = diff.lines.length > maxPreviewLines;

  const renderLines = (lines: typeof diff.lines) => (
    <div className="overflow-x-auto rounded-[var(--radius)] border border-border bg-white font-mono text-xs leading-relaxed">
      {lines.map((line, idx) => (
        <div
          key={idx}
          className={
            line.kind === "removed"
              ? "bg-red-50 px-2.5 py-0.5 text-[var(--redline)] line-through"
              : line.kind === "added"
                ? "bg-emerald-50 px-2.5 py-0.5 text-emerald-900"
                : "px-2.5 py-0.5 text-muted-foreground"
          }
        >
          <span className="mr-2 inline-block w-3 select-none opacity-70">
            {line.kind === "removed" ? "-" : line.kind === "added" ? "+" : " "}
          </span>
          <span className="whitespace-pre-wrap break-words">{line.text || " "}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="text-emerald-700">+{diff.addedCount}</span>
          <span className="text-[var(--redline)]">-{diff.removedCount}</span>
        </div>
        {allowExpand && (
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="xs">
                <Expand className="h-3.5 w-3.5" />
                Perbesar
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-4xl">
              <DialogHeader>
                <DialogTitle>{title}</DialogTitle>
              </DialogHeader>
              <div className="max-h-[70vh] overflow-y-auto">{renderLines(diff.lines)}</div>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {renderLines(visibleLines)}

      {hasMore && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="text-xs text-primary underline-offset-2 hover:underline"
        >
          Lihat {diff.lines.length - maxPreviewLines} baris lainnya…
        </button>
      )}
    </div>
  );
}
