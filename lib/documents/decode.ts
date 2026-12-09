/**
 * Text decoding helpers for imported files (import spec §Extraction
 * contracts): `.md` and `.csv` arrive as plain bytes that may be UTF-8 or
 * Windows-1252 (the encoding Excel uses for CSV exports on many locales),
 * optionally carrying a UTF-8 BOM.
 */

/**
 * Decode raw file bytes as text: strict UTF-8 first, Windows-1252 when the
 * bytes are not valid UTF-8 (import spec §Extraction contracts — same
 * decoder chain for `.md` and `.csv`).
 * @param bytes Raw file bytes, e.g. `new Uint8Array(await file.arrayBuffer())`.
 * @returns The decoded string; any BOM is still included.
 */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * Strip a leading UTF-8 BOM (U+FEFF) so it never leaks into `content_md`.
 * @param text Decoded text.
 * @returns The text without its leading BOM, if any.
 */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
