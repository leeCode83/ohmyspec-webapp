"use client";

import { Quote, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Compact Blueprint quoted excerpt card shown above the chat input
 * (and inside persisted user messages) for Annotate-to-Chat.
 */
export function AiQuotedBubble({
  text,
  onDismiss,
}: {
  text: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius)] border-l-2 border-[var(--cobalt)] bg-[var(--sheet-sunk)] px-2.5 py-2 text-xs">
      <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cobalt)]" />
      <p className="line-clamp-3 flex-1 whitespace-pre-wrap text-foreground">
        {text}
      </p>
      {onDismiss && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Hapus kutipan"
          onClick={onDismiss}
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </div>
  );
}
