"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBrowserClient } from "@/lib/supabase/browser";
import { joinWorkspace } from "@/lib/workspaces/mutations";
import { shouldShowTechnicalDetails, toUserMessage } from "@/lib/auth/errors";

/**
 * "Gabung pakai kode" entry point in the sidebar (spec §2): dialog with an
 * invite-code input → join_workspace RPC → the joined workspace; the
 * refresh after push re-runs the layout so the sidebar lists the new
 * workspace.
 */
export function JoinWorkspaceDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<{ message: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function handleJoin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const result = await joinWorkspace(createBrowserClient(), {
      inviteCode: inviteCode.trim(),
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    setInviteCode("");
    router.push(`/w/${result.id}`);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full justify-start">
          Gabung pakai kode
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gabung pakai kode</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleJoin} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="sidebar-invite-code">Kode undangan</Label>
            <Input
              id="sidebar-invite-code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              required
            />
          </div>
          {error && (
            <div role="alert">
              <p className="text-sm text-red-600">{toUserMessage(error)}</p>
              {shouldShowTechnicalDetails(error) && (
                <details className="mt-1 text-xs font-mono text-muted-foreground">
                  <summary>Technical details</summary>
                  {error.message}
                </details>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Menggabung…" : "Gabung"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
