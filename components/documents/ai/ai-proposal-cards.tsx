"use client";

import { Check, FilePlus2, FileSearch, FileText, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { TYPE_LABELS } from "@/components/documents/document-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DocumentType } from "@/lib/documents/queries";
import { AiRedlineDiff } from "./ai-redline-diff";

export type ProposalResolution = "pending" | "applied" | "rejected" | "created" | "deleted";

export interface ToolPartLike {
  type: string;
  toolCallId?: string;
  toolName?: string;
  state?: string;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  resolution?: ProposalResolution;
  createdDocumentId?: string;
}

function getToolNameFromPart(part: ToolPartLike): string {
  if (part.toolName) return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return "";
}

/**
 * Renders read-only workspace tool indicators and interactive confirmation /
 * redline diff cards for mutating AI proposals.
 */
export function AiProposalCard({
  part,
  baselineMarkdown,
  onApplyEdit,
  onRejectProposal,
  onCreateDocument,
  onDeleteDocument,
}: {
  part: ToolPartLike;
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
  const toolName = getToolNameFromPart(part);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const output = (part.output ?? {}) as Record<string, unknown>;
  const input = (part.input ?? {}) as Record<string, unknown>;
  const resolution: ProposalResolution = part.resolution ?? "pending";
  const toolCallId = part.toolCallId ?? "";

  if (toolName === "search_workspace") {
    const semantic = (output.semanticMatches as Array<{ documentId: string; title: string }> | undefined) ?? [];
    const keyword = (output.keywordMatches as Array<{ documentId: string; title: string }> | undefined) ?? [];
    const refs = new Map<string, string>();
    for (const item of [...semantic, ...keyword]) {
      if (item.documentId && item.title) refs.set(item.documentId, item.title);
    }

    return (
      <div className="space-y-1.5 rounded-[var(--radius)] border border-border bg-[var(--sheet-sunk)] px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <FileSearch className="h-3.5 w-3.5 text-primary" />
          {part.state === "output-available"
            ? `Menemukan ${refs.size} dokumen terkait`
            : "Mencari pengetahuan workspace…"}
        </div>
        {refs.size > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {Array.from(refs.entries()).map(([id, title]) => (
              <Link
                key={id}
                href={`/d/${id}`}
                className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-primary hover:underline"
              >
                {title}
              </Link>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (toolName === "read_document") {
    const title = (output.title as string | undefined) ?? (input.titleQuery as string | undefined) ?? "dokumen";
    const docId = output.documentId as string | undefined;
    return (
      <div className="flex items-center gap-1.5 rounded-[var(--radius)] border border-border bg-[var(--sheet-sunk)] px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
        <FileText className="h-3.5 w-3.5 text-primary" />
        <span>Membaca:</span>
        {docId ? (
          <Link href={`/d/${docId}`} className="truncate text-primary hover:underline">
            {title}
          </Link>
        ) : (
          <span className="truncate">{title}</span>
        )}
      </div>
    );
  }

  if (part.state !== "output-available") {
    return null;
  }

  if (toolName === "propose_edit_document") {
    const summary = String(output.summary ?? input.summary ?? "Usulan perubahan dokumen");
    const proposedMarkdown = String(output.proposedMarkdown ?? input.proposedMarkdown ?? "");
    const baseVersion = Number(output.baseVersion ?? 1);

    return (
      <Card className="border-[var(--cobalt)]/40 bg-background">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="font-heading text-sm">Usulan Edit Dokumen</CardTitle>
            {resolution === "applied" && (
              <Badge className="type-label bg-emerald-600 text-white">Diterapkan</Badge>
            )}
            {resolution === "rejected" && (
              <Badge variant="secondary" className="type-label">Ditolak</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{summary}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <AiRedlineDiff
            original={baselineMarkdown}
            proposed={proposedMarkdown}
            title={summary}
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          {resolution === "pending" && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={busy}
                className="bg-[var(--hard-hat)] text-foreground hover:opacity-90"
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  const err = await onApplyEdit(toolCallId, baseVersion, proposedMarkdown);
                  setBusy(false);
                  if (err) setError(err);
                }}
              >
                <Check className="h-3.5 w-3.5" />
                {busy ? "Menerapkan…" : "Terapkan"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void onRejectProposal(toolCallId)}
              >
                <X className="h-3.5 w-3.5" />
                Tolak
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  if (toolName === "propose_create_document") {
    const title = String(output.title ?? input.title ?? "Dokumen Baru");
    const docType = (output.type ?? input.type ?? "spec") as DocumentType;
    const summary = String(output.summary ?? input.summary ?? "");
    const contentMd = String(output.contentMd ?? input.contentMd ?? "");

    return (
      <Card className="border-[var(--cobalt)]/40 bg-background">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <FilePlus2 className="h-4 w-4 text-primary" />
              <CardTitle className="font-heading text-sm">{title}</CardTitle>
            </div>
            <Badge variant="secondary" className="type-label">
              {TYPE_LABELS[docType] ?? docType}
            </Badge>
          </div>
          {summary && <p className="text-xs text-muted-foreground">{summary}</p>}
        </CardHeader>
        <CardContent className="space-y-2">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="text-xs text-primary hover:underline"
          >
            {showPreview ? "Sembunyikan pratinjau" : "Lihat pratinjau isi"}
          </button>
          {showPreview && (
            <pre className="max-h-40 overflow-auto rounded border border-border bg-[var(--sheet-sunk)] p-2 font-mono text-[11px] whitespace-pre-wrap">
              {contentMd}
            </pre>
          )}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          {resolution === "created" && part.createdDocumentId ? (
            <Link
              href={`/d/${part.createdDocumentId}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Buka dokumen baru →
            </Link>
          ) : resolution === "rejected" ? (
            <Badge variant="secondary" className="type-label">Dibatalkan</Badge>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                disabled={busy}
                className="bg-[var(--hard-hat)] text-foreground hover:opacity-90"
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  const res = await onCreateDocument(toolCallId, {
                    title,
                    type: docType,
                    contentMd,
                  });
                  setBusy(false);
                  if (!res.ok) setError(res.message);
                }}
              >
                {busy ? "Membuat…" : "Buat Dokumen"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void onRejectProposal(toolCallId)}
              >
                Batal
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  if (toolName === "propose_delete_document") {
    const docId = String(output.documentId ?? input.documentId ?? "");
    const title = String(output.title ?? "Dokumen");
    const reason = String(output.reason ?? input.reason ?? "");

    return (
      <Card className="border-destructive/40 bg-background">
        <CardHeader className="pb-2">
          <div className="flex items-center gap-1.5">
            <Trash2 className="h-4 w-4 text-destructive" />
            <CardTitle className="font-heading text-sm">Hapus: {title}</CardTitle>
          </div>
          {reason && <p className="text-xs text-muted-foreground">{reason}</p>}
        </CardHeader>
        <CardContent className="space-y-2">
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          {resolution === "deleted" ? (
            <p className="text-xs text-muted-foreground">
              Dipindahkan ke Trash (dapat dipulihkan oleh anggota workspace).
            </p>
          ) : resolution === "rejected" ? (
            <Badge variant="secondary" className="type-label">Dibatalkan</Badge>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  const err = await onDeleteDocument(toolCallId, docId);
                  setBusy(false);
                  if (err) setError(err);
                }}
              >
                {busy ? "Memindahkan…" : "Pindahkan ke Trash"}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void onRejectProposal(toolCallId)}
              >
                Batal
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  return null;
}
