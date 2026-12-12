"use client";

import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { EditorContent, useEditor } from "@tiptap/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DocumentApplyController } from "@/lib/ai/safe-apply";
import { createBrowserClient } from "@/lib/supabase/browser";
import { Banner } from "./banner";
import { documentExtensions } from "./extensions";
import { RawMarkdownEditor } from "./raw-markdown-editor";
import { useAutosave } from "./use-autosave";
import { useDocumentLock } from "./use-document-lock";

type ViewMode = "preview" | "raw";

/**
 * The /d/[id] editor island (spec §Editor core + §Soft lock):
 * - Preview mode renders read-only TipTap (preserving Mermaid, tables, task lists).
 * - Raw mode renders CodeMirror with markdown syntax highlighting.
 * - Clicking Edit acquires the soft lock and switches to Raw for editing, while
 *   keeping the Preview toggle available to inspect rendered output before Done.
 */
export function DocumentEditor({
  documentId,
  workspaceId,
  initialContentMd,
  initialVersion,
  initialLockedBy,
  onControllerReady,
  onSaved,
  onEditorViewReady,
  rawExtensions,
}: {
  documentId: string;
  workspaceId: string;
  initialContentMd: string;
  initialVersion: number;
  initialLockedBy: string | null;
  onControllerReady?: (controller: DocumentApplyController | null) => void;
  onSaved?: (contentMd: string, version: number) => void;
  onEditorViewReady?: (view: EditorView | null) => void;
  rawExtensions?: Extension[];
}) {
  const client = useMemo(() => createBrowserClient(), []);
  const [rawContent, setRawContent] = useState(initialContentMd);
  const lastPersistedRef = useRef(initialContentMd);
  const renderedContentRef = useRef(initialContentMd);
  const knownVersionRef = useRef(initialVersion);
  const handleAutosaveSuccess = useCallback(
    (contentMd: string, version: number) => {
      knownVersionRef.current = version;
      lastPersistedRef.current = contentMd;
      onSaved?.(contentMd, version);
    },
    [onSaved],
  );
  const autosave = useAutosave({
    client,
    documentId,
    initialVersion,
    onSaved: handleAutosaveSuccess,
  });
  const [viewMode, setViewMode] = useState<ViewMode>("preview");
  const editableRef = useRef(false);
  const finishingRef = useRef(false);
  const [finishing, setFinishing] = useState(false);

  const editor = useEditor({
    extensions: documentExtensions(),
    content: initialContentMd,
    contentType: "markdown",
    // The island renders on the server for the initial HTML, so false keeps
    // the hydration consistent (TipTap's Next.js default — made explicit).
    immediatelyRender: false,
    editable: false,
  });

  const applyRemote = useCallback(
    (contentMd: string, version: number) => {
      if (editableRef.current) return;
      knownVersionRef.current = version;
      lastPersistedRef.current = contentMd;
      setRawContent(contentMd);
      renderedContentRef.current = contentMd;
      editor?.commands.setContent(contentMd, { contentType: "markdown" });
      autosave.reset(version);
    },
    [editor, autosave],
  );

  const { lock, trashed, acquire, release } = useDocumentLock({
    client,
    documentId,
    initialLockedBy,
    onRemoteUpdate: applyRemote,
  });

  const editable = lock.holder === "me" && !trashed;
  const prevEditableRef = useRef(editable);

  useEffect(() => {
    editableRef.current = editable;
    if (!prevEditableRef.current && editable) {
      setViewMode("raw");
    } else if (prevEditableRef.current && !editable) {
      setViewMode("preview");
    }
    prevEditableRef.current = editable;
  }, [editable]);

  // Keep the read-only TipTap preview synced with the latest raw markdown
  // whenever Preview mode is active.
  useEffect(() => {
    if (!editor || viewMode !== "preview") return;
    if (renderedContentRef.current === rawContent) return;
    renderedContentRef.current = rawContent;
    editor.commands.setContent(rawContent, { contentType: "markdown" });
  }, [editor, viewMode, rawContent]);

  // Deliberate reload (Muat Ulang) or returning to the page after someone
  // else saved: the server props moved on, so re-hydrate and re-arm the
  // guard base. Local text is dropped — that is the user's explicit choice.
  useEffect(() => {
    if (initialVersion === knownVersionRef.current) return;
    knownVersionRef.current = initialVersion;
    lastPersistedRef.current = initialContentMd;
    setRawContent(initialContentMd);
    renderedContentRef.current = initialContentMd;
    editor?.commands.setContent(initialContentMd, { contentType: "markdown" });
    autosave.reset(initialVersion);
  }, [editor, initialContentMd, initialVersion, autosave]);

  const lockRef = useRef(lock);
  const rawContentRef = useRef(rawContent);
  useEffect(() => {
    lockRef.current = lock;
  }, [lock]);
  useEffect(() => {
    rawContentRef.current = rawContent;
  }, [rawContent]);

  useEffect(() => {
    if (!onControllerReady) return;
    const controller: DocumentApplyController = {
      getSnapshot: () => ({
        documentId,
        version: knownVersionRef.current,
        isDirty: rawContentRef.current !== lastPersistedRef.current,
        lock: lockRef.current,
      }),
      acquireLock: async () => {
        const ok = await acquire();
        if (ok) return { ok: true };
        const holder = lockRef.current;
        return {
          ok: false,
          holderName: holder.holder === "other" ? holder.name : null,
        };
      },
      releaseLock: release,
      applySavedMarkdown: (markdown: string, newVersion: number) => {
        knownVersionRef.current = newVersion;
        lastPersistedRef.current = markdown;
        setRawContent(markdown);
        renderedContentRef.current = markdown;
        editor?.commands.setContent(markdown, { contentType: "markdown" });
        autosave.reset(newVersion);
        onSaved?.(markdown, newVersion);
      },
    };
    onControllerReady(controller);
    return () => onControllerReady(null);
  }, [onControllerReady, documentId, acquire, release, editor, autosave, onSaved]);

  const handleRawChange = useCallback(
    (nextValue: string) => {
      setRawContent(nextValue);
      if (editableRef.current) {
        autosave.queueSave(nextValue);
      }
    },
    [autosave],
  );

  const handleDone = useCallback(async () => {
    if (!editableRef.current || finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    try {
      const saved = await autosave.flushNow();
      if (!saved) return;
      await release();
      autosave.reload();
    } finally {
      finishingRef.current = false;
      setFinishing(false);
    }
  }, [autosave, release]);

  useEffect(() => {
    if (!editable) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleDone();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [editable, handleDone]);

  const viewToggle = (
    <div
      role="group"
      aria-label="Mode tampilan"
      className="inline-flex rounded-md border border-border bg-muted p-0.5"
    >
      <button
        type="button"
        aria-pressed={viewMode === "preview"}
        onClick={() => setViewMode("preview")}
        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
          viewMode === "preview"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Preview
      </button>
      <button
        type="button"
        aria-pressed={viewMode === "raw"}
        onClick={() => setViewMode("raw")}
        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
          viewMode === "raw"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Raw
      </button>
    </div>
  );

  return (
    <div className="space-y-3">
      {trashed ? (
        <div className="space-y-2">
          <Banner tone="info">
            Dokumen telah dipindahkan ke sampah.{" "}
            <Link
              href={`/w/${workspaceId}`}
              className="font-medium underline underline-offset-2"
            >
              Kembali ke workspace
            </Link>
          </Banner>
          <div className="flex justify-end">{viewToggle}</div>
        </div>
      ) : lock.holder === "other" ? (
        <div className="space-y-2">
          <Banner tone="info">
            {lock.name
              ? `${lock.name} sedang mengedit dokumen ini.`
              : "Anggota lain sedang mengedit dokumen ini."}
          </Banner>
          <div className="flex justify-end">{viewToggle}</div>
        </div>
      ) : lock.holder === "none" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Baca saja — klik Edit untuk mengubah dokumen.
          </p>
          <div className="flex items-center gap-2">
            {viewToggle}
            <button
              type="button"
              className="rounded-md bg-[var(--hard-hat)] px-3 py-1.5 text-sm font-medium text-foreground hover:opacity-90"
              onClick={() => void acquire()}
            >
              Edit
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {autosave.status === "saving" ? (
            <p className="text-sm text-muted-foreground">Menyimpan…</p>
          ) : (
            <p className="text-sm text-muted-foreground">Tersimpan.</p>
          )}
          <div className="flex items-center gap-2">
            {viewToggle}
            <button
              type="button"
              disabled={finishing}
              title="Selesai edit & simpan (Ctrl+S)"
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
              onClick={() => void handleDone()}
            >
              {finishing ? "Menyimpan…" : "Selesai"}
            </button>
          </div>
        </div>
      )}

      {typeof autosave.status === "object" && "conflict" in autosave.status && (
        <Banner
          tone="error"
          action={{ label: "Muat Ulang", onClick: autosave.reload }}
        >
          {autosave.status.conflict}
        </Banner>
      )}
      {typeof autosave.status === "object" && "network" in autosave.status && (
        <Banner
          tone="error"
          action={{ label: "Coba lagi", onClick: autosave.retryNow }}
        >
          {autosave.status.network}
        </Banner>
      )}

      {viewMode === "raw" && (
        <RawMarkdownEditor
          value={rawContent}
          editable={editable}
          onChange={handleRawChange}
          extraExtensions={rawExtensions}
          onViewReady={onEditorViewReady}
        />
      )}
      <div className={viewMode === "preview" ? undefined : "hidden"}>
        <EditorContent
          editor={editor}
          className={`min-h-[50vh] rounded-lg border border-border bg-white p-6 text-sm leading-relaxed [&>*+*]:mt-4
            [&_h1]:font-heading [&_h1]:text-xl [&_h1]:font-bold
            [&_h2]:font-heading [&_h2]:text-lg [&_h2]:font-bold
            [&_h3]:font-heading [&_h3]:text-base [&_h3]:font-bold
            [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1
            [&_table]:w-full [&_table]:border-collapse [&_table]:border [&_table]:border-border
            [&_th]:border [&_th]:border-border [&_th]:bg-secondary [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium
            [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_td]:align-top
            [&_code]:rounded [&_code]:bg-secondary [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs
            [&_pre]:overflow-x-auto
            [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground
            [&_hr]:border-border
            [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4`}
        />
      </div>
    </div>
  );
}
