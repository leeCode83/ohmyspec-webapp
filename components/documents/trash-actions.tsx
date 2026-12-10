"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  purgeDocument,
  restoreDocument,
} from "@/lib/documents/mutations";
import { createBrowserClient } from "@/lib/supabase/browser";

/**
 * Per-document trash actions (editor M2 decisions 9-11): Pulihkan for any
 * member, Hapus permanen behind a destructive confirm — Owner-only in the
 * UI, with the owner-only RLS policy as the real gate (a denial surfaces
 * the denial message). Refresh runs even after a failed purge: the row may
 * already be gone (Storage step failed) and the list must not lie.
 */
export function TrashActions({
  documentId,
  storagePath,
  isOwner,
}: {
  documentId: string;
  storagePath: string | null;
  isOwner: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const restore = async () => {
    setError(null);
    const result = await restoreDocument(createBrowserClient(), documentId);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.refresh();
  };

  const purge = async () => {
    setError(null);
    const result = await purgeDocument(createBrowserClient(), {
      id: documentId,
      storagePath,
    });
    router.refresh();
    return result.ok ? null : result.message;
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="xs" onClick={() => void restore()}>
          Pulihkan
        </Button>
        {isOwner && (
          <ConfirmDialog
            trigger={
              <Button variant="destructive" size="xs">
                Hapus permanen
              </Button>
            }
            title="Hapus permanen?"
            description="Dokumen akan dihapus selamanya beserta berkas aslinya. Tidak dapat dikembalikan."
            confirmLabel="Hapus permanen"
            destructive
            onConfirm={purge}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
