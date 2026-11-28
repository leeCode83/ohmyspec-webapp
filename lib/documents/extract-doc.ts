import mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

// The browser build requires an explicit worker URL (Node/vitest falls back
// to its in-process worker and must stay untouched). The `new URL(dep, import.meta.url)`
// form is how bundlers emit the worker file as a static asset.
if (typeof window !== "undefined" && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
}

/**
 * Convert .docx bytes to markdown: mammoth HTML → turndown+gfm; images
 * dropped, never base64-embedded (spec §Extraction contracts row 2).
 * @param bytes Raw .docx file contents.
 * @returns Markdown document.
 */
export async function extractDocx(bytes: Uint8Array): Promise<string> {
  const { value: html } = await mammoth.convertToHtml({
    // The runtime determines which key mammoth reads: the Node build reads
    // `buffer`, the browser build (browser-field remap) reads `arrayBuffer`
    // and ignores everything else. Send both so the seam works in vitest
    // and in the import dialog. bytes.slice() copies, so the caller's
    // array is never shared or mutated.
    arrayBuffer: bytes.slice().buffer,
    buffer: Buffer.from(bytes),
  });

  const turndownService = new TurndownService({ headingStyle: "atx" });
  turndownService.use(gfm);

  // Mammoth emits <p> inside <td>; without flattening, GFM rows contain raw
  // newlines and the table breaks. GFM's own cell rule is what adds the pipe
  // framing, so overriding it must flatten the content AND reproduce the
  // `| ` / ` |` delimiters (mirrors gfm's cell(): first cell gets "| ",
  // every cell ends with " |").
  turndownService.addRule("tableCellFlat", {
    filter: ["td", "th"],
    replacement: (content: string, node: Node) => {
      const flat = content.replace(/\s*\n+\s*/g, " ").trim();
      const parent = node.parentNode;
      const index = parent
        ? Array.prototype.indexOf.call(parent.childNodes, node)
        : -1;
      return (index === 0 ? "| " : " ") + flat + " |";
    },
  });

  turndownService.remove(["img"]);

  return turndownService.turndown(html);
}

/**
 * Convert .pdf bytes to markdown: per-page getTextContent joined with blank
 * lines; plain paragraphs only (documented ceiling: no heading/table/
 * multi-column heuristics).
 * @param bytes Raw .pdf file contents.
 * @returns Markdown document.
 */
export async function extractPdf(bytes: Uint8Array): Promise<string> {
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pages: string[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { items } = await page.getTextContent();
    pages.push(
      items
        .filter((it) => "str" in it)
        .map((it) => it.str)
        .join(" "),
    );
  }

  const text = pages.join("\n\n");

  // Scanned rejection (spec: ~200-char threshold, no OCR in the pipeline).
  if (text.replace(/\s/g, "").length < 200) {
    throw new Error(
      "This PDF appears to be scanned — no text layer found. Import a text-based PDF.",
    );
  }

  return text;
}
