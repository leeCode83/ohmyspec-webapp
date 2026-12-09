"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

/**
 * PDF.js worker + asset URLs, resolved from the installed pdfjs-dist (the
 * exact version react-pdf requires). react-pdf README: GlobalWorkerOptions
 * must be configured in the same module that renders the components — this
 * is the only react-pdf render site, so it is unconditional here. The value
 * is compatible with the one lib/documents/extract-doc.ts sets from the
 * legacy build (same pdfjs-dist package, guarded to only-if-unset there).
 */
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/**
 * Document options must be a stable reference (react-pdf README: object
 * props are compared by identity and a fresh object per render reloads the
 * document), hence module scope instead of inside the component. The asset
 * dirs are copied into public/pdfjs/ (from node_modules/pdfjs-dist) because
 * Turbopack cannot resolve directory specifiers through new URL() — plain
 * absolute paths are the bundler-proof form.
 */
const docOptions = {
  cMapUrl: "/pdfjs/cmaps/",
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
};

/** Page width cap so wide containers never stretch pages absurdly. */
const MAX_PAGE_WIDTH = 900;
/** Fallback when the container cannot be measured (0-width on first paint). */
const FALLBACK_PAGE_WIDTH = 800;

/**
 * Preview of a PDF document in its original form (import spec §Preview
 * sequence): every page is rendered by PDF.js through react-pdf, so the
 * original formatting, fonts and images are preserved exactly. Pages are
 * laid out in continuous scroll — no pager — each inside a white paper
 * card; the wrapper stays transparent so the app's grid background shows
 * around the pages. Text layers are imported (TextLayer.css) to keep the
 * text selectable. Page width comes from a one-time container measurement
 * on mount, capped at 900px (falling back to 800px when the container is
 * unmeasurable). Document load errors render inline per spec; general
 * error UI belongs to the parent, not this component.
 * @param props.bytes Raw bytes of the PDF document to render.
 * @returns Vertically stacked white page cards rendered in original form.
 */
export function PdfOriginalPreview({ bytes }: { bytes: Uint8Array }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(FALLBACK_PAGE_WIDTH);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);

  useEffect(() => {
    const width = containerRef.current?.getBoundingClientRect().width ?? 0;
    setPageWidth(
      width > 0 ? Math.min(Math.round(width), MAX_PAGE_WIDTH) : FALLBACK_PAGE_WIDTH,
    );
  }, []);

  if (loadError) {
    return (
      <p role="alert" className="text-sm text-red-600">
        Dokumen PDF tidak dapat ditampilkan. Gunakan tombol Unduh.
      </p>
    );
  }

  return (
    <div ref={containerRef}>
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Memuat halaman…</p>}
      >
        <Document
          file={{ data: bytes }}
          options={docOptions}
          className="flex flex-col items-center gap-4"
          loading={
            <p className="text-sm text-muted-foreground">Memuat dokumen…</p>
          }
          onLoadSuccess={(pdf) => setNumPages(pdf.numPages)}
          onLoadError={setLoadError}
        >
          {numPages === null
            ? null
            : Array.from({ length: numPages }, (_, index) => (
                <div
                  key={index + 1}
                  className="mx-auto overflow-hidden rounded-[var(--radius)] bg-white shadow-sm"
                >
                  <Page pageNumber={index + 1} width={pageWidth} />
                </div>
              ))}
        </Document>
      </Suspense>
    </div>
  );
}
