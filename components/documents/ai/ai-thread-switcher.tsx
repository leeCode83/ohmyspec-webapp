"use client";

import { ChevronDown, MessageSquarePlus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ChatThreadRow } from "@/lib/ai/threads";

/**
 * Private per-document thread switcher with **Chat baru** and
 * confirmation-guarded permanent delete.
 */
export function AiThreadSwitcher({
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  onDeleteThread,
}: {
  threads: ChatThreadRow[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => Promise<string | null>;
}) {
  const active = threads.find((t) => t.id === activeThreadId);

  return (
    <div className="flex items-center gap-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="xs" className="max-w-[170px] justify-between gap-1">
            <span className="truncate">{active?.title ?? "Chat baru"}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {threads.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-muted-foreground">
              Belum ada riwayat chat.
            </div>
          ) : (
            threads.map((thread) => (
              <div key={thread.id} className="flex items-center justify-between gap-1 pr-1">
                <DropdownMenuItem
                  className="flex-1 truncate"
                  onSelect={() => onSelectThread(thread.id)}
                >
                  <span className={thread.id === activeThreadId ? "font-medium" : undefined}>
                    {thread.title}
                  </span>
                </DropdownMenuItem>
                <ConfirmDialog
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Hapus thread ${thread.title}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  }
                  title="Hapus percakapan ini?"
                  description="Seluruh pesan dalam thread ini akan dihapus permanen."
                  confirmLabel="Hapus"
                  destructive
                  onConfirm={() => onDeleteThread(thread.id)}
                />
              </div>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button type="button" variant="ghost" size="xs" onClick={onNewThread}>
        <MessageSquarePlus className="h-3.5 w-3.5" />
        Chat baru
      </Button>
    </div>
  );
}
