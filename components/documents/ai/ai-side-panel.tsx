"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  KeyRound,
  MoreVertical,
  RefreshCw,
  Send,
  Square,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  listByokKeys,
  setActiveByokProvider,
  type ProviderId,
  type PublicAiConfig,
} from "@/lib/ai/byok-client";
import type { EmbedderBridge, EmbedderStatus } from "@/lib/ai/embedder-bridge";
import { getAiProxyUrl, getSessionHeaders, toAiUserMessage } from "@/lib/ai/errors";
import { applyProposalSafely, type DocumentApplyController } from "@/lib/ai/safe-apply";
import {
  createThread,
  deleteThread,
  listThreads,
  loadMessages,
  saveMessage,
  updateMessageParts,
  type ChatThreadRow,
} from "@/lib/ai/threads";
import { createDocument, deleteDocument } from "@/lib/documents/mutations";
import { saveDocumentMd } from "@/lib/documents/save";
import { createBrowserClient } from "@/lib/supabase/browser";
import { AiMessageList } from "./ai-message-list";
import type { ToolPartLike } from "./ai-proposal-cards";
import { AiQuotedBubble } from "./ai-quoted-bubble";
import { AiThreadSwitcher } from "./ai-thread-switcher";

/**
 * Collapsible AI Assistant Side Panel for `/d/[id]` with word-by-word
 * streaming, Stop, provider quick switcher, private threads, and safe proposals.
 */
