/**
 * Line-level diff builder shared by the Redline Diff Card, wide diff modal,
 * and inline CodeMirror rewrite comparison (DRY).
 */

import { diffLines } from "diff";

/** A single line in a unified redline diff. */
export interface DiffLine {
  kind: "context" | "removed" | "added";
  text: string;
}

/** Structured diff output with line-level changes and `+ / -` counters. */
export interface LineDiffResult {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
}

/**
 * Computes a line-by-line diff between `original` and `proposed` markdown.
 *
 * @param original Baseline markdown string.
 * @param proposed AI-proposed replacement markdown string.
 * @returns {@link LineDiffResult} with ordered lines and counts.
 */
export function computeLineDiff(original: string, proposed: string): LineDiffResult {
  const parts = diffLines(original, proposed);
  const lines: DiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;

  for (const part of parts) {
    const kind: DiffLine["kind"] = part.added
      ? "added"
      : part.removed
        ? "removed"
        : "context";

    const rawLines = part.value.replace(/\n$/, "").split("\n");
    for (const text of rawLines) {
      if (kind === "added") addedCount++;
      else if (kind === "removed") removedCount++;
      lines.push({ kind, text });
    }
  }

  return { lines, addedCount, removedCount };
}
