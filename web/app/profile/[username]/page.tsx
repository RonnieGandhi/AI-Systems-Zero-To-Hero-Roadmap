import { cache } from "react";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import Link from "@/components/link";
import { getAllCoreConcepts, getAllProblems } from "@/lib/content";
import {
  getAllMachineCodingDesignPatterns,
  getAllMachineCodingProblems,
} from "@/lib/machine-coding-content";
import { getTrackTopics } from "@/lib/track-content";
import { TRACKS } from "@/lib/tracks";
import { ProfileHeader } from "./profile-header";
import { ProfileHeatmap } from "./profile-heatmap";
import { SiteShell } from "@/components/site-shell";
import {
  computeUserStatsFromProgress,
  getProgressTimestamp,
  isProgressCompleted,
} from "@/lib/progress-utils";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

// Cache indefinitely at the Edge; invalidated on demand via revalidatePath when progress or username changes.
export const revalidate = false;
export const dynamicParams = true;

// Pre-render active/top profiles at build time to eliminate cold SSR hits from crawlers.
export async function generateStaticParams() {
  if (!supabase) return [];
  try {
    const { data } = await supabase
      .from("users")
      .select("username")
      .not("username", "is", null)
      .order("xp_score", { ascending: false, nullsFirst: false })
      .limit(50);

    return (data || [])
      .filter((u): u is { username: string } => typeof u.username === "string" && u.username.length > 0)
      .map((u) => ({ username: u.username }));
  } catch {
    return [];
  }
}

const getProfileUser = cache(async (username: string) => {
  if (!supabase) return null;
  const { data } = await supabase
    .from("users")
    .select("id, name, username, image_url, progress, created_at")
    .eq("username", username)
    .single();
  return data;
});

interface ProfileProps {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({ params }: ProfileProps): Promise<Metadata> {
  const { username } = await params;
  if (!supabase) return { title: "Profile not found" };

  const user = await getProfileUser(username);

  if (!user) return { title: "Profile not found" };

