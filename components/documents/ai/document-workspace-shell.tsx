"use client";

import type { EditorView } from "@codemirror/view";
import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createAiSelectionTooltipExtension,
  type InlineSelectionTrigger,
} from "@/components/documents/editor/codemirror-ai-tooltip";
import { DocumentEditor } from "@/components/documents/editor/document-editor";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  getSharedEmbedderBridge,
  type EmbedderStatus,
} from "@/lib/ai/embedder-bridge";
import { INLINE_ACTIONS, streamInlineRewrite } from "@/lib/ai/inline-actions";
import { backfillWorkspaceIndex, syncDocumentChunks } from "@/lib/ai/rag-sync";
import type { DocumentApplyController } from "@/lib/ai/safe-apply";
import { createBrowserClient } from "@/lib/supabase/browser";
import { AiSidePanel } from "./ai-side-panel";
import { InlineDiffWidget } from "./inline-diff-widget";
import { ReadSelectionPill } from "./read-selection-pill";

const RAG_DEBOUNCE_MS = 2500;

/**
 * Coordinates the `/d/[id]` split layout: left document column (centered when
 * the AI panel is closed) + right collapsible `AiSidePanel` (`~400px` on desktop,
 * `Sheet` drawer on mobile), plus lazy local RAG warmup, autosave sync, and backfill.
 */
