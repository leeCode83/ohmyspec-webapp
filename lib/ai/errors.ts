/**
 * Shared error-code mapper and authenticated `ai-proxy` HTTP helpers (DRY).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

const AI_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: "Sesi login berakhir. Silakan masuk kembali.",
  NO_API_KEY: "API key belum diatur. Tambahkan di Pengaturan Akun terlebih dahulu.",
  DOCUMENT_READ_ONLY: "Dokumen impor ini hanya dapat dibaca saja (tidak dapat diedit AI).",
  SSRF_BLOCKED: "URL endpoint tidak diizinkan (wajib HTTPS publik).",
  INVALID_API_KEY: "API key ditolak oleh penyedia AI. Periksa kembali key Anda.",
  MODEL_NOT_FOUND: "Model atau endpoint tidak ditemukan pada penyedia AI.",
  RATE_LIMITED: "Batas penggunaan atau kuota penyedia AI terlampaui.",
  UPSTREAM_TIMEOUT: "Permintaan ke penyedia AI melewati batas waktu. Coba lagi.",
  UPSTREAM_ERROR: "Gagal menghubungi penyedia AI. Coba beberapa saat lagi.",
  BAD_REQUEST: "Permintaan tidak valid.",
  NOT_FOUND: "Data atau dokumen tidak ditemukan.",
};

export const GENERIC_AI_ERROR = "Terjadi kesalahan pada layanan AI.";

/**
 * Translates an `ai-proxy` machine error code into a friendly Indonesian UI message.
 *
 * @param code Machine-readable error code returned by `ai-proxy`.
 * @param fallback Optional fallback message if `code` is unrecognized.
 * @returns Human-readable Indonesian error message.
 */
export function toAiUserMessage(code?: string, fallback?: string): string {
  if (code && code in AI_ERROR_MESSAGES) {
    return AI_ERROR_MESSAGES[code];
  }
  return fallback?.trim() || GENERIC_AI_ERROR;
}

/**
 * Builds the full Edge Function URL for an `ai-proxy` sub-path.
 *
 * @param subPath Sub-path starting with `/` (e.g. `/keys`, `/chat`, `/inline`).
 * @returns Absolute Edge Function URL.
 */
export function getAiProxyUrl(subPath: string): string {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") ?? "";
  return `${baseUrl}/functions/v1/ai-proxy${subPath}`;
}

/**
 * Resolves fresh Supabase session headers (`Authorization` + `apikey`) for
 * authenticated `ai-proxy` calls.
 *
 * @param client Browser Supabase client.
 * @returns Header record ready for `fetch` or `DefaultChatTransport`.
 */
export async function getSessionHeaders(
  client: SupabaseClient,
): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await client.auth.getSession();

  const headers: Record<string, string> = {
    apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  };
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }
  return headers;
}
