import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Display name from the caller's profiles row (revision v2 §8). Degrades to
 * "" when the session or the row is missing, so consumers (sidebar footer,
 * dashboard greeting) render gracefully without it. Wrapped in React
 * cache() so the (app) layout and the /dashboard greeting dedupe to one
 * query per request.
 */
export const getProfileName = cache(
  async function getProfileName(): Promise<string> {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return ""; // proxy.ts normally prevents this; defensive

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("name")
      .eq("id", user.id)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return profile?.name ?? "";
  },
);
