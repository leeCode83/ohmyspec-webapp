"use client";

import { Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  downloadImportedOriginal,
  markdownBlob,
  markdownFileName,
  originalFileName,
} from "@/lib/documents/download";
import { deleteDocument, renameDocument } from "@/lib/documents/mutations";
import { createBrowserClient } from "@/lib/supabase/browser";

/**
 * Rename + delete controls for the document page (spec §4 row /d/[id]),
 * plus the original-file download for imported documents (import spec §2).
 * Pattern copied from RenameWorkspaceForm: inline form with an outline
 * save button, and a destructive ConfirmDialog. Mutations and the download
 * seam already return toUserMessage-mapped text, so failures render
 * `result.message` inline — no toasts (the app has no toaster).
 */
export function DocumentActions({
  id,
  title,
  source,
  contentMd,
  storagePath,
}: {
  id: string;
  title: string;
  /** Row provenance (editor M2): native documents get the "Unduh .md" control. */
  source?: "native" | "imported";
  /** The document's current markdown body, for the native download. */
  contentMd?: string;
  /** Storage path of the imported original; when set, an original download control is shown. */
  storagePath?: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(title);
  const [renaming, setRenaming] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === "") return; // empty submit is a no-op
    setError(null);
    setRenaming(true);
    const result = await renameDocument(createBrowserClient(), {
      id,
      title: name,
    });
    setRenaming(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.refresh(); // re-render the server page with the new title
  }

  /**
   * Downloads the untouched original through the storage-backed seam and
   * hands the blob to the browser as a one-shot <a download> click.
   */
  async function handleDownload() {
    if (!storagePath) return;
    setError(null);
    setDownloading(true);
    const result = await downloadImportedOriginal(
      createBrowserClient(),
      storagePath,
    );
    setDownloading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = originalFileName(storagePath);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  /**
   * Downloads the native document's markdown as a .md file (editor M2
   * decision 14): same one-shot anchor click as the original download, but
   * the body is already client-side — no storage round-trip.
   */
  function handleDownloadMd() {
    if (contentMd === undefined) return;
    setError(null);
    const url = URL.createObjectURL(markdownBlob(contentMd));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = markdownFileName(title);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-2">
      {source === "native" && (
        <div>
          <Button type="button" variant="outline" onClick={handleDownloadMd}>
            <Download aria-hidden />
            Unduh .md
          </Button>
        </div>
      )}
      {storagePath && (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={downloading}
            onClick={handleDownload}
          >
            <Download aria-hidden />
            {downloading ? "Mengunduh…" : "Unduh"}
          </Button>
        </div>
      )}
      <form onSubmit={handleRename} className="flex items-center gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Judul dokumen"
          required
        />
        <Button
          type="submit"
          variant="outline"
          disabled={renaming || name.trim() === "" || name.trim() === title}
        >
          {renaming ? "Menyimpan…" : "Ganti judul"}
        </Button>
      </form>
      <ConfirmDialog
        trigger={<Button variant="destructive">Hapus dokumen</Button>}
        title="Hapus dokumen ini?"
        description="Dokumen dipindahkan ke Sampah workspace dan dapat dipulihkan oleh anggota. Penghapusan permanen hanya dapat dilakukan Owner melalui segmen Sampah."
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          setError(null);
          const result = await deleteDocument(createBrowserClient(), id);
          if (!result.ok) {
            setError(result.message);
            return result.message; // keep the dialog open on failure
          }
          router.push("/dashboard");
          return null;
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
