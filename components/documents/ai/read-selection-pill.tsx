"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Floating **Tanya asisten** pill shown above non-empty text selections
 * inside Read-mode document previews (TipTap Preview & imported files).
 */
export function ReadSelectionPill({
  containerRef,
  onAskAssistant,
}: {
  containerRef: React.RefObject<HTMLElement | null>;
  onAskAssistant: (selectedText: string) => void;
}) {
  const [pill, setPill] = useState<{ text: string; top: number; left: number } | null>(
    null,
  );

  useEffect(() => {
    const updateSelection = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPill(null);
        return;
      }

      const text = sel.toString().trim();
      if (!text) {
        setPill(null);
        return;
      }

      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setPill(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setPill(null);
        return;
      }

      setPill({
        text,
        top: Math.max(8, rect.top - 40),
        left: Math.max(8, rect.left),
      });
    };

    document.addEventListener("mouseup", updateSelection);
    document.addEventListener("keyup", updateSelection);
    return () => {
      document.removeEventListener("mouseup", updateSelection);
      document.removeEventListener("keyup", updateSelection);
    };
  }, [containerRef]);

  if (!pill) return null;

  return (
    <div
      style={{ top: pill.top, left: pill.left }}
      className="fixed z-40"
    >
      <Button
        type="button"
        size="xs"
        className="bg-[var(--cobalt)] text-white shadow-md hover:opacity-90"
        onMouseDown={(e) => {
          e.preventDefault();
          onAskAssistant(pill.text);
          window.getSelection()?.removeAllRanges();
          setPill(null);
        }}
      >
        <Sparkles className="h-3.5 w-3.5" />
        Tanya asisten
      </Button>
    </div>
  );
}
