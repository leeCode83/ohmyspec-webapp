import { describe, expect, it, vi } from "vitest";
import { applyProposalSafely, type DocumentApplyController } from "./safe-apply";

function createController(overrides?: Partial<ReturnType<DocumentApplyController["getSnapshot"]>> & {
  acquireResult?: { ok: true } | { ok: false; holderName: string | null };
}): DocumentApplyController & {
  acquireLock: ReturnType<typeof vi.fn>;
  releaseLock: ReturnType<typeof vi.fn>;
  applySavedMarkdown: ReturnType<typeof vi.fn>;
} {
  const acquireLock = vi.fn(async () => overrides?.acquireResult ?? { ok: true as const });
  const releaseLock = vi.fn(async () => {});
  const applySavedMarkdown = vi.fn();

  return {
    getSnapshot: () => ({
      documentId: "doc-1",
      version: overrides?.version ?? 3,
      isDirty: overrides?.isDirty ?? false,
      lock: overrides?.lock ?? { holder: "none" },
    }),
    acquireLock,
    releaseLock,
    applySavedMarkdown,
  };
}

describe("applyProposalSafely", () => {
  it("acquires lock, saves, updates baseline, and releases temporary lock from Read mode", async () => {
    const controller = createController({ version: 3, lock: { holder: "none" } });
    const saveFn = vi.fn(async () => ({ ok: true as const, version: 4 }));

    const res = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller,
      saveFn,
    });

    expect(res).toEqual({ ok: true, newVersion: 4 });
    expect(controller.acquireLock).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith("doc-1", 3, "# Updated");
    expect(controller.applySavedMarkdown).toHaveBeenCalledWith("# Updated", 4);
    expect(controller.releaseLock).toHaveBeenCalledTimes(1);
  });

  it("keeps lock when user was already in Edit mode", async () => {
    const controller = createController({ version: 3, lock: { holder: "me" } });
    const saveFn = vi.fn(async () => ({ ok: true as const, version: 4 }));

    const res = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller,
      saveFn,
    });

    expect(res).toEqual({ ok: true, newVersion: 4 });
    expect(controller.acquireLock).not.toHaveBeenCalled();
    expect(controller.releaseLock).not.toHaveBeenCalled();
  });

  it("refuses immediately on stale version or dirty local edits without calling lock or save", async () => {
    const staleCtrl = createController({ version: 5 });
    const saveFn = vi.fn();

    const res1 = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller: staleCtrl,
      saveFn,
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.reason).toBe("stale_version");
    expect(staleCtrl.acquireLock).not.toHaveBeenCalled();
    expect(saveFn).not.toHaveBeenCalled();

    const dirtyCtrl = createController({ version: 3, isDirty: true });
    const res2 = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller: dirtyCtrl,
      saveFn,
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.reason).toBe("dirty_editor");
  });

  it("refuses with locker name when another teammate holds the lock", async () => {
    const controller = createController({
      version: 3,
      lock: { holder: "other", name: "Budi" },
    });
    const saveFn = vi.fn();

    const res = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller,
      saveFn,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("locked_by_other");
      expect(res.message).toContain("Budi sedang mengedit");
    }
    expect(saveFn).not.toHaveBeenCalled();
  });

  it("surfaces conflict error and releases temporary lock if saveFn hits a version race", async () => {
    const controller = createController({ version: 3, lock: { holder: "none" } });
    const saveFn = vi.fn(async () => ({
      ok: false as const,
      kind: "conflict" as const,
      message: "Conflict",
    }));

    const res = await applyProposalSafely({
      baseVersion: 3,
      proposedMarkdown: "# Updated",
      controller,
      saveFn,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("conflict");
    expect(controller.applySavedMarkdown).not.toHaveBeenCalled();
    expect(controller.releaseLock).toHaveBeenCalledTimes(1);
  });
});