  return {
    title: `${user.name}'s Profile | The Design Round`,
    robots: { index: false, follow: true },
    alternates: { canonical: `https://thedesignround.com/profile/${username}` },
    description: `Check out ${user.name}'s system design and machine coding progress on The Design Round.`,
  };
}

export default async function ProfilePage({ params }: ProfileProps) {
  // Opt out of caching entirely when running locally for instant updates
  if (process.env.NODE_ENV === "development") {
    noStore();
  }

  const { username } = await params;

  if (!supabase) {
    return (
      <SiteShell showSectionSwitcher={false}>
        <div className="max-w-4xl mx-auto px-6 py-20 text-center w-full">
          <h1 className="text-2xl font-bold text-[var(--fg)]">Database not configured</h1>
        </div>
      </SiteShell>
    );
  }

  // 1. Fetch user data (shared with generateMetadata via React cache)
  const user = await getProfileUser(username);

  if (!user) {
    notFound();
  }

  const publicUser = {
    id: user.id,
    name: user.name,
    username: user.username,
    image_url: user.image_url,
    created_at: user.created_at,
  };

  // 2. Parse progress and stats
  const rawProgress = user.progress || {};
  const stats = computeUserStatsFromProgress(rawProgress);

  const activityTimestamps: number[] = [];
  Object.entries(rawProgress).forEach(([key, subMap]) => {
    if (key.endsWith("-progress") && typeof subMap === "object" && subMap !== null) {
      Object.values(subMap).forEach((val) => {
        if (!val) return;
        const ts = getProgressTimestamp(val as any);
        if (ts) activityTimestamps.push(ts);
      });
    }
  });

  const allHldProblems = getAllProblems();
  const allCoreConcepts = getAllCoreConcepts();
  const allMcProblems = getAllMachineCodingProblems();
  const allMcPatterns = getAllMachineCodingDesignPatterns();
  const problemsSolvedCount = stats.sysDesignSolved + stats.mcSolved;
  const theoryCompletedCount = stats.coreSolved + stats.patternsSolved;
  const trackSolved = { "ai-infra": stats.aiInfraSolved, "applied-ai": stats.appliedAiSolved };
  const trackSources = TRACKS.map((track) => ({
    progressKey: `${track.key}-progress`,
    typeLabel: track.name,
    lookup: new Map(
      getTrackTopics(track.key).map((topic) => [
        topic.slug,
        { title: topic.title, href: `${track.href}/${topic.slug}` },
      ]),
    ),
  }));

  type SolvedItemEntry = {
    key: string;
    title: string;
    href: string;
    typeLabel: string;
    completedAt: number | null;
  };

  const hldLookup = new Map<string, { title: string; href: string }>();
  for (const p of allHldProblems) {
    const entry = { title: p.title, href: `/system-design/problems/${p.slug}` };
    hldLookup.set(p.id, entry);
    hldLookup.set(p.slug, entry);
  }

  const mcLookup = new Map<string, { title: string; href: string }>();
  for (const p of allMcProblems) {
    const entry = { title: p.title, href: `/machine-coding/problems/${p.slug}` };
    mcLookup.set(p.id, entry);
    mcLookup.set(p.slug, entry);
  }

  const categorySources: Array<{
    progressKey: string;
    typeLabel: string;
    lookup: Map<string, { title: string; href: string }>;
  }> = [
      {
        progressKey: "hld-progress",
        typeLabel: "System Design",
        lookup: hldLookup,
      },
      {
        progressKey: "machine-coding-problems-progress",
        typeLabel: "Machine Coding",
        lookup: mcLookup,
      },
      ...trackSources,
    ];

  const recentSolved: SolvedItemEntry[] = [];
  const seenHrefs = new Set<string>();
  for (const { progressKey, typeLabel, lookup } of categorySources) {
    const subMap = rawProgress[progressKey];
    if (!subMap || typeof subMap !== "object") continue;
    for (const [id, val] of Object.entries(subMap)) {
      if (!isProgressCompleted(val as any)) continue;
      const meta = lookup.get(id);
      if (!meta || seenHrefs.has(meta.href)) continue;
      seenHrefs.add(meta.href);
      recentSolved.push({
        key: `${progressKey}:${id}`,
        title: meta.title,
        href: meta.href,
        typeLabel,
        completedAt: getProgressTimestamp(val as any),
      });
    }
  }

  recentSolved.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const lastTenSolved = recentSolved.slice(0, 10);

  return (
    <SiteShell showSectionSwitcher={false}>
      <div className="w-full flex flex-col items-center">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-12 lg:py-20 flex flex-col gap-10">

          {/* Header Section */}
          <ProfileHeader
            user={publicUser}
            tier={stats.badge}
          />

          {/* Stats Section */}
          <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 border border-[var(--line)]">
            <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
              </div>
              Progress Stats
            </h2>
            <div className="flex flex-col gap-4 mt-2">
              <div className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-6 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)]">
                <span className="text-[var(--muted)] text-sm font-medium tracking-wide uppercase mb-1">Total Completed</span>
                <span className="text-4xl font-bold text-[var(--primary)]">{stats.totalSolved}</span>
                <span className="text-xs text-[var(--muted)] mt-2 font-medium">
                  {problemsSolvedCount} {problemsSolvedCount === 1 ? "problem" : "problems"} · {theoryCompletedCount} concepts &amp; patterns · {stats.aiInfraSolved + stats.appliedAiSolved} AI topics
                </span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <span className="text-[var(--muted)] text-xs sm:text-sm font-medium tracking-wide uppercase mb-2 text-center">System Design</span>
                  <span className="text-2xl sm:text-3xl font-bold text-[var(--fg)]">{stats.sysDesignSolved} <span className="text-base sm:text-lg text-[var(--muted)]">/ {allHldProblems.length}</span></span>
                </div>
                <div className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <span className="text-[var(--muted)] text-xs sm:text-sm font-medium tracking-wide uppercase mb-2 text-center">Machine Coding</span>
                  <span className="text-2xl sm:text-3xl font-bold text-[var(--fg)]">{stats.mcSolved} <span className="text-base sm:text-lg text-[var(--muted)]">/ {allMcProblems.length}</span></span>
                </div>
                <div className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <span className="text-[var(--muted)] text-xs sm:text-sm font-medium tracking-wide uppercase mb-2 text-center">Core Concepts</span>
                  <span className="text-2xl sm:text-3xl font-bold text-[var(--fg)]">{stats.coreSolved} <span className="text-base sm:text-lg text-[var(--muted)]">/ {allCoreConcepts.length}</span></span>
                </div>
                <div className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <span className="text-[var(--muted)] text-xs sm:text-sm font-medium tracking-wide uppercase mb-2 text-center">Design Patterns</span>
                  <span className="text-2xl sm:text-3xl font-bold text-[var(--fg)]">{stats.patternsSolved} <span className="text-base sm:text-lg text-[var(--muted)]">/ {allMcPatterns.length}</span></span>
                </div>
                {TRACKS.map((track) => (
                  <div key={track.key} className="bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                    <span className="text-[var(--muted)] text-xs sm:text-sm font-medium tracking-wide uppercase mb-2 text-center">{track.name}</span>
                    <span className="text-2xl sm:text-3xl font-bold text-[var(--fg)]">{trackSolved[track.key]} <span className="text-base sm:text-lg text-[var(--muted)]">/ {getTrackTopics(track.key).length}</span></span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Heatmap Section */}
          <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 border border-[var(--line)] overflow-hidden">
            <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
              </div>
              Activity Graph
            </h2>
            <div className="mt-2 bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl p-6 w-full max-w-full">
              <ProfileHeatmap timestamps={activityTimestamps} />
            </div>
          </div>

          {/* Recently Solved Section */}
          <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 border border-[var(--line)]">
            <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>
              </div>
              Recent
            </h2>
            {lastTenSolved.length === 0 ? (
              <div className="mt-2 bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl p-6 text-center text-sm text-[var(--muted)]">
                No problems solved yet.
              </div>
            ) : (
              <ul className="mt-2 bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl divide-y divide-[var(--line)] overflow-hidden">
                {lastTenSolved.map((item) => {
                  const solvedDate = item.completedAt
                    ? new Date(item.completedAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })
                    : null;

                  return (
                    <li key={item.key}>
                      <Link
                        prefetch={false}
                        href={item.href}
                        className="group flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-3.5 hover:bg-[color-mix(in_srgb,var(--primary),transparent_94%)] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="shrink-0 text-[var(--primary)]"
                            aria-hidden="true"
                          >
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                          <span className="font-medium text-[var(--fg)] group-hover:text-[var(--primary)] transition-colors truncate">
                            {item.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 pl-7 sm:pl-0">
                          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[color-mix(in_srgb,var(--line),transparent_40%)] text-[var(--muted)] border border-[var(--line)]">
                            {item.typeLabel}
                          </span>
                          {solvedDate && (
                            <span className="text-xs text-[var(--muted)] tabular-nums min-w-[82px] text-right">
                              {solvedDate}
                            </span>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
