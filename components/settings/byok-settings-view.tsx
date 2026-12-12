"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteByokKey,
  listByokKeys,
  saveByokKey,
  setActiveByokProvider,
  testByokConnection,
  type ProviderId,
  type ProviderPreset,
  type PublicAiConfig,
} from "@/lib/ai/byok-client";
import { createBrowserClient } from "@/lib/supabase/browser";
import { ByokProviderCard } from "./byok-provider-card";

/**
 * Interactive BYOK configuration list for `/settings`. Loads presets and
 * masked configs from `ai-proxy /keys` on mount.
 */
export function ByokSettingsView() {
  const client = useMemo(() => createBrowserClient(), []);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [configs, setConfigs] = useState<PublicAiConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    const res = await listByokKeys(client);
    setLoading(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setError(null);
    setPresets(res.presets);
    setConfigs(res.configs);
  }, [client]);

  useEffect(() => {
    let cancelled = false;
    void listByokKeys(client).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setError(null);
      setPresets(res.presets);
      setConfigs(res.configs);
    });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const configByProvider = new Map(configs.map((c) => [c.provider, c]));

  if (loading) {
    return <p className="text-sm text-muted-foreground">Memuat pengaturan API key…</p>;
  }

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {presets.map((preset) => (
        <ByokProviderCard
          key={preset.id}
          preset={preset}
          config={configByProvider.get(preset.id) ?? null}
          onSave={async (input) => {
            const res = await saveByokKey(client, input);
            if (!res.ok) return res.message;
            await loadKeys();
            return null;
          }}
          onTest={async (input) => testByokConnection(client, input)}
          onActivate={async (provider: ProviderId, defaultModel?: string) => {
            const res = await setActiveByokProvider(client, { provider, defaultModel });
            if (!res.ok) return res.message;
            await loadKeys();
            return null;
          }}
          onDelete={async (provider: ProviderId) => {
            const res = await deleteByokKey(client, provider);
            if (!res.ok) return res.message;
            await loadKeys();
            return null;
          }}
        />
      ))}
    </div>
  );
}
