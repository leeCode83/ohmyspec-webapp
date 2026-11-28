import * as XLSX from "xlsx";
import { decodeText, stripBom } from "./decode";

/**
 * Extract a `.md` file as raw text (import spec §Extraction contracts row 1):
 * decode UTF-8 (Windows-1252 fallback) and strip the BOM so it never leaks
 * into `content_md`.
 * @param bytes Raw file bytes, e.g. `new Uint8Array(await file.arrayBuffer())`.
 * @returns The markdown source without its leading BOM, if any.
 */
export function extractMd(bytes: Uint8Array): string {
  return stripBom(decodeText(bytes));
}

/**
 * Render rows as one GFM pipe table: the first row is the header, followed by
 * the `| --- |` separator and the body rows. Pipes inside cells are escaped
 * and newlines collapsed to spaces because GFM table cells cannot span lines.
 * @param rows Cell values, first entry used as the header row.
 * @returns The GFM table source, one row per line.
 */
function sheetToGfm(rows: string[][]): string {
  const width = Math.max(...rows.map((row) => row.length));
  const line = (row: string[]) => {
    const padded = [...row, ...Array<string>(width - row.length).fill("")];
    const cells = padded.map((cell) =>
      String(cell).replace(/\r?\n/g, " ").replaceAll("|", "\\|"),
    );
    return `| ${cells.join(" | ")} |`;
  };
  const [header, ...body] = rows;
  return [
    line(header),
    `| ${Array<string>(width).fill("---").join(" | ")} |`,
    ...body.map(line),
  ].join("\n");
}

/**
 * Sniff the CSV delimiter from the first non-empty line (import spec
 * §Extraction contracts): whichever of comma, semicolon or tab occurs most,
 * defaulting to comma.
 * @param text Decoded CSV source.
 * @returns The delimiter character SheetJS should split fields on.
 */
function sniffDelimiter(text: string): string {
  const line = text.split(/\r?\n/).find((candidate) => candidate.trim() !== "") ?? "";
  const commas = (line.match(/,/g) ?? []).length;
  const semicolons = (line.match(/;/g) ?? []).length;
  const tabs = (line.match(/\t/g) ?? []).length;
  if (semicolons > commas && semicolons >= tabs) return ";";
  if (tabs > commas && tabs > semicolons) return "\t";
  return ",";
}

/**
 * Extract a `.csv` file as one GFM pipe table (import spec §Extraction
 * contracts row 2): the first row becomes the header and no heading is
 * prepended. Parsing runs through SheetJS so quoted fields with embedded
 * newlines stay intact.
 * @param bytes Raw file bytes, e.g. `new Uint8Array(await file.arrayBuffer())`.
 * @returns The GFM table source.
 */
export function extractCsv(bytes: Uint8Array): string {
  const text = stripBom(decodeText(bytes));
  const workbook = XLSX.read(text, { type: "string", FS: sniffDelimiter(text) });
  const first = workbook.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[first], {
    header: 1,
    raw: false,
    defval: "",
  });
  if (rows.length === 0) {
    throw new Error("CSV berisi tidak ada baris data.");
  }
  return sheetToGfm(rows);
}

/**
 * Extract a `.xlsx` file as markdown (import spec §Extraction contracts row
 * 3): every sheet, in workbook order, becomes a `## {sheet name}` section
 * followed by its GFM pipe table, joined by blank lines. Fully empty sheets
 * are skipped. Cells carry their displayed values, so dates render as
 * formatted text (e.g. `2026-01-15`).
 * @param bytes Raw file bytes, e.g. `new Uint8Array(await file.arrayBuffer())`.
 * @returns The joined sheet sections; empty string when no sheet has data.
 */
export function extractXlsx(bytes: Uint8Array): string {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true, cellNF: true });
  return workbook.SheetNames.flatMap((name) => {
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[name], {
      header: 1,
      raw: false,
      defval: "",
    });
    return rows.length === 0 ? [] : [`## ${name}\n\n${sheetToGfm(rows)}`];
  }).join("\n\n");
}
