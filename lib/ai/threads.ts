/**
 * Private per-user `chat_threads` & `chat_messages` persistence helpers.
 * All queries run under the caller's Supabase session (RLS-scoped).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Summary row for a per-document chat thread. */
export interface ChatThreadRow {
  id: string;
  title: string;
  updated_at: string;
}

/** Persisted chat message row. */
export interface ChatMessageRow {
  id: string;
  thread_id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  parts: unknown[];
  created_at: string;
}

const MAX_THREAD_TITLE_LEN = 60;

/**
 * Derives a clean single-line thread title from the user's first message
 * (max 60 characters).
 */
export function deriveThreadTitle(firstMessage: string): string {
  const normalized = firstMessage.replace(/\s+/g, " ").trim();
  if (!normalized) return "Chat baru";
  if (normalized.length <= MAX_THREAD_TITLE_LEN) return normalized;
  return `${normalized.slice(0, MAX_THREAD_TITLE_LEN - 1).trimEnd()}…`;
}

/** Lists private threads for `(workspaceId, documentId)` newest-first. */
export async function listThreads(
  client: SupabaseClient,
  workspaceId: string,
  documentId: string,
): Promise<ChatThreadRow[]> {
  const { data, error } = await client
    .from("chat_threads")
    .select("id, title, updated_at")
    .eq("workspace_id", workspaceId)
    .eq("document_id", documentId)
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as ChatThreadRow[];
}

/** Creates a new private chat thread. */
export async function createThread(
  client: SupabaseClient,
  input: { workspaceId: string; documentId: string; title: string },
): Promise<ChatThreadRow> {
  const { data, error } = await client
    .from("chat_threads")
    .insert({
      workspace_id: input.workspaceId,
      document_id: input.documentId,
      title: deriveThreadTitle(input.title),
    })
    .select("id, title, updated_at")
    .single();

  if (error) throw new Error(error.message);
  return data as ChatThreadRow;
}

/** Loads all messages for a thread in chronological order. */
export async function loadMessages(
  client: SupabaseClient,
  threadId: string,
): Promise<ChatMessageRow[]> {
  const { data, error } = await client
    .from("chat_messages")
    .select("id, thread_id, role, content, parts, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as ChatMessageRow[];
}

/** Persists a new message into `chat_messages`. */
export async function saveMessage(
  client: SupabaseClient,
  input: {
    threadId: string;
    role: "user" | "assistant" | "tool";
    content: string;
    parts: unknown[];
  },
): Promise<ChatMessageRow> {
  const { data, error } = await client
    .from("chat_messages")
    .insert({
      thread_id: input.threadId,
      role: input.role,
      content: input.content,
      parts: input.parts,
    })
    .select("id, thread_id, role, content, parts, created_at")
    .single();

  if (error) throw new Error(error.message);
  return data as ChatMessageRow;
}

/** Updates `parts` on an existing message (e.g. proposal accepted/rejected). */
export async function updateMessageParts(
  client: SupabaseClient,
  messageId: string,
  parts: unknown[],
): Promise<void> {
  const { error } = await client
    .from("chat_messages")
    .update({ parts })
    .eq("id", messageId);

  if (error) throw new Error(error.message);
}

/** Permanently deletes a chat thread (cascades to `chat_messages`). */
export async function deleteThread(
  client: SupabaseClient,
  threadId: string,
): Promise<void> {
  const { error } = await client.from("chat_threads").delete().eq("id", threadId);
  if (error) throw new Error(error.message);
}
