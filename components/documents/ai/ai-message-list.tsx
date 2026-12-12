"use client";

import type { UIMessage } from "ai";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DocumentType } from "@/lib/documents/queries";
import { AiProposalCard, type ToolPartLike } from "./ai-proposal-cards";
import { AiQuotedBubble } from "./ai-quoted-bubble";

function CopyCodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "Disalin" : "Salin"}
    </button>
  );
}

/**
 * Renders the scrollable list of chat messages with Markdown formatting,
 * copyable fenced code blocks, quoted excerpts, and tool proposal cards.
 */
export function AiMessageList({
  messages,
  baselineMarkdown,
  onApplyEdit,
  onRejectProposal,
  onCreateDocument,
  onDeleteDocument,
}: {
  messages: UIMessage[];
  baselineMarkdown: string;
  onApplyEdit: (
    toolCallId: string,
    baseVersion: number,
    proposedMarkdown: string,
  ) => Promise<string | null>;
  onRejectProposal: (toolCallId: string) => Promise<void>;
  onCreateDocument: (
    toolCallId: string,
    input: { title: string; type: DocumentType; contentMd: string },
  ) => Promise<{ ok: true; id: string } | { ok: false; message: string }>;
  onDeleteDocument: (toolCallId: string, documentId: string) => Promise<string | null>;
}) {
  if (messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
        Tanyakan apa saja tentang dokumen ini atau pengetahuan workspace Anda.
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3">
      {messages.map((message) => {
        const isUser = message.role === "user";
        return (
          <div
            key={message.id}
            className={`space-y-2 ${isUser ? "ml-6" : "mr-2"}`}
          >
            <div className="type-label text-[10px] text-muted-foreground">
              {isUser ? "Anda" : "Asisten AI"}
            </div>
            <div
              className={`space-y-2 rounded-[var(--radius)] p-2.5 text-sm ${
                isUser
                  ? "border border-[var(--cobalt)]/25 bg-white"
                  : "border border-border bg-[var(--sheet-sunk)]/50"
              }`}
            >
              {message.parts.map((part, idx) => {
                if (part.type === "data-quote" && "data" in part) {
                  const text = String((part.data as { text?: string })?.text ?? "");
                  return text ? <AiQuotedBubble key={idx} text={text} /> : null;
                }

                if (part.type === "text") {
                  if (isUser) {
                    return (
                      <p key={idx} className="whitespace-pre-wrap text-sm">
                        {part.text}
                      </p>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className="prose prose-sm max-w-none text-sm leading-relaxed [&>*+*]:mt-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-5"
                    >
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          pre({ children }) {
                            const codeText =
                              typeof children === "object" &&
                              children !== null &&
                              "props" in children
                                ? String((children as { props?: { children?: unknown } }).props?.children ?? "")
                                : "";
                            return (
                              <div className="my-2 overflow-hidden rounded-[var(--radius)] border border-border bg-white">
                                <div className="flex justify-end border-b border-border bg-muted/50 px-2 py-0.5">
                                  <CopyCodeButton code={codeText} />
                                </div>
                                <pre className="overflow-x-auto p-2.5 font-mono text-xs">
                                  {children}
                                </pre>
                              </div>
                            );
                          },
                        }}
                      >
                        {part.text}
                      </ReactMarkdown>
                    </div>
                  );
                }

                if (
                  part.type === "dynamic-tool" ||
                  part.type.startsWith("tool-")
                ) {
                  return (
                    <AiProposalCard
                      key={idx}
                      part={part as unknown as ToolPartLike}
                      baselineMarkdown={baselineMarkdown}
                      onApplyEdit={onApplyEdit}
                      onRejectProposal={onRejectProposal}
                      onCreateDocument={onCreateDocument}
                      onDeleteDocument={onDeleteDocument}
                    />
                  );
                }

                return null;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
