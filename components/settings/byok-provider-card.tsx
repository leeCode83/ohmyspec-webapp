"use client";

import { CheckCircle2, KeyRound, Loader2, Trash2, Wifi } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProviderPreset, PublicAiConfig } from "@/lib/ai/byok-client";

const CUSTOM_MODEL_VALUE = "__custom__";

/**
 * Single provider configuration card on `/settings` (Blueprint + Hard Hat).
 * Never stores or reveals plaintext API keys; clears the key field after save.
 */
export function ByokProviderCard({
  preset,
  config,
  onSave,
  onTest,
  onActivate,
  onDelete,
}: {
  preset: ProviderPreset;
  config: PublicAiConfig | null;
  onSave: (input: {
    provider: ProviderPreset["id"];
    apiKey: string;
    defaultModel: string;
    baseUrl?: string | null;
    isActive?: boolean;
  }) => Promise<string | null>;
  onTest: (input: {
    provider: ProviderPreset["id"];
    apiKey?: string;
    baseUrl?: string | null;
    model?: string;
  }) => Promise<{ ok: true; latencyMs: number } | { ok: false; message: string }>;
  onActivate: (provider: ProviderPreset["id"], defaultModel?: string) => Promise<string | null>;
  onDelete: (provider: ProviderPreset["id"]) => Promise<string | null>;
}) {
  const initialModel = config?.defaultModel ?? preset.defaultModel;
  const isPresetModel = preset.recommendedModels.includes(initialModel);

  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(config?.baseUrl ?? "");
  const [selectedPresetModel, setSelectedPresetModel] = useState(
    isPresetModel ? initialModel : CUSTOM_MODEL_VALUE,
  );
  const [customModel, setCustomModel] = useState(isPresetModel ? "" : initialModel);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [activating, setActivating] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const resolvedModel =
    preset.recommendedModels.length > 0 && selectedPresetModel !== CUSTOM_MODEL_VALUE
      ? selectedPresetModel
      : customModel.trim() || preset.defaultModel;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setFeedback(null);
    setSaving(true);
    const err = await onSave({
      provider: preset.id,
      apiKey: apiKey.trim(),
      defaultModel: resolvedModel,
      baseUrl: preset.id === "custom" ? baseUrl.trim() || null : null,
    });
    setSaving(false);
    if (err) {
      setFeedback({ tone: "error", text: err });
      return;
    }
    setApiKey("");
    setFeedback({ tone: "ok", text: "API key tersimpan dan terenkripsi." });
  }

  async function handleTest() {
    setFeedback(null);
    setTesting(true);
    const res = await onTest({
      provider: preset.id,
      apiKey: apiKey.trim() || undefined,
      baseUrl: preset.id === "custom" ? baseUrl.trim() || null : undefined,
      model: resolvedModel,
    });
    setTesting(false);
    if (res.ok) {
      setFeedback({ tone: "ok", text: `Tersambung (${res.latencyMs} ms).` });
    } else {
      setFeedback({ tone: "error", text: res.message });
    }
  }

  async function handleActivate() {
    setFeedback(null);
    setActivating(true);
    const err = await onActivate(preset.id, resolvedModel);
    setActivating(false);
    if (err) setFeedback({ tone: "error", text: err });
  }

  return (
    <Card className={config?.isActive ? "border-[var(--cobalt)]" : undefined}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-primary" />
          <CardTitle className="font-heading text-base">{preset.name}</CardTitle>
          {preset.isDefault && (
            <Badge variant="secondary" className="type-label">
              Default
            </Badge>
          )}
        </div>
        {config?.isActive ? (
          <Badge className="type-label bg-[var(--cobalt)] text-white">Aktif</Badge>
        ) : config ? (
          <Badge variant="secondary" className="type-label">
            Tersimpan ({config.keyHint})
          </Badge>
        ) : (
          <Badge variant="outline" className="type-label text-muted-foreground">
            Belum diatur
          </Badge>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        <form onSubmit={handleSave} className="space-y-3">
          {preset.id === "custom" && (
            <div className="space-y-1">
              <Label htmlFor={`url-${preset.id}`}>Base URL (OpenAI-compatible)</Label>
              <Input
                id={`url-${preset.id}`}
                type="url"
                placeholder="https://gateway.example.com/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Wajib HTTPS publik di produksi (localhost diizinkan saat pengembangan lokal).
              </p>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor={`key-${preset.id}`}>
              API Key {config ? `(tersimpan: ${config.keyHint})` : ""}
            </Label>
            <Input
              id={`key-${preset.id}`}
              type="password"
              autoComplete="off"
              placeholder={config ? "Masukkan key baru untuk mengganti" : "sk-..."}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <Label>Model</Label>
            {preset.recommendedModels.length > 0 && (
              <Select value={selectedPresetModel} onValueChange={setSelectedPresetModel}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih model" />
                </SelectTrigger>
                <SelectContent>
                  {preset.recommendedModels.map((model) => (
                    <SelectItem key={model} value={model}>
                      {model}
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_MODEL_VALUE}>Model kustom lainnya…</SelectItem>
                </SelectContent>
              </Select>
            )}
            {(preset.recommendedModels.length === 0 ||
              selectedPresetModel === CUSTOM_MODEL_VALUE) && (
              <Input
                aria-label="Nama model kustom"
                placeholder="mis. deepseek-flash atau llama3.2"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="submit"
              disabled={saving || !apiKey.trim() || !resolvedModel}
              className="bg-[var(--hard-hat)] text-foreground hover:opacity-90"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {config ? "Perbarui" : "Simpan"}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={testing || (!apiKey.trim() && !config)}
              onClick={handleTest}
            >
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
              Tes koneksi
            </Button>

            {config && !config.isActive && (
              <Button
                type="button"
                variant="outline"
                disabled={activating}
                onClick={handleActivate}
              >
                Jadikan Aktif
              </Button>
            )}

            {config && (
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="ghost" size="sm" className="text-destructive">
                    <Trash2 className="h-4 w-4" />
                    Hapus
                  </Button>
                }
                title={`Hapus konfigurasi ${preset.name}?`}
                description="API key terenkripsi untuk penyedia ini akan dihapus permanen dari akun Anda."
                confirmLabel="Hapus"
                destructive
                onConfirm={() => onDelete(preset.id)}
              />
            )}
          </div>
        </form>

        {feedback && (
          <p
            role={feedback.tone === "error" ? "alert" : "status"}
            className={`flex items-center gap-1.5 text-xs ${
              feedback.tone === "error" ? "text-destructive" : "text-emerald-700"
            }`}
          >
            {feedback.tone === "ok" && <CheckCircle2 className="h-3.5 w-3.5" />}
            {feedback.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
