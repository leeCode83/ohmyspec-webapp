import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  createThread,
  deleteThread,
  deriveThreadTitle,
  listThreads,
  saveMessage,
  updateMessageParts,
} from "./threads";

describe("deriveThreadTitle", () => {
  it("trims whitespace, collapses newlines, and truncates to 60 chars", () => {
    expect(deriveThreadTitle("  Halo\n  dunia  ")).toBe("Halo dunia");
    const long = "A".repeat(80);
    const title = deriveThreadTitle(long);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith("…")).toBe(true);
    expect(deriveThreadTitle("   ")).toBe("Chat baru");
  });
});

describe("thread persistence", () => {
  it("creates, lists, saves messages, updates parts, and deletes threads", async () => {
    const upsertSpy = vi.fn();
    const client = {
      from(table: string) {
        if (table === "chat_threads") {
          return {
            select() {
              return {
                eq() {
                  return {
                    eq() {
                      return {
                        order: () =>
                          Promise.resolve({
                            data: [{ id: "t1", title: "Auth", updated_at: "2026-12-12" }],
                            error: null,
                          }),
                      };
                    },
                  };
                },
              };
            },
            insert() {
              return {
                select() {
                  return {
                    single: () =>
                      Promise.resolve({
                        data: { id: "t1", title: "Auth", updated_at: "2026-12-12" },
                        error: null,
                      }),
                  };
                },
              };
            },
            delete() {
              return {
                eq: () => Promise.resolve({ error: null }),
              };
            },
          };
        }
        if (table === "chat_messages") {
          return {
            insert(row: Record<string, unknown>) {
              upsertSpy(row);
              return {
                select() {
                  return {
                    single: () =>
                      Promise.resolve({
                        data: { id: "m1", ...row, created_at: "2026-12-12" },
                        error: null,
                      }),
                  };
                },
              };
            },
            update() {
              return {
                eq: () => Promise.resolve({ error: null }),
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as SupabaseClient;

    const threads = await listThreads(client, "ws-1", "doc-1");
    expect(threads).toHaveLength(1);

    const created = await createThread(client, {
      workspaceId: "ws-1",
      documentId: "doc-1",
      title: "Auth",
    });
    expect(created.id).toBe("t1");

    const saved = await saveMessage(client, {
      threadId: "t1",
      role: "user",
      content: "Cek JWT",
      parts: [{ type: "text", text: "Cek JWT" }],
    });
    expect(saved.id).toBe("m1");
    expect(upsertSpy).toHaveBeenCalledTimes(1);

    await updateMessageParts(client, "m1", [{ type: "text", text: "Updated" }]);
    await deleteThread(client, "t1");
  });
});