export function DocumentWorkspaceShell({
  documentId,
  workspaceId,
  isEditable,
  initialContentMd,
  initialVersion,
  initialLockedBy,
  headerSlot,
  actionsSlot,
  readOnlyBodySlot,
}: {
  documentId: string;
  workspaceId: string;
  isEditable: boolean;
  initialContentMd: string;
  initialVersion: number;
  initialLockedBy: string | null;
  headerSlot: React.ReactNode;
  actionsSlot: React.ReactNode;
  readOnlyBodySlot?: React.ReactNode;
}) {
  const client = useMemo(() => createBrowserClient(), []);
  const embedder = useMemo(() => getSharedEmbedderBridge(), []);
  const [panelOpen, setPanelOpen] = useState(false);
  const [forceOnboarding, setForceOnboarding] = useState(false);
  const [embedderStatus, setEmbedderStatus] = useState<EmbedderStatus>(
    embedder.getStatus(),
  );
  const [backfillProgress, setBackfillProgress] = useState<string | null>(null);
  const [baselineMarkdown, setBaselineMarkdown] = useState(initialContentMd);
  const [quotedText, setQuotedText] = useState<string | null>(null);
  const [inlineState, setInlineState] = useState<{
    from: number;
    to: number;
    actionLabel: string;
    originalText: string;
    proposedText: string;
    streaming: boolean;
    error: string | null;
  } | null>(null);

  const [inlineAbort, setInlineAbort] = useState<AbortController | null>(null);
  const controllerRef = useRef<DocumentApplyController | null>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backfilledRef = useRef(false);

  useEffect(() => {
    const unsub = embedder.subscribe(setEmbedderStatus);
    void embedder.warmup().catch(() => {});
    return () => {
      unsub();
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [embedder]);

  const activeQuote = quotedText;
  const clearQuote = useCallback(() => {
    setQuotedText(null);
  }, []);

  const handleAskAssistant = useCallback((text: string) => {
    setQuotedText(text);
    setPanelOpen(true);
  }, []);

  const handleTriggerInline = useCallback(
    async (trigger: InlineSelectionTrigger) => {
      inlineAbort?.abort();
      const abort = new AbortController();
      setInlineAbort(abort);

      const label =
        INLINE_ACTIONS.find((a) => a.id === trigger.action)?.label ?? trigger.action;

      setInlineState({
        from: trigger.from,
        to: trigger.to,
        actionLabel: label,
        originalText: trigger.selectedText,
        proposedText: "",
        streaming: true,
        error: null,
      });

      const res = await streamInlineRewrite({
        client,
        workspaceId,
        documentId,
        action: trigger.action,
        selectedText: trigger.selectedText,
        signal: abort.signal,
        onChunk: (accumulated) => {
          setInlineState((prev) =>
            prev ? { ...prev, proposedText: accumulated } : null,
          );
        },
      });

      if (!res.ok) {
        if (res.code === "NO_API_KEY") {
          setInlineState(null);
          setForceOnboarding(true);
          setPanelOpen(true);
          return;
        }
        setInlineState((prev) =>
          prev ? { ...prev, streaming: false, error: res.message } : null,
        );
        return;
      }

      setInlineState((prev) =>
        prev ? { ...prev, streaming: false, proposedText: res.text } : null,
      );
    },
    [client, workspaceId, documentId, inlineAbort],
  );

  const rawExtensions = useMemo(
    () => [
      createAiSelectionTooltipExtension({
        onTriggerAction: (payload) => void handleTriggerInline(payload),
        onAskAssistant: handleAskAssistant,
      }),
    ],
    [handleTriggerInline, handleAskAssistant],
  );

  const runBackfill = useCallback(async () => {
    setBackfillProgress("Memeriksa indeks…");
    await backfillWorkspaceIndex({
      client,
      embedder,
      workspaceId,
      onProgress: (done, total) => {
        setBackfillProgress(`Mengindeks ${done}/${total} dokumen…`);
      },
    });
    setBackfillProgress(null);
  }, [client, embedder, workspaceId]);

  useEffect(() => {
    if (panelOpen && !backfilledRef.current) {
      backfilledRef.current = true;
      void runBackfill();
    }
  }, [panelOpen, runBackfill]);

  const handleDocumentSaved = useCallback(
    (contentMd: string) => {
      setBaselineMarkdown(contentMd);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void syncDocumentChunks({
          client,
          embedder,
          documentId,
          workspaceId,
          contentMd,
        });
      }, RAG_DEBOUNCE_MS);
    },
    [client, embedder, documentId, workspaceId],
  );

  const sidePanelNode = (
    <AiSidePanel
      workspaceId={workspaceId}
      documentId={documentId}
      isEditable={isEditable}
      baselineMarkdown={baselineMarkdown}
      embedder={embedder}
      embedderStatus={embedderStatus}
      backfillProgress={backfillProgress}
      onReindexWorkspace={() => void runBackfill()}
      getApplyController={() => controllerRef.current}
      onDocumentSynced={(md) => setBaselineMarkdown(md)}
      quotedText={activeQuote}
      onClearQuote={clearQuote}
      onClose={() => setPanelOpen(false)}
      forceOnboarding={forceOnboarding}
    />
  );

  return (
    <div className="flex min-h-dvh">
      <div className="min-w-0 flex-1">
        <div className="mx-auto max-w-3xl space-y-6 p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">{headerSlot}</div>
            <Button
              type="button"
              variant={panelOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setPanelOpen((v) => !v)}
              className="shrink-0"
            >
              <Sparkles className="h-4 w-4 text-primary" />
              Asisten AI
            </Button>
          </div>

          {actionsSlot}

          {inlineState && (
            <InlineDiffWidget
              actionLabel={inlineState.actionLabel}
              originalText={inlineState.originalText}
              proposedText={inlineState.proposedText}
              streaming={inlineState.streaming}
              error={inlineState.error}
              onStop={() => inlineAbort?.abort()}
              onAccept={() => {
                const view = editorViewRef.current;
                if (view) {
                  view.dispatch({
                    changes: {
                      from: inlineState.from,
                      to: inlineState.to,
                      insert: inlineState.proposedText,
                    },
                  });
                }
                setInlineState(null);
              }}
              onReject={() => {
                inlineAbort?.abort();
                setInlineState(null);
              }}
            />
          )}

          <div ref={previewContainerRef}>
            {readOnlyBodySlot ?? (
              <DocumentEditor
                documentId={documentId}
                workspaceId={workspaceId}
                initialContentMd={initialContentMd}
                initialVersion={initialVersion}
                initialLockedBy={initialLockedBy}
                onControllerReady={(ctrl) => {
                  controllerRef.current = ctrl;
                }}
                onSaved={(md) => handleDocumentSaved(md)}
                onEditorViewReady={(view) => {
                  editorViewRef.current = view;
                }}
                rawExtensions={rawExtensions}
              />
            )}
          </div>

          <ReadSelectionPill
            containerRef={previewContainerRef}
            onAskAssistant={handleAskAssistant}
          />
        </div>
      </div>

      {/* Desktop fixed ~400px split panel */}
      {panelOpen && (
        <aside className="sticky top-0 hidden h-dvh w-[400px] shrink-0 border-l border-border lg:block">
          {sidePanelNode}
        </aside>
      )}

      {/* Mobile responsive Sheet drawer */}
      <div className="lg:hidden">
        <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
          <SheetContent className="p-0">
            <SheetTitle className="sr-only">Asisten AI</SheetTitle>
            {sidePanelNode}
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}
