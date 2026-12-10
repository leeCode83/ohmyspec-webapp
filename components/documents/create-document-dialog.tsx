"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDocument } from "@/lib/documents/mutations";
import type { DocumentType } from "@/lib/documents/queries";
import { TEMPLATE_MARKDOWN } from "@/lib/documents/templates";
import { createBrowserClient } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Type options mirror the documents.type CHECK (spec §4, Indonesian labels). */
const DOCUMENT_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: "spec", label: "Spesifikasi" },
  { value: "urs", label: "URS" },
  { value: "plan", label: "Rencana" },
  { value: "tasks", label: "Tugas" },
  { value: "diagram", label: "Diagram" },
  { value: "blank", label: "Dokumen kosong" },
];

/** Native select field styled after the Input component. */
const selectClassName =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";

/** The landing's hard-hat press recipe — one primary action per screen. */
const primaryTriggerClassName =
  "bg-[var(--hard-hat)] text-[var(--graphite)] shadow-[3px_3px_0_var(--graphite)] hover:bg-[var(--hard-hat)]/90 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none";

/**
 * "Create document" dialog (dashboard shell spec §4 + editor M2 decisions
 * 12/13): optional workspace picker (hidden entirely when `workspaceId`
 * locks it, e.g. on /w/[id]), a grid of the six template types above the
 * title field (the picked skeleton seeds content_md), then the title →
 * createDocument → push the new /d/[id]. Trigger is variant-configurable:
 * primary (hard-hat) or outline.
 */
export function CreateDocumentDialog({
  workspaceId,
  workspaces,
  variant = "outline",
  trigger,
}: {
  /** Locks the workspace; the picker is not rendered at all. */
  workspaceId?: string;
  /** Picker options, used when workspaceId is absent. */
  workspaces?: Array<{ id: string; name: string }>;
  /** Trigger recipe: primary = landing hard-hat, outline = Button outline. */
  variant?: "primary" | "outline";
  /** Swaps the default trigger button (e.g. the empty-state CTA). */
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(
    workspaces?.[0]?.id ?? "",
  );
  const [title, setTitle] = useState("");
  const [type, setType] = useState<DocumentType>("spec");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const supabase = createBrowserClient();
    const result = await createDocument(supabase, {
      workspaceId: workspaceId ?? selectedWorkspaceId,
      title,
      type,
      contentMd: TEMPLATE_MARKDOWN[type],
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setOpen(false);
    setTitle("");
    router.push(`/d/${result.id}`);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            variant={variant === "primary" ? "default" : "outline"}
            className={variant === "primary" ? primaryTriggerClassName : undefined}
          >
            Dokumen baru
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dokumen baru</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleCreate} className="space-y-4">
          {workspaceId === undefined && (
            <div className="space-y-2">
              <Label htmlFor="new-document-workspace">Workspace</Label>
              <select
                id="new-document-workspace"
                className={selectClassName}
                value={selectedWorkspaceId}
                onChange={(e) => setSelectedWorkspaceId(e.target.value)}
                required
              >
                {(workspaces ?? []).map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="new-document-type">Template</Label>
            <div
              id="new-document-type"
              role="radiogroup"
              aria-label="Template dokumen"
              className="grid grid-cols-3 gap-2"
            >
              {DOCUMENT_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={type === option.value}
                  onClick={() => setType(option.value)}
                  className={`rounded-lg border px-2 py-2 text-sm transition-colors ${
                    type === option.value
                      ? "border-ring bg-secondary font-medium"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-document-title">Judul</Label>
            <Input
              id="new-document-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={60}
            />
          </div>
          {error && (
            <div role="alert">
              <p className="text-sm text-red-600">{error}</p>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Membuat…" : "Buat"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
