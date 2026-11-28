import { redirect } from "next/navigation";
import { AppSidebar } from "@/components/app/app-sidebar";
import { createClient } from "@/lib/supabase/server";
import { getMyWorkspaces } from "@/lib/workspaces/queries";

/**
 * Gate for the authenticated area (spec §1): zero workspaces → onboarding.
 * This is UX routing, not authorization — RLS remains the sole
 * authorization layer. proxy.ts already ensured the visitor is
 * authenticated; the profile read below is display-only (sidebar footer
 * name). getMyWorkspaces is wrapped in React cache(), so this call and the
 * /dashboard page's share one query per request (spec §2).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const workspaces = await getMyWorkspaces();
  if (workspaces.length === 0) {
    redirect("/onboarding");
  }

  // Display name for the sidebar footer (spec §2); empty when the profile
  // row is missing so the footer degrades to just the sign-out control.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let userName = "";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("name")
      .eq("id", user.id)
      .maybeSingle();
    userName = profile?.name ?? "";
  }

  return (
    <div className="flex min-h-dvh">
      <AppSidebar workspaces={workspaces} userName={userName} />
      {/* pt-14 clears the fixed reveal button on mobile (it overlaps page
          headings below lg); on lg+ pages are centered, so no offset. */}
      <main className="min-w-0 flex-1 pt-14 lg:pt-0">{children}</main>
    </div>
  );
}
