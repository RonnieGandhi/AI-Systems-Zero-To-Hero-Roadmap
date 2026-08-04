import { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { SiteShell } from "@/components/site-shell";
import { LeaderboardClient } from "./leaderboard-client";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export const revalidate = 60; // Cache for 60 seconds to protect DB while staying fresh

export const metadata: Metadata = {
  title: "Leaderboard | The Design Round",
  description: "See the top engineers on The Design Round and track your progress.",
};

export default async function LeaderboardPage() {
  if (!supabase) {
    return (
      <SiteShell showSectionSwitcher={false}>
        <div className="max-w-4xl mx-auto px-6 py-20 text-center w-full">
          <h1 className="text-2xl font-bold text-[var(--fg)]">Database not configured</h1>
        </div>
      </SiteShell>
    );
  }

  // Fetch top 100 All-Time
  const { data: allTimeData } = await supabase
    .from("users")
    .select("id, name, username, image_url, progress, xp_score, weekly_xp_score")
    .order("xp_score", { ascending: false, nullsFirst: false })
    .limit(100);

  // Fetch top 100 Weekly
  const { data: weeklyData } = await supabase
    .from("users")
    .select("id, name, username, image_url, progress, xp_score, weekly_xp_score")
    .order("weekly_xp_score", { ascending: false, nullsFirst: false })
    .limit(100);

  return (
    <SiteShell showSectionSwitcher={false}>
      <LeaderboardClient allTimeUsers={allTimeData || []} weeklyUsers={weeklyData || []} />
    </SiteShell>
  );
}
