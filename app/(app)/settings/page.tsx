import { ByokSettingsView } from "@/components/settings/byok-settings-view";

export const instant = false;

/**
 * Authenticated Account Settings page (`/settings`) for managing personal
 * BYOK AI provider keys (Blueprint + Hard Hat).
 */
export default function AccountSettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-2">
        <p className="type-label text-primary">Pengaturan Akun</p>
        <h1 className="font-heading text-2xl font-bold">Kunci AI Pribadi (BYOK)</h1>
        <p className="text-sm text-muted-foreground">
          API key Anda dienkripsi di server dan tidak pernah disimpan di browser.
          Pilih satu penyedia aktif untuk asisten dokumen.
        </p>
      </header>
      <ByokSettingsView />
    </div>
  );
}
