"use client";

import CodeBlock from "@tiptap/extension-code-block";
import type { NodeViewProps } from "@tiptap/react";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";

type MermaidApi = (typeof import("mermaid"))["default"];

// mermaid is heavy (~1 MB) and pulls chart deps with it: load it lazily on
// the first diagram render so plain documents never pay for it.
let mermaidPromise: Promise<MermaidApi> | null = null;

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => {
      mod.default.initialize({ startOnLoad: false, theme: "neutral" });
      return mod.default;
    });
  }
  return mermaidPromise;
}

// mermaid.render needs a DOM-unique id per call; a module counter is enough
// inside one page.
let renderSeq = 0;

/**
 * Node view for fenced code blocks (spec decision 2): `mermaid` blocks are
 * always shown as a rendered diagram — click it (or the chip) to flip to
 * the editable code; an invalid diagram shows the error inside the block.
 * Non-mermaid code blocks render as a plain editable code area.
 */
function MermaidNodeView({ node }: NodeViewProps) {
  const code = node.textContent;
  const isMermaid = node.attrs.language === "mermaid";
  const [mode, setMode] = useState<"diagram" | "code">("diagram");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    if (!isMermaid || mode !== "diagram") return;
    const gen = ++generation.current;
    loadMermaid()
      .then((mermaid) => mermaid.render(`mmd-${++renderSeq}`, code))
      .then(({ svg }) => {
        if (gen !== generation.current) return;
        setSvg(svg);
        setError(null);
      })
      .catch((err: unknown) => {
        if (gen !== generation.current) return;
        setSvg(null);
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      generation.current++;
    };
  }, [code, isMermaid, mode]);

  return (
    <NodeViewWrapper
      className="my-4 overflow-hidden rounded-lg border border-border bg-white"
      data-language={node.attrs.language}
    >
      {isMermaid && (
        <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3 py-1.5">
          <span className="type-label text-muted-foreground">mermaid</span>
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setMode(mode === "diagram" ? "code" : "diagram")}
          >
            {mode === "diagram" ? "Edit kode" : "Lihat diagram"}
          </button>
        </div>
      )}

      {isMermaid && mode === "diagram" && (
        <div
          className="mermaid-view flex justify-center overflow-x-auto p-4"
          role="button"
          tabIndex={0}
          onClick={() => setMode("code")}
          onKeyDown={(e) => {
            if (e.key === "Enter") setMode("code");
          }}
        >
          {error ? (
            <pre className="text-left font-mono text-xs whitespace-pre-wrap text-red-600">
              {error}
            </pre>
          ) : svg ? (
            <div className="[&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <span className="text-xs text-muted-foreground">Mermaid…</span>
          )}
        </div>
      )}
      {/* The content DOM must always exist — ProseMirror renders the node's
          text into the wrapper when no contentDOM is claimed. Hidden while
          the diagram is shown, visible (editable) in code mode. */}
      <NodeViewContent
        className={`px-3 py-2.5 font-mono text-sm whitespace-pre-wrap ${
          isMermaid && mode === "diagram" ? "hidden" : ""
        }`}
      >
        <code className={node.attrs.language} />
      </NodeViewContent>
    </NodeViewWrapper>
  );
}

/**
 * Replaces StarterKit's plain code block (configure `codeBlock: false`) so
 * every fenced block flows through the branch above; serialization stays a
 * standard code fence — mermaid blocks are stored as raw fenced code
 * (spec decision 15).
 */
export const MermaidBlock = CodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(MermaidNodeView);
  },
});
