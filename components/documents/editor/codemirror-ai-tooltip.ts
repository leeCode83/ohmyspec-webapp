import type { Extension } from "@codemirror/state";
import { showTooltip, type EditorView, type Tooltip } from "@codemirror/view";
import { INLINE_ACTIONS, type InlineActionId } from "@/lib/ai/inline-actions";

/** Selection payload passed when an inline quick action is triggered. */
export interface InlineSelectionTrigger {
  from: number;
  to: number;
  selectedText: string;
  action: InlineActionId;
}

/**
 * Creates a CodeMirror 6 `showTooltip` extension displaying the five PRD
 * quick actions plus **Tanya asisten** above non-empty selections in Edit mode.
 */
export function createAiSelectionTooltipExtension(callbacks: {
  onTriggerAction: (payload: InlineSelectionTrigger) => void;
  onAskAssistant: (selectedText: string) => void;
}): Extension {
  return showTooltip.compute(["selection"], (state): Tooltip | null => {
    const range = state.selection.main;
    if (range.empty) return null;

    const selectedText = state.sliceDoc(range.from, range.to);
    if (selectedText.trim().length === 0) return null;

    return {
      pos: range.from,
      above: true,
      strictSide: true,
      create: (view: EditorView) => {
        const dom = document.createElement("div");
        dom.className =
          "z-40 flex flex-wrap items-center gap-1 rounded-[var(--radius)] border border-border bg-background p-1 shadow-md";

        for (const item of INLINE_ACTIONS) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = item.label;
          btn.className =
            "rounded px-2 py-1 text-xs font-medium text-foreground hover:bg-muted";
          btn.addEventListener("mousedown", (e) => {
            e.preventDefault();
            callbacks.onTriggerAction({
              from: range.from,
              to: range.to,
              selectedText,
              action: item.id,
            });
          });
          dom.appendChild(btn);
        }

        const askBtn = document.createElement("button");
        askBtn.type = "button";
        askBtn.textContent = "Tanya asisten";
        askBtn.className =
          "rounded bg-[var(--cobalt)] px-2 py-1 text-xs font-medium text-white hover:opacity-90";
        askBtn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          callbacks.onAskAssistant(selectedText);
          view.focus();
        });
        dom.appendChild(askBtn);

        return { dom };
      },
    };
  });
}
