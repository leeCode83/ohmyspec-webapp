"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { downloadImportedOriginal } from "@/lib/documents/download";
import { createBrowserClient } from "@/lib/supabase/browser";

/** The PDF sheet renderer (react-pdf) is browser-only and heavy — split out. */
const PdfOriginalPreview = dynamic(
  () => import("@/components/documents/pdf-original-preview").then((m) => m.PdfOriginalPreview),
  { ssr: false },
);

/** The DOCX sheet renderer (docx-preview) is browser-only and heavy — split out. */
const DocxOriginalPreview = dynamic(
  () => import("@/components/documents/docx-original-preview").then((m) => m.DocxOriginalPreview),
  { ssr: false },
);

/**
 * Original-file preview for imported PDF/DOCX documents (original-file
 * preview plan): fetches the untouched original bytes from Storage through
 * the same RLS-authorized path as the download button, then hands them to
 * the format's sheet renderer — the document appears exactly as authored
 * (locked ruling: no extraction fallback; on failure show the mapped error
 * plus the download hint). Each renderer is dynamically imported so
 * react-pdf/docx-preview never reach this route's initial bundle.
 * @param props.storagePath The imported row's storage_path (original bytes).
 * @param props.fileType "pdf" or "docx" — picks the renderer.
 * @returns The white-paper sheet preview, a loading line, or the error alert.
 */
export function OriginalFilePreview({
  storagePath,
  fileType,
}: {
  /** The imported row's storage_path (original bytes). */
  storagePath: string;
  /** "pdf" or "docx" — picks the renderer. */
  fileType: "pdf" | "docx";
}) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await downloadImportedOriginal(createBrowserClient(), storagePath);
      if (cancelled) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setBytes(new Uint8Array(await result.blob.arrayBuffer()));
    })();
    return () => {
      cancelled = true;
    };
  }, [storagePath]);

  if (error) {
    return (
      <div role="alert" className="space-y-1">
        <p className="text-sm text-red-600">{error}</p>
        <p className="text-sm text-muted-foreground">
          Gunakan tombol Unduh untuk mengambil berkas aslinya.
        </p>
      </div>
    );
  }
  if (!bytes) {
    return <p className="text-sm text-muted-foreground">Memuat dokumen asli…</p>;
  }
  return fileType === "pdf" ? (
    <PdfOriginalPreview bytes={bytes} />
  ) : (
    <DocxOriginalPreview bytes={bytes} />
  );
}
