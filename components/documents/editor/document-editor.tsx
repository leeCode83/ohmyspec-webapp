"use client";

import { Markdown } from "@tiptap/markdown";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table";
import { TableHeader } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { createBrowserClient } from "@/lib/supabase/browser";
import { Banner } from "./banner";
import { MermaidBlock } from "./mermaid-node";
import { useAutosave } from "./use-autosave";
import { useDocumentLock } from "./use-document-lock";

/**
 * The /d/[id] editor island (spec §Editor core + §Soft lock): TipTap with
 * markdown ⇄ doc serialization, 1 s autosave behind the version guard,
 * Mermaid block views, and the explicit-Edit soft lock with Realtime
 * banners. Extension set per locked decision 15; mermaid fences are stored
 * as raw code via MermaidBlock (which replaces StarterKit's code block).
 */
export function DocumentEditor({
  documentId,
  workspaceId,
  initialContentMd,
  initialVersion,
  initialLockedBy,
}: {
  documentId: string;
  workspaceId: string;
  initialContentMd: string;
  initialVersion: number;
  initialLockedBy: string | null;
}) {
  const client = useMemo(() => createBrowserClient(), []);
  const autosave = useAutosave({ client, documentId, initialVersion });
  const syncingRef = useRef(false);
  const knownVersionRef = useRef(initialVersion);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Markdown,
      MermaidBlock,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table,
      TableRow,
      TableCell,
      TableHeader,
    ],
    content: initialContentMd,
    contentType: "markdown",
    editable: false,
    onUpdate: ({ editor }) => {
      if (syncingRef.current || !editor.isEditable) return;
      autosave.queueSave(editor.getMarkdown());
    },
  });

  const applyRemote = useCallback(
    (contentMd: string, version: number) => {
      if (!editor || editor.isEditable) return;
      knownVersionRef.current = version;
      syncingRef.current = true;
      editor.commands.setContent(contentMd, { contentType: "markdown" });
      syncingRef.current = false;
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

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // Deliberate reload (Muat Ulang) or returning to the page after someone
  // else saved: the server props moved on, so re-hydrate and re-arm the
  // guard base. Local text is dropped — that is the user's explicit choice.
  useEffect(() => {
    if (!editor || initialVersion === knownVersionRef.current) return;
    knownVersionRef.current = initialVersion;
    syncingRef.current = true;
    editor.commands.setContent(initialContentMd, { contentType: "markdown" });
    syncingRef.current = false;
    autosave.reset(initialVersion);
  }, [editor, initialContentMd, initialVersion, autosave]);

  return (
    <div className="space-y-3">
      {trashed ? (
        <Banner tone="info">
          Dokumen telah dipindahkan ke sampah.{" "}
          <Link
            href={`/w/${workspaceId}`}
            className="font-medium underline underline-offset-2"
          >
            Kembali ke workspace
          </Link>
        </Banner>
      ) : lock.holder === "other" ? (
        <Banner tone="info">
          {lock.name ? `${lock.name} sedang mengedit dokumen ini.` : "Anggota lain sedang mengedit dokumen ini."}
        </Banner>
      ) : lock.holder === "none" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Baca saja — klik Edit untuk mengubah dokumen.
          </p>
          <button
            type="button"
            className="rounded-md bg-[var(--hard-hat)] px-3 py-1.5 text-sm font-medium text-foreground hover:opacity-90"
            onClick={() => void acquire()}
          >
            Edit
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          {autosave.status === "saving" ? (
            <p className="text-sm text-muted-foreground">Menyimpan…</p>
          ) : (
            <p className="text-sm text-muted-foreground">Tersimpan.</p>
          )}
          <button
            type="button"
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            onClick={() => void release()}
          >
            Selesai
          </button>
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
  );
}
