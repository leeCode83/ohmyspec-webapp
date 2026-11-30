"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Native Word preview (import spec, docx branch): renders the uploaded .docx
 * in its original form via docx-preview — real page geometry (size, margins,
 * headers/footers, footnotes) plus embedded images and fonts — read-only.
 * docx-preview (and its jszip dependency) is dynamically imported inside the
 * render effect, never at module scope, to keep the /w/[id] initial bundle
 * lean. The wrapper is a white sheet card so the docx pages read as paper;
 * pages have a fixed ~21 cm width that can exceed narrow screens, hence
 * overflow-x-auto while height flows naturally (no inner scrollbar).
 * @param props.bytes The .docx file bytes to render.
 * @returns The white sheet card with the rendered Word pages, or an error
 * message pointing to the download fallback.
 */
export function DocxOriginalPreview({ bytes }: { bytes: Uint8Array }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(false);
    container.innerHTML = "";

    (async () => {
      try {
        const docx = await import("docx-preview");
        if (cancelled) return;
        await docx.renderAsync(bytes, container, undefined, {
          breakPages: true,
          useBase64URL: true,
        });
        if (cancelled) return;
        // docx-preview paints its wrapper gray (viewer chrome); the locked
        // ruling is white paper, and inline is the only override it cannot
        // out-cascade (its injected stylesheet loads after Tailwind's).
        const sheet = container.querySelector<HTMLElement>(".docx-wrapper");
        sheet?.style.setProperty("background", "#fff");
        setLoading(false);
      } catch {
        if (cancelled) return;
        container.innerHTML = "";
        setError(true);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      container.innerHTML = "";
    };
  }, [bytes]);

  return (
    <div className="mx-auto overflow-x-auto rounded-[var(--radius)] bg-white shadow-sm">
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          Dokumen Word tidak dapat ditampilkan. Gunakan tombol Unduh.
        </p>
      ) : (
        <>
          {loading && (
            <p className="text-sm text-muted-foreground">Memuat dokumen…</p>
          )}
          <div ref={containerRef} />
        </>
      )}
    </div>
  );
}
