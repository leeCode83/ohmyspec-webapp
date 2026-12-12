"use client";

import { markdown } from "@codemirror/lang-markdown";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo } from "react";

/**
 * Raw markdown viewer/editor backed by CodeMirror 6 with markdown syntax
 * highlighting, line numbers, word wrap, and a light theme matching the
 * document surface. Runs read-only when `editable` is false.
 */
export function RawMarkdownEditor({
  value,
  editable,
  onChange,
  extraExtensions,
  onViewReady,
}: {
  value: string;
  editable: boolean;
  onChange?: (value: string) => void;
  extraExtensions?: Extension[];
  onViewReady?: (view: EditorView | null) => void;
}) {
  const extensions = useMemo(
    () => [markdown(), EditorView.lineWrapping, ...(extraExtensions ?? [])],
    [extraExtensions],
  );

  return (
    <div
      data-testid="raw-markdown-editor"
      className="min-h-[50vh] overflow-hidden rounded-lg border border-border bg-white text-sm"
    >
      <CodeMirror
        value={value}
        minHeight="50vh"
        theme="light"
        editable={editable}
        readOnly={!editable}
        extensions={extensions}
        basicSetup={{
          lineNumbers: true,
          foldGutter: false,
          highlightActiveLine: editable,
          highlightActiveLineGutter: editable,
        }}
        onChange={onChange}
        onCreateEditor={(view) => onViewReady?.(view)}
      />
    </div>
  );
}
