import { describe, expect, it } from "vitest";
import { computeLineDiff } from "./diff";

describe("computeLineDiff", () => {
  it("computes added, removed, and context lines with accurate counts", () => {
    const original = ["line 1", "old line", "line 3"].join("\n");
    const proposed = ["line 1", "new line", "extra line", "line 3"].join("\n");

    const diff = computeLineDiff(original, proposed);
    expect(diff.removedCount).toBe(1);
    expect(diff.addedCount).toBe(2);
    expect(diff.lines.some((l) => l.kind === "removed" && l.text === "old line")).toBe(true);
    expect(diff.lines.some((l) => l.kind === "added" && l.text === "new line")).toBe(true);
    expect(diff.lines.some((l) => l.kind === "context" && l.text === "line 1")).toBe(true);
  });
});
