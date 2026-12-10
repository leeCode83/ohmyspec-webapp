import type { ReactNode } from "react";

/**
 * Inline state banner for the editor (conflict, network, lock, trash
 * notices). The app has no toaster/Banner primitive — this is the shared
 * shape of the existing role="alert" convention with an optional action.
 */
export function Banner({
  tone,
  action,
  children,
}: {
  tone: "error" | "info";
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={
        tone === "error"
          ? "flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600"
          : "flex items-center justify-between gap-3 rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
      }
    >
      <span>{children}</span>
      {action && (
        <button
          type="button"
          className="shrink-0 font-medium underline underline-offset-2"
          onClick={action.onClick}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
