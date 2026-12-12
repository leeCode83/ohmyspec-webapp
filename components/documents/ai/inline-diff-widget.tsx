"use client";

import { Check, Loader2, Square, X } from "lucide-react";
import { useEffect } from "react";
import { AiRedlineDiff } from "@/components/documents/ai/ai-redline-diff";
import { Button } from "@/components/ui/button";

/**
 * Inline AI rewrite comparison card anchored above the editor while
 * streaming or reviewing a CodeMirror selection replacement.
 */
export function InlineDiffWidget({
  actionLabel,
  originalText,
  proposedText,
  streaming,
  error,
  onStop,
  onAccept,
  onReject,
}: {
  actionLabel: string;
  originalText: string;
  proposedText: string;
  streaming: boolean;
  error: string | null;
  onStop: () => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onReject();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onReject]);

  return (
    <div className="space-y-2 rounded-[var(--radius)] border border-[var(--cobalt)] bg-background p-3 shadow-md">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="type-label text-primary">Aksi Inline: {actionLabel}</span>
          {streaming && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
        </div>
        <div className="flex items-center gap-1.5">
          {streaming ? (
            <Button type="button" size="xs" variant="outline" onClick={onStop}>
              <Square className="h-3 w-3" />
              Stop
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="xs"
                disabled={!proposedText.trim() || Boolean(error)}
                className="bg-[var(--hard-hat)] text-foreground hover:opacity-90"
                onClick={onAccept}
              >
                <Check className="h-3.5 w-3.5" />
                Terima
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={onReject}>
                <X className="h-3.5 w-3.5" />
                Tolak
              </Button>
            </>
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        <AiRedlineDiff
          original={originalText}
          proposed={proposedText}
          allowExpand={false}
          maxPreviewLines={12}
        />
      )}
    </div>
  );
}
