"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteDocument, renameDocument } from "@/lib/documents/mutations";
import { createBrowserClient } from "@/lib/supabase/browser";

/**
 * Rename + delete controls for the document page (spec §4 row /d/[id]).
 * Pattern copied from RenameWorkspaceForm: inline form with an outline
 * save button, and a destructive ConfirmDialog. Mutations already return
 * toUserMessage-mapped text, so failures render `result.message` inline —
 * no toasts (the app has no toaster).
 */
export function DocumentActions({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [name, setName] = useState(title);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === "") return; // empty submit is a no-op
    setError(null);
    setRenaming(true);
    const result = await renameDocument(createBrowserClient(), {
      id,
      title: name,
    });
    setRenaming(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.refresh(); // re-render the server page with the new title
  }

  return (
    <div className="space-y-2">
      <form onSubmit={handleRename} className="flex items-center gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Judul dokumen"
          required
        />
        <Button
          type="submit"
          variant="outline"
          disabled={renaming || name.trim() === "" || name.trim() === title}
        >
          {renaming ? "Menyimpan…" : "Ganti judul"}
        </Button>
      </form>
      <ConfirmDialog
        trigger={<Button variant="destructive">Hapus dokumen</Button>}
        title="Hapus dokumen ini?"
        description="Dokumen hilang dari semua daftar dan tidak bisa dipulihkan dari aplikasi ini. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        destructive
        onConfirm={async () => {
          setError(null);
          const result = await deleteDocument(createBrowserClient(), id);
          if (!result.ok) {
            setError(result.message);
            return result.message; // keep the dialog open on failure
          }
          router.push("/dashboard");
          return null;
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