export function AiSidePanel({
  workspaceId,
  documentId,
  isEditable,
  baselineMarkdown,
  embedder,
  embedderStatus,
  backfillProgress,
  onReindexWorkspace,
  getApplyController,
  onDocumentSynced,
  quotedText,
  onClearQuote,
  onClose,
  forceOnboarding,
}: {
  workspaceId: string;
  documentId: string;
  isEditable: boolean;
  baselineMarkdown: string;
  embedder: EmbedderBridge;
  embedderStatus: EmbedderStatus;
  backfillProgress: string | null;
  onReindexWorkspace: () => void;
  getApplyController: () => DocumentApplyController | null;
  onDocumentSynced: (contentMd: string) => void;
  quotedText: string | null;
  onClearQuote: () => void;
  onClose: () => void;
  forceOnboarding?: boolean;
}) {
  const client = useMemo(() => createBrowserClient(), []);
  const [configs, setConfigs] = useState<PublicAiConfig[]>([]);
  const [keysLoaded, setKeysLoaded] = useState(false);
  const [threads, setThreads] = useState<ChatThreadRow[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const activeThreadRef = useRef<string | null>(null);
  const dbMessageIdMapRef = useRef<Map<string, string>>(new Map());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    activeThreadRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    if (quotedText) {
      inputRef.current?.focus();
    }
  }, [quotedText]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listByokKeys(client),
      listThreads(client, workspaceId, documentId).catch(() => [] as ChatThreadRow[]),
    ]).then(([keysRes, threadRows]) => {
      if (cancelled) return;
      if (keysRes.ok) {
        setConfigs(keysRes.configs);
      }
      setKeysLoaded(true);
      setThreads(threadRows);
    });
    return () => {
      cancelled = true;
    };
  }, [client, workspaceId, documentId]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: getAiProxyUrl("/chat"),
        headers: () => getSessionHeaders(client),
      }),
    [client],
  );

  const persistAssistantMessage = useCallback(
    async (message: UIMessage) => {
      const threadId = activeThreadRef.current;
      if (!threadId) return;
      const textContent = message.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("");
      if (!textContent.trim() && message.parts.length === 0) return;

      const saved = await saveMessage(client, {
        threadId,
        role: "assistant",
        content: textContent,
        parts: message.parts as unknown[],
      });
      dbMessageIdMapRef.current.set(message.id, saved.id);
    },
    [client],
  );

  const { messages, sendMessage, setMessages, status, stop } = useChat({
    transport,
    onFinish: ({ message }) => {
      void persistAssistantMessage(message);
    },
    onError: (err) => {
      setChatError(toAiUserMessage(undefined, err.message));
    },
  });

  const handleSelectThread = async (threadId: string) => {
    setActiveThreadId(threadId);
    setChatError(null);
    const rows = await loadMessages(client, threadId);
    const mapped: UIMessage[] = rows.map((r) => {
      dbMessageIdMapRef.current.set(r.id, r.id);
      return {
        id: r.id,
        role: r.role as UIMessage["role"],
        parts: (Array.isArray(r.parts) ? r.parts : [{ type: "text", text: r.content }]) as UIMessage["parts"],
      };
    });
    setMessages(mapped);
  };

  const handleNewThread = () => {
    setActiveThreadId(null);
    setMessages([]);
    setChatError(null);
  };

  const handleDeleteThread = async (threadId: string): Promise<string | null> => {
    try {
      await deleteThread(client, threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (activeThreadId === threadId) {
        handleNewThread();
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Gagal menghapus thread.";
    }
  };

  const handleStop = () => {
    stop();
    const last = messages[messages.length - 1];
    if (last && last.role === "assistant") {
      void persistAssistantMessage(last);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || status === "submitted" || status === "streaming") return;

    setChatError(null);
    const quote = quotedText;
    setInput("");
    onClearQuote();

    let threadId = activeThreadId;
    if (!threadId) {
      const created = await createThread(client, {
        workspaceId,
        documentId,
        title: trimmed,
      });
      threadId = created.id;
      activeThreadRef.current = created.id;
      setActiveThreadId(created.id);
      setThreads((prev) => [created, ...prev]);
    }

    const userParts: unknown[] = [];
    if (quote) userParts.push({ type: "data-quote", data: { text: quote } });
    userParts.push({ type: "text", text: trimmed });

    await saveMessage(client, {
      threadId,
      role: "user",
      content: trimmed,
      parts: userParts,
    });

    const queryEmbedding = await embedder.embedQueryWithTimeout(trimmed, 1500);
    await sendMessage(
      { text: trimmed },
      {
        body: {
          workspaceId,
          documentId,
          quotedContext: quote ?? undefined,
          queryEmbedding,
        },
      },
    );
  };

  const updateProposalResolution = async (
    toolCallId: string,
    patch: Partial<ToolPartLike>,
  ) => {
    setMessages((prev) =>
      prev.map((msg) => {
        let changed = false;
        const nextParts = msg.parts.map((part) => {
          const p = part as unknown as ToolPartLike;
          if (p.toolCallId === toolCallId) {
            changed = true;
            return { ...p, ...patch } as unknown as UIMessage["parts"][number];
          }
          return part;
        });
        if (changed) {
          const dbId = dbMessageIdMapRef.current.get(msg.id) ?? msg.id;
          void updateMessageParts(client, dbId, nextParts as unknown[]);
          return { ...msg, parts: nextParts };
        }
        return msg;
      }),
    );
  };

  const activeConfig = configs.find((c) => c.isActive) ?? configs[0] ?? null;
  const showOnboarding = forceOnboarding || (keysLoaded && configs.length === 0);

  return (
    <div className="flex h-full flex-col bg-background">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-heading text-sm font-bold">Asisten AI</span>
          {backfillProgress ? (
            <span className="truncate font-mono text-[10px] text-muted-foreground">
              {backfillProgress}
            </span>
          ) : embedderStatus === "loading" ? (
            <span className="font-mono text-[10px] text-muted-foreground">
              Memuat RAG…
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label="Menu asisten">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onReindexWorkspace}>
                <RefreshCw className="h-3.5 w-3.5" />
                Indeks ulang workspace
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <KeyRound className="h-3.5 w-3.5" />
                  Pengaturan API key
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Tutup panel AI"
            onClick={onClose}
            className="hidden lg:inline-flex"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Sub-header: Thread Switcher + Provider Switcher */}
      {!showOnboarding && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-[var(--sheet-sunk)]/40 px-3 py-1.5">
          <AiThreadSwitcher
            threads={threads}
            activeThreadId={activeThreadId}
            onSelectThread={(id) => void handleSelectThread(id)}
            onNewThread={handleNewThread}
            onDeleteThread={handleDeleteThread}
          />
          {configs.length > 0 && activeConfig && (
            <Select
              value={activeConfig.provider}
              onValueChange={async (val) => {
                const res = await setActiveByokProvider(client, {
                  provider: val as ProviderId,
                });
                if (res.ok) {
                  setConfigs((prev) =>
                    prev.map((c) => ({ ...c, isActive: c.provider === val })),
                  );
                }
              }}
            >
              <SelectTrigger className="h-7 w-auto max-w-[140px] px-2 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {configs.map((c) => (
                  <SelectItem key={c.provider} value={c.provider}>
                    {c.provider} · {c.defaultModel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {!isEditable && !showOnboarding && (
        <div className="border-b border-border bg-muted/50 px-3 py-1.5 text-[11px] text-muted-foreground">
          Dokumen impor ini hanya baca saja — asisten hanya dapat menjawab pertanyaan.
        </div>
      )}

      {/* Body */}
      {showOnboarding ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <KeyRound className="h-8 w-8 text-primary" />
          <h3 className="font-heading text-base font-bold">Atur API Key AI Anda</h3>
          <p className="text-xs text-muted-foreground">
            Tambahkan API key pribadi (DeepSeek, OpenAI, OpenRouter, Gemini, Anthropic,
            atau Custom) untuk mulai berdiskusi dengan asisten.
          </p>
          <Button asChild className="bg-[var(--hard-hat)] text-foreground hover:opacity-90">
            <Link href="/settings">Buka Pengaturan Akun</Link>
          </Button>
        </div>
      ) : (
        <>
          <AiMessageList
            messages={messages}
            baselineMarkdown={baselineMarkdown}
            onApplyEdit={async (toolCallId, baseVersion, proposedMarkdown) => {
              const controller = getApplyController();
              if (!controller) return "Editor belum siap.";
              const res = await applyProposalSafely({
                baseVersion,
                proposedMarkdown,
                controller,
                saveFn: (id, expectedVersion, md) =>
                  saveDocumentMd(client, id, expectedVersion, md),
              });
              if (!res.ok) return res.message;
              await updateProposalResolution(toolCallId, { resolution: "applied" });
              onDocumentSynced(proposedMarkdown);
              return null;
            }}
            onRejectProposal={async (toolCallId) => {
              await updateProposalResolution(toolCallId, { resolution: "rejected" });
            }}
            onCreateDocument={async (toolCallId, docInput) => {
              const res = await createDocument(client, {
                workspaceId,
                title: docInput.title,
                type: docInput.type,
                contentMd: docInput.contentMd,
              });
              if (!res.ok) return res;
              await updateProposalResolution(toolCallId, {
                resolution: "created",
                createdDocumentId: res.id,
              });
              return res;
            }}
            onDeleteDocument={async (toolCallId, targetId) => {
              const res = await deleteDocument(client, targetId);
              if (!res.ok) return res.message;
              await updateProposalResolution(toolCallId, { resolution: "deleted" });
              return null;
            }}
          />

          {chatError && (
            <p role="alert" className="border-t border-border bg-red-50 px-3 py-1.5 text-xs text-destructive">
              {chatError}
            </p>
          )}

          {/* Input */}
          <form onSubmit={handleSend} className="space-y-2 border-t border-border p-3">
            {quotedText && (
              <AiQuotedBubble text={quotedText} onDismiss={onClearQuote} />
            )}
            <Textarea
              ref={inputRef}
              rows={2}
              placeholder="Tulis pertanyaan atau instruksi…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            <div className="flex items-center justify-end gap-2">
              {status === "submitted" || status === "streaming" ? (
                <Button type="button" size="xs" variant="outline" onClick={handleStop}>
                  <Square className="h-3 w-3" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="xs"
                  disabled={!input.trim()}
                  className="bg-[var(--hard-hat)] text-foreground hover:opacity-90"
                >
                  <Send className="h-3.5 w-3.5" />
                  Kirim
                </Button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
