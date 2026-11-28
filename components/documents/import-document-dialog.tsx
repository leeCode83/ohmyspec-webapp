"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { DocumentType } from "@/lib/documents/queries";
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

/**
 * "Import document" dialog (import spec §Import sequence): a click/drag
 * dropzone feeds the file to the import seam, which owns every validation
 * (size, extension, magic bytes, extraction, caps) and returns user-ready
 * messages rendered as-is. The seam pulls mammoth/pdfjs/SheetJS, so it is
 * dynamically imported inside the handlers — never at module scope — to keep
 * the /w/[id] initial bundle lean. On success the dialog closes and the
 * workspace list refreshes in place (no navigation).
 * @param props.workspaceId The workspace the document is imported into.
 * @returns The outline "Impor" trigger with its controlled dialog.
 */
export function ImportDocumentDialog({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<DocumentType>("spec");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /** Shared file entry point (picker or drop): prefill the title from the name. */
  async function handleFileChosen(chosen: File | undefined) {
    if (!chosen) return;
    setFile(chosen);
    const { titleFromFileName } = await import("@/lib/documents/import");
    setTitle(titleFromFileName(chosen.name));
  }

  async function handleImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    setPending(true);
    const supabase = createBrowserClient();
    const { importDocument } = await import("@/lib/documents/import");
    const result = await importDocument(supabase, file, {
      workspaceId,
      documentId: crypto.randomUUID(),
      type,
      title,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setOpen(false);
    setFile(null);
    setTitle("");
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Upload aria-hidden />
          Impor
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Impor dokumen</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleImport} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="import-document-file">Berkas</Label>
            <input
              ref={inputRef}
              id="import-document-file"
              type="file"
              accept=".md,.docx,.pdf,.xlsx,.csv"
              className="sr-only"
              onChange={(e) => {
                handleFileChosen(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                handleFileChosen(e.dataTransfer.files[0]);
              }}
              className={`cursor-pointer rounded-[var(--radius)] border-dashed border-2 p-4 text-center text-sm ${
                dragging ? "border-primary bg-secondary/50" : ""
              }`}
            >
              <p>{file ? file.name : "Klik atau seret berkas ke sini"}</p>
              <p className="text-xs text-muted-foreground">
                Format: .md, .docx, .pdf, .xlsx, .csv (maks 10 MB)
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="import-document-title">Judul</Label>
            <Input
              id="import-document-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={60}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="import-document-type">Jenis</Label>
            <select
              id="import-document-type"
              className={selectClassName}
              value={type}
              onChange={(e) => setType(e.target.value as DocumentType)}
            >
              {DOCUMENT_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          {error && (
            <div role="alert">
              <p className="text-sm text-red-600">{error}</p>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending || !file}>
              {pending ? "Mengimpor…" : "Impor"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
