/**
 * Safe-Apply coordinator for `propose_edit_document` tool cards.
 * Enforces stale-version checks, dirty-editor guards, soft-lock acquisition,
 * version-guarded persistence, and temporary lock cleanup.
 */

import type { SaveResult } from "@/lib/documents/save";

/** Bridge exposed by `DocumentEditor` to safely apply AI-proposed markdown. */
export interface DocumentApplyController {
  getSnapshot(): {
    documentId: string;
    version: number;
    isDirty: boolean;
    lock:
      | { holder: "none" }
      | { holder: "me" }
      | { holder: "other"; name: string | null };
  };
  acquireLock(): Promise<{ ok: true } | { ok: false; holderName: string | null }>;
  releaseLock(): Promise<void>;
  applySavedMarkdown(markdown: string, newVersion: number): void;
}

/** Structured outcome of {@link applyProposalSafely}. */
export type SafeApplyResult =
  | { ok: true; newVersion: number }
  | {
      ok: false;
      reason: "stale_version" | "dirty_editor" | "locked_by_other" | "conflict" | "network";
      message: string;
    };

/**
 * Safely applies an AI edit proposal to the active document.
 * Refuses cleanly if the document changed since the proposal was created,
 * if local unsaved edits exist, or if another teammate holds the soft lock.
 */
export async function applyProposalSafely(params: {
  baseVersion: number;
  proposedMarkdown: string;
  controller: DocumentApplyController;
  saveFn: (id: string, expectedVersion: number, md: string) => Promise<SaveResult>;
}): Promise<SafeApplyResult> {
  const { baseVersion, proposedMarkdown, controller, saveFn } = params;
  const snapshot = controller.getSnapshot();

  if (snapshot.version !== baseVersion) {
    return {
      ok: false,
      reason: "stale_version",
      message: "Dokumen sudah berubah sejak usulan dibuat — minta AI buat usulan baru.",
    };
  }

  if (snapshot.isDirty) {
    return {
      ok: false,
      reason: "dirty_editor",
      message: "Ada perubahan lokal yang belum tersimpan — simpan atau muat ulang dulu.",
    };
  }

  if (snapshot.lock.holder === "other") {
    const who = snapshot.lock.name ? `${snapshot.lock.name} sedang mengedit` : "Anggota lain sedang mengedit";
    return {
      ok: false,
      reason: "locked_by_other",
      message: `${who} dokumen ini.`,
    };
  }

  let acquiredTemporarily = false;
  if (snapshot.lock.holder === "none") {
    const lockRes = await controller.acquireLock();
    if (!lockRes.ok) {
      const who = lockRes.holderName ? `${lockRes.holderName} sedang mengedit` : "Anggota lain sedang mengedit";
      return {
        ok: false,
        reason: "locked_by_other",
        message: `${who} dokumen ini.`,
      };
    }
    acquiredTemporarily = true;
  }

  try {
    const saveRes = await saveFn(snapshot.documentId, baseVersion, proposedMarkdown);
    if (!saveRes.ok) {
      return {
        ok: false,
        reason: saveRes.kind === "conflict" ? "conflict" : "network",
        message:
          saveRes.kind === "conflict"
            ? "Dokumen sudah berubah — minta AI buat usulan baru."
            : "Gagal menyimpan perubahan. Periksa koneksi Anda.",
      };
    }

    controller.applySavedMarkdown(proposedMarkdown, saveRes.version);
    return { ok: true, newVersion: saveRes.version };
  } finally {
    if (acquiredTemporarily) {
      await controller.releaseLock();
    }
  }
}
