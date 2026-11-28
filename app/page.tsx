import LandingView from "@/components/landing/landing-view";
import { createClient } from "@/lib/supabase/server";

export const instant = false; // blocking route: "/" reads auth cookies per request

/**
 * Pure marketing landing for everyone (spec §1): anonymous and
 * authenticated visitors both get the landing; only the nav CTA changes
 * ("Buka Dashboard") when a session exists. The dashboard lives at
 * /dashboard under app/(app).
 */
export default async function RootPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return <LandingView authenticated={user !== null} />;
}
