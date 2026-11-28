import { AppSidebar } from "@/components/app/app-sidebar";
import { getProfileName } from "@/lib/auth/profile";
import { getMyWorkspaces } from "@/lib/workspaces/queries";

/**
 * Authenticated shell (dashboard shell spec §2): workspaces for the sidebar
 * and the display name for its footer. No zero-workspace gate here anymore
 * (revision v2 §8) — /dashboard owns the empty state, and RLS turns direct
 * /w/[id] or /d/[id] hits without membership into a plain notFound().
 * getMyWorkspaces + getProfileName are React cache()d, so this layout and
 * the /dashboard page dedupe each to one query per request.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [workspaces, userName] = await Promise.all([
    getMyWorkspaces(),
    getProfileName(),
  ]);

  return (
    <div className="flex min-h-dvh">
      <AppSidebar workspaces={workspaces} userName={userName} />
      {/* pt-14 clears the fixed reveal button on mobile (it overlaps page
          headings below lg); on lg+ pages are centered, so no offset. */}
      <main className="min-w-0 flex-1 pt-14 lg:pt-0">{children}</main>
    </div>
  );
}
