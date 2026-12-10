import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Result of a content save (spec decisions 3/4/5): success carries the
 * post-trigger version for the next save; failure is either a version
 * conflict (another writer moved the row — the user keeps their text and
 * reloads deliberately) or a network failure after retries (banner keeps
 * the local text safe).
 */
export type SaveResult =
  | { ok: true; version: number }
  | { ok: false; kind: "conflict"; message: string }
  | { ok: false; kind: "network"; message: string };

export const CONFLICT_MESSAGE =
  "This document changed elsewhere. Reload to get the latest version.";
export const NETWORK_MESSAGE =
  "Saving failed — check your connection and try again.";

const DEFAULT_RETRIES = 3;
const BASE_DELAY_MS = 500;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Saves markdown to `content_md` guarded by the shipped `version` column
 * (spec decision 3): the UPDATE only lands when the row still carries the
 * expected version, so a stale save matches zero rows and is reported as a
 * conflict — never silently overwritten (PRD §7.5.7). Network failures are
 * retried with exponential backoff (decision 5); conflict never retries.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param id The document id to save.
 * @param expectedVersion The version the editor loaded; must still match.
 * @param contentMd The new markdown body.
 * @param opts Test seams: retry count and injectable sleep.
 */
export async function saveDocumentMd(
  client: SupabaseClient,
  id: string,
  expectedVersion: number,
  contentMd: string,
  opts?: { retries?: number; sleep?: (ms: number) => Promise<void> },
): Promise<SaveResult> {
  const retries = opts?.retries ?? DEFAULT_RETRIES;
  const sleep = opts?.sleep ?? defaultSleep;

  for (let attempt = 0; ; attempt++) {
    // A filtered-out row (version moved, row purged) returns no error with
    // zero rows — that is the conflict signal. Any error (transport or DB)
    // takes the retry path: retries are cheap and the banner surfaces the
    // persistent case.
    const { data, error } = await client
      .from("documents")
      .update({ content_md: contentMd })
      .eq("id", id)
      .eq("version", expectedVersion)
      .select("version");

    if (!error && data !== null) {
      if (data.length > 0) {
        return { ok: true, version: data[0].version as number };
      }
      return { ok: false, kind: "conflict", message: CONFLICT_MESSAGE };
    }

    if (attempt >= retries) {
      return { ok: false, kind: "network", message: NETWORK_MESSAGE };
    }
    await sleep(BASE_DELAY_MS * 2 ** attempt);
  }
}
