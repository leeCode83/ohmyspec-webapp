"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Holder view of the shipped soft lock (spec decision 6/7/8): nobody, me
 * (acquired via the `acquire_document_lock` RPC in this session), or
 * someone else (read-only, named). Realtime UPDATEs on the row propagate
 * lock changes, live content for read-only viewers, and the trash notice.
 */
export type LockState =
  | { holder: "none" }
  | { holder: "me" }
  | { holder: "other"; name: string | null };

type DocumentRowPayload = {
  locked_by: string | null;
  locked_at: string | null;
  deleted_at: string | null;
  content_md: string | null;
  version: number;
};

const HEARTBEAT_MS = 60_000; // 2x safety margin under the 2-minute expiry

// Channel topics must be unique per mount: StrictMode's double effect would
// otherwise grab the same already-subscribed channel by topic and `.on()`
// throws "callbacks added after subscribe()".
let channelSeq = 0;

export function useDocumentLock({
  client,
  documentId,
  initialLockedBy,
  onRemoteUpdate,
  onTrashed,
}: {
  client: SupabaseClient;
  documentId: string;
  initialLockedBy: string | null;
  onRemoteUpdate?: (contentMd: string, version: number) => void;
  onTrashed?: () => void;
}) {
  const [lock, setLock] = useState<LockState>(
    initialLockedBy ? { holder: "other", name: null } : { holder: "none" },
  );
  const [trashed, setTrashed] = useState(false);
  const holdingRef = useRef(false);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Latest callbacks without resubscribing the realtime channel.
  const remoteUpdateRef = useRef(onRemoteUpdate);
  const trashedRef = useRef(onTrashed);
  remoteUpdateRef.current = onRemoteUpdate;
  trashedRef.current = onTrashed;

  const stopHeartbeat = useCallback(() => {
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    heartbeatRef.current = null;
  }, []);

  const fetchLockerName = useCallback(
    async (userId: string): Promise<string | null> => {
      const { data } = await client
        .from("profiles")
        .select("name")
        .eq("id", userId)
        .limit(1)
        .maybeSingle();
      return data?.name ?? null;
    },
    [client],
  );

  /** Explicit Edit: acquire via the shipped RPC (NULL = silent refusal). */
  const acquire = useCallback(async () => {
    const { data } = await client.rpc("acquire_document_lock", {
      p_doc: documentId,
    });
    if (!data) {
      // Someone holds it (or the doc is gone): report the holder if known.
      const { data: row } = await client
        .from("documents")
        .select("locked_by")
        .eq("id", documentId)
        .limit(1)
        .maybeSingle();
      if (row?.locked_by) {
        setLock({ holder: "other", name: await fetchLockerName(row.locked_by) });
      } else {
        setLock({ holder: "other", name: null });
      }
      return false;
    }
    holdingRef.current = true;
    setLock({ holder: "me" });
    heartbeatRef.current = setInterval(() => {
      // Heartbeat (decision 8): touches locked_at only — no version bump
      // (the trigger fires on title/content_md/deleted_at writes).
      void client
        .from("documents")
        .update({ locked_at: new Date().toISOString() })
        .eq("id", documentId);
    }, HEARTBEAT_MS);
    return true;
  }, [client, documentId, fetchLockerName]);

  /** Selesai: releases the lock so others can edit immediately. */
  const release = useCallback(async () => {
    stopHeartbeat();
    if (!holdingRef.current) return;
    holdingRef.current = false;
    await client
      .from("documents")
      .update({ locked_by: null, locked_at: null })
      .eq("id", documentId);
    setLock({ holder: "none" });
  }, [client, documentId, stopHeartbeat]);

  useEffect(() => {
    let channel: ReturnType<SupabaseClient["channel"]> | null = null;
    let released = false;

    const setup = async () => {
      const {
        data: { user },
      } = await client.auth.getUser();

      if (initialLockedBy && user && initialLockedBy === user.id) {
        // Locked by this account (e.g. after a page refresh before the
        // previous session's cleanup ran, or in another tab): allow the
        // user to click Edit so `acquire_document_lock` can re-acquire.
        setLock({ holder: "none" });
      } else if (initialLockedBy) {
        setLock({ holder: "other", name: await fetchLockerName(initialLockedBy) });
      }

      channel = client
        .channel(`document-${documentId}:${++channelSeq}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "documents",
            filter: `id=eq.${documentId}`,
          },
          (payload) => {
            const row = payload.new as DocumentRowPayload;
            if (row.deleted_at) {
              stopHeartbeat();
              holdingRef.current = false;
              setTrashed(true);
              trashedRef.current?.();
              return;
            }
            if (holdingRef.current && row.locked_by && row.locked_by !== user?.id) {
              // Lost the lock (expiry taken over): flip read-only.
              stopHeartbeat();
              holdingRef.current = false;
            }
            if (row.locked_by && row.locked_by !== user?.id) {
              void fetchLockerName(row.locked_by).then((name) =>
                setLock({ holder: "other", name }),
              );
            } else if (!row.locked_by && !holdingRef.current) {
              setLock({ holder: "none" });
            }
            remoteUpdateRef.current?.(row.content_md ?? "", row.version);
          },
        )
        .subscribe();
    };
    void setup();

    return () => {
      released = true;
      stopHeartbeat();
      if (channel) void client.removeChannel(channel);
      // Route-leave cleanup (best-effort; hard close is covered by the
      // 2-minute expiry — spec decision 6).
      if (holdingRef.current) {
        holdingRef.current = false;
        void client
          .from("documents")
          .update({ locked_by: null, locked_at: null })
          .eq("id", documentId);
      }
      void released;
    };
  }, [client, documentId, initialLockedBy, fetchLockerName, stopHeartbeat]);

  return { lock, trashed, acquire, release };
}
