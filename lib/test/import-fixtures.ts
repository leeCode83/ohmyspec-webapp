import { readFileSync } from "node:fs";

/**
 * Load a committed fixture file from `lib/test/fixtures` as raw bytes
 * (import spec §Testing Decisions — tiny per-format fixtures drive the
 * extractor and import-seam tests).
 * @param name Fixture file name, e.g. `"sample.docx"`.
 * @returns The fixture bytes.
 */
export function fixtureBytes(name: string): Uint8Array<ArrayBuffer> {
  const data = readFileSync(new URL(`fixtures/${name}`, import.meta.url));
  // Copy into a fresh ArrayBuffer so the result is both a plain
  // `Uint8Array<ArrayBuffer>` and a valid BlobPart for `new File([...])`.
  const buffer = new ArrayBuffer(data.length);
  new Uint8Array(buffer).set(data);
  return new Uint8Array(buffer);
}

/**
 * Wrap fixture bytes in a `File` so tests exercise the same entry point the
 * browser import dialog will use.
 * @param name Fixture file name; its basename becomes the File name.
 * @returns A `File` carrying the fixture bytes.
 */
export function fixtureFile(name: string): File {
  return new File([fixtureBytes(name)], name);
}
