"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveDocumentMd } from "@/lib/documents/save";

const AUTOSAVE_DELAY_MS = 1000;

export type AutosaveStatus =
  | "idle"
  | "saving"
  | { conflict: string }
  | { network: string };

/**
 * Debounced autosave for the editor (spec decision 3): 1 s after the last
 * keystroke the body is saved through the version-guarded seam. Conflict ⇒
 * saving stops until a deliberate reload (PRD §7.5.7 — never overwrite);
 * network failure ⇒ banner, and the next keystroke retries naturally.
 */
export function useAutosave({
  client,
  documentId,
  initialVersion,
}: {
  client: SupabaseClient;
  documentId: string;
  initialVersion: number;
}) {
  const router = useRouter();
  const versionRef = useRef(initialVersion);
  const latestContentRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const conflictedRef = useRef(false);
  const [status, setStatus] = useState<AutosaveStatus>("idle");

  const flush = useCallback(async () => {
    const content = latestContentRef.current;
    if (content === null || content === lastSavedRef.current) return;
    busyRef.current = true;
    setStatus("saving");
    const result = await saveDocumentMd(
      client,
      documentId,
      versionRef.current,
      content,
    );
    busyRef.current = false;
    if (result.ok) {
      versionRef.current = result.version;
      lastSavedRef.current = content;
      setStatus("idle");
      if (latestContentRef.current !== lastSavedRef.current) void flush();
      return;
    }
    if (result.kind === "conflict") {
      conflictedRef.current = true;
      setStatus({ conflict: result.message });
    } else {
      setStatus({ network: result.message });
    }
  }, [client, documentId]);

  const queueSave = useCallback(
    (contentMd: string) => {
      if (conflictedRef.current) return;
      latestContentRef.current = contentMd;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [flush],
  );

  /** Retries immediately (banner action); a later keystroke also retries. */
  const retryNow = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    void flush();
  }, [flush]);

  /**
   * Re-arms saving after a deliberate reload or a remote update: the next
   * known server version becomes the guard base, pending local state drops.
   */
  const reset = useCallback((version: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    versionRef.current = version;
    latestContentRef.current = null;
    lastSavedRef.current = null;
    conflictedRef.current = false;
    busyRef.current = false;
    setStatus("idle");
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return {
    status,
    queueSave,
    retryNow,
    reset,
    reload: () => router.refresh(),
  };
}
