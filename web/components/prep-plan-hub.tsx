"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import {
  getLearningPathPlan,
  getMachineCodingPathPlan,
  readStudyOnboarding,
  writeStudyOnboarding,
  STUDY_ONBOARDING_KEY,
  TIMELINE_OPTIONS,
  type StudyTimeline,
} from "@/lib/learning-path";
import {
  INTERVIEW_ROUNDS,
  type InterviewRound,
} from "@/lib/constants";
import { SHEET_PROBLEM_IDS } from "@/lib/sheet-ids";
import type { SheetKey, HldSheetKey } from "@/lib/types";
import { useLocalStorageMap } from "@/components/explorer/local-state";
import { isProgressCompleted } from "@/lib/progress-utils";
import { TrackStudyLoop } from "@/components/track-study-loop";
import { getTrack, isTrackKey, TRACKS, type TrackKey } from "@/lib/tracks";

type ProgressMap = Record<string, boolean | number>;

const HLD_SHEET_KEYS: HldSheetKey[] = ["arch25", "arch50", "arch75", "archAll"];

const FOUNDATION_CONCEPT_SLUGS = [
  "01-back-of-the-envelope-estimation",
  "04-scaling-0-to-1m-users",
  "05-consistent-hashing",
  "12-caching-patterns-and-invalidation",
  "31-system-design-interview-patterns",
  "32-api-contract-and-integration-design",
] as const;

const READING_STEPS = [
  { step: "1", label: "Requirements", detail: "Functional, non-functional, out of scope" },
  { step: "2", label: "Capacity estimates", detail: "Only the numbers that change a decision" },
  { step: "3", label: "High-level design", detail: "The key choice and the whiteboard" },
  { step: "4", label: "Deep dives", detail: "What breaks, and how you fix it" },
  { step: "5", label: "60-second recall", detail: "Check you can say it from memory" },
] as const;

function formatSheetLabel(key: string): string {
  if (key === "archAll") return "Arch All";
  if (key.startsWith("maco")) return key.replace("maco", "MaCo ");
  return key.replace("arch", "Arch ");
}

function countIds(progress: Record<string, boolean | number>, ids: readonly string[]): { done: number; total: number } {
  if (!ids.length) return { done: 0, total: 0 };
  const done = ids.filter((id) => isProgressCompleted(progress[id])).length;
  return { done, total: ids.length };
}

type PrepPlanHubProps = {
  conceptCount: number;
  problemCount: number;
  foundationConcepts: Array<{ slug: string; order: number; title: string }>;
  sheets: Array<{ key: string; name: string; description: string }>;
  macoProblemCount: number;
  macoPatternCount: number;
  macoSheets: Array<{ key: string; name: string; description: string; itemIds: string[] }>;
  trackPlans: Array<{ key: TrackKey; chapters: Array<{ number: number; title: string; slugs: string[] }> }>;
};

function TrackPlan({ plan, progress }: { plan: PrepPlanHubProps["trackPlans"][number]; progress: ProgressMap }) {
  const track = getTrack(plan.key);
  return (
    <>
      <section className="group-card stack-sm">
        <header className="group-head items-start">
          <div className="group-head-main flex-col !items-start gap-1">
            <p className="progress-label text-[var(--fg)] opacity-60">Chapter by chapter</p>
            <h2 className="text-xl font-bold tracking-tight text-[var(--fg)]">{track.title}</h2>
          </div>
          <Link prefetch={false} href={track.href} className="home-cta home-cta-secondary text-sm !py-2 !px-4 shrink-0">
            Open sheet →
          </Link>
        </header>
        <p className="text-sm text-[var(--muted)] max-w-2xl">{track.description}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 mt-4 pt-4 border-t border-[var(--line)]">
          {plan.chapters.map((chapter) => {
            const { done, total } = countIds(progress, chapter.slugs);
            return (
              <Link key={chapter.number} prefetch={false} href={`${track.href}#chapter-${chapter.number}`} className="group flex flex-col gap-1.5">
                <span className="text-xs font-bold text-[var(--muted)] group-hover:text-[var(--fg)] transition-colors">
                  {chapter.number}. {chapter.title}
                </span>
                <span className="text-xl font-mono font-medium text-[var(--fg)] mt-auto">
                  {done}<span className="text-[var(--muted)] text-sm ml-0.5">/{total}</span>
                </span>
                <div className="h-1 rounded-full bg-[var(--line)] overflow-hidden">
                  <div className="h-full rounded-full bg-[var(--fg)] transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
      <TrackStudyLoop track={track} />
    </>
  );
}

export function PrepPlanHub({
  conceptCount,
  problemCount,
  foundationConcepts,
  sheets,
  macoProblemCount,
  macoPatternCount,
  macoSheets,
  trackPlans,
}: PrepPlanHubProps) {
  const searchParams = useSearchParams();
  const roundParam = searchParams.get("round") as InterviewRound | null;
  const [activeRound, setActiveRound] = useState<InterviewRound>(roundParam || "system-design");
  const [timeline, setTimeline] = useState<StudyTimeline>("4-6w");
  const [hasPlan, setHasPlan] = useState(false);
  const [selectedRounds, setSelectedRounds] = useState<InterviewRound[] | null>(null);

  const hldProgress = useLocalStorageMap<ProgressMap>("hld-progress");
  const mcProgress = useLocalStorageMap<ProgressMap>("machine-coding-problems-progress");
  const aiInfraProgress = useLocalStorageMap<ProgressMap>("ai-infra-progress");
  const appliedAiProgress = useLocalStorageMap<ProgressMap>("applied-ai-progress");
  const trackProgress: Record<TrackKey, ProgressMap> = { "ai-infra": aiInfraProgress, "applied-ai": appliedAiProgress };

  const loadOnboarding = useCallback(() => {
    const state = readStudyOnboarding();
    if (state?.completed) {
      setTimeline(state.timeline);
      setHasPlan(true);
      if (state.rounds && state.rounds.length > 0) {
        setSelectedRounds(state.rounds);
        setActiveRound((prev) => (!roundParam && !state.rounds!.includes(prev)) ? state.rounds![0] : prev);
      }
    } else {
      setHasPlan(false);
      setSelectedRounds(null);
    }
  }, [roundParam]);

  useEffect(() => {
    loadOnboarding();
    window.addEventListener("tdr-study-onboarding-change", loadOnboarding);
    return () => window.removeEventListener("tdr-study-onboarding-change", loadOnboarding);
  }, [loadOnboarding]);

  useEffect(() => {
    if (roundParam && INTERVIEW_ROUNDS.some((r) => r.id === roundParam)) {
      setActiveRound(roundParam);
    }
  }, [roundParam]);

  const hldPlan = useMemo(() => getLearningPathPlan(timeline), [timeline]);
  const mcPlan = useMemo(() => getMachineCodingPathPlan(timeline), [timeline]);

  const hldSheetProgress = useMemo(
    () =>
      HLD_SHEET_KEYS.map((key) => ({
        key,
        label: formatSheetLabel(key),
        ...countIds(hldProgress, SHEET_PROBLEM_IDS[key]),
        href: `/system-design/sheets/${key}`,
      })),
    [hldProgress],
  );

  const mcSheetProgress = useMemo(
    () =>
      macoSheets.map((sheet) => ({
        key: sheet.key,
        label: formatSheetLabel(sheet.key),
        ...countIds(mcProgress, sheet.itemIds),
        href: `/machine-coding/sheets/${sheet.key}`,
      })),
    [mcProgress, macoSheets],
  );

  const resetPlan = () => {
    window.dispatchEvent(new CustomEvent("tdr-open-wizard"));
  };

  return (
    <div className="stack-lg" style={{ marginTop: "1.5rem" }}>
      <header className="sheet-hero stack-sm">
        <div className="sheet-heading">
          <p className="eyebrow">Interview Prep</p>
          <h1 className="sheet-title">Your prep plan</h1>
        </div>
        <p className="lead sheet-subtitle">
          A curated path across interview rounds — not a reading list. Pick a round, follow the steps,
          and track progress on sheets while you practice.
        </p>
      </header>

      {/* Round tabs */}
      <div className="flex justify-center mb-6">
        <div
          className="inline-flex flex-wrap gap-2 p-1.5 rounded-full border border-[var(--line)] bg-[color-mix(in_srgb,var(--bg-panel),transparent_8%)]"
          role="tablist"
          aria-label="Interview rounds"
        >
        {INTERVIEW_ROUNDS.filter(r => !selectedRounds || selectedRounds.includes(r.id)).map((round) => {
          const selected = activeRound === round.id;
          return (
            <button
              key={round.id}
              type="button"
              role="tab"
              aria-selected={selected}
              disabled={!round.available}
              onClick={() => round.available && setActiveRound(round.id)}
              className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors border ${
                selected
                  ? "bg-[color-mix(in_srgb,var(--accent-2),transparent_88%)] text-[var(--accent-2)] shadow-sm border-[color-mix(in_srgb,var(--accent-2),transparent_50%)] cursor-pointer"
                  : round.available
                    ? "border-transparent text-[var(--muted)] hover:text-[var(--accent-2)] hover:bg-[color-mix(in_srgb,var(--accent-2),transparent_95%)] cursor-pointer"
                    : "border-transparent text-[var(--muted)] opacity-50 cursor-not-allowed"
              }`}
            >
              {round.shortLabel}
              {!round.available ? (
                <span className="ml-1.5 text-[9px] uppercase tracking-wider font-bold opacity-70">Soon</span>
              ) : null}
            </button>
          );
        })}
        </div>
      </div>

      {activeRound === "behavioral" ? (
        <section className="group-card text-center stack-sm">
          <p className="text-lg font-bold">Behavioral prep is coming soon</p>
          <p className="text-sm text-[var(--muted)] max-w-md mx-auto">
            STAR story frameworks and leadership-principle drills will live here alongside your HLD and LLD plans.
          </p>
        </section>
      ) : null}

      {activeRound === "system-design" ? (
        <>
          {hasPlan ? (
            <section className="group-card stack-sm">
              <header className="group-head items-start">
                <div className="group-head-main flex-col !items-start gap-1">
                  <p className="progress-label text-[var(--fg)] opacity-60">Your plan</p>
                  <h2 className="text-xl font-bold tracking-tight text-[var(--fg)]">{hldPlan.title}</h2>
                </div>
                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-3 shrink-0">
                  <Link
                    prefetch={false}
                    href={hldPlan.primaryHref}
                    className="home-cta home-cta-secondary text-sm !py-2 !px-4"
                  >
                    Continue {formatSheetLabel(hldPlan.primarySheet)} →
                  </Link>
                  <button
                    type="button"
                    onClick={resetPlan}
                    className="text-xs text-[var(--muted)] hover:text-[var(--fg)] underline cursor-pointer"
                  >
                    Change timeline
                  </button>
                </div>
              </header>
              <p className="text-sm text-[var(--muted)] max-w-2xl">{hldPlan.summary}</p>
              
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 mt-4 pt-4 border-t border-[var(--line)]">
                {hldSheetProgress.map((row) => {
                  const pct = row.total ? Math.round((row.done / row.total) * 100) : 0;
                  return (
                    <Link
                      key={row.key}
                      prefetch={false}
                      href={row.href}
                      className="group flex flex-col gap-1.5"
                    >
                      <span className="text-xs font-bold uppercase tracking-widest text-[var(--muted)] group-hover:text-[var(--fg)] transition-colors">{row.label}</span>
                      <span className="text-xl font-mono font-medium text-[var(--fg)]">{row.done}<span className="text-[var(--muted)] text-sm ml-0.5">/{row.total}</span></span>
                      <div className="h-1 rounded-full bg-[var(--line)] overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-[var(--fg)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="group-card stack-sm text-center border-dashed">
              <p className="text-sm text-[var(--muted)] mb-2">
                No saved plan yet. The setup wizard will help you build a personalized path based on your available time.
              </p>
              <button
                type="button"
                className="home-cta home-cta-secondary mx-auto text-sm !px-5 !py-2.5 cursor-pointer"
                onClick={resetPlan}
              >
                Open Setup Wizard
              </button>
            </section>
          )}

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">How to read one article in ~20 minutes</h2>
            <p className="text-sm text-[var(--muted)]">
              Read through the whiteboard on the first pass. Return for deep dives and senior depth when you practise mock interviews.
            </p>
            <ol className="list-decimal pl-5 space-y-2 text-sm mt-2 text-[var(--muted)]">
              {READING_STEPS.map((row) => (
                <li key={row.step}>
                  <strong className="text-[var(--fg)]">{row.label}</strong> — {row.detail}
                </li>
              ))}
            </ol>
          </section>

          <div className="grouped-stack">
            <section className="group-card stack-sm">
              <header className="group-head">
                <div className="group-head-main">
                  <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                    1
                  </span>
                  <h2 className="text-xl font-bold inline">Week 1 — Foundations</h2>
                </div>
              </header>
              <p className="text-sm text-muted">
                Read these six concepts before Arch 25. They recur across most HLD problems.
              </p>
              <ul className="space-y-2 mt-3">
                {foundationConcepts.map((concept) => (
                  <li key={concept.slug}>
                    <Link
                      prefetch={false}
                      href={`/system-design/core-concepts/${concept.slug}`}
                      className="text-sm font-medium text-[var(--accent-2)] hover:underline"
                    >
                      #{concept.order} {concept.title}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link prefetch={false} href="/system-design/core-concepts" className="text-sm font-bold text-[var(--accent-2)] mt-4 inline-block">
                Browse all {conceptCount} core concepts →
              </Link>
            </section>

            {sheets
              .filter((s) => s.key !== "archAll")
              .map((sheet, index) => (
                <section key={sheet.key} className="group-card stack-sm">
                  <header className="group-head">
                    <div className="group-head-main">
                      <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                        {index + 2}
                      </span>
                      <h2 className="text-xl font-bold inline">
                        Weeks {index === 0 ? "2–4" : index === 1 ? "5–8" : "9–12"} — {sheet.name}
                      </h2>
                    </div>
                  </header>
                  <p className="text-sm text-muted">{sheet.description}</p>
                  <Link
                    prefetch={false}
                    href={`/system-design/sheets/${sheet.key}`}
                    className="text-sm font-bold text-[var(--accent-2)] mt-3 inline-block"
                  >
                    Open {sheet.name} sheet →
                  </Link>
                </section>
              ))}

            <section className="group-card stack-sm">
              <header className="group-head">
                <div className="group-head-main">
                  <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                    5
                  </span>
                  <h2 className="text-xl font-bold inline">Full archive — Arch All</h2>
                </div>
              </header>
              <p className="text-sm text-muted">
                Every problem including variants and specialization topics (AI stack, fintech, geo, ML infra).
              </p>
              <Link prefetch={false} href="/system-design/sheets/archAll" className="text-sm font-bold text-[var(--accent-2)] mt-3 inline-block">
                Explore all {problemCount} problems →
              </Link>
            </section>
          </div>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Overlapping problems: read the essential one first</h2>
            <ul className="text-sm space-y-2 mt-2 text-[var(--muted)]">
              <li>
                Start with <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">News Feed</Link> (essential), then read <Link prefetch={false} href="/system-design/problems/08-twitter-timeline" className="content-internal-link">Twitter Timeline</Link> (variant: 280 chars, hybrid fan-out).
              </li>
              <li>
                Start with <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes</Link> (live stream), then read <Link prefetch={false} href="/system-design/problems/42-like-count-high-profile" className="content-internal-link">Like Count</Link> (static post at celebrity scale).
              </li>
              <li>
                Start with <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link> (storage and multi-hop), then read <Link prefetch={false} href="/system-design/problems/52-follower-following-system" className="content-internal-link">Follower and Following</Link> (API and celebrity scaling).
              </li>
              <li>
                Start with <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet</Link> (product UX), then read <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> (double-entry and compliance).
              </li>
              <li>
                Start with <Link prefetch={false} href="/system-design/problems/45-tiktok" className="content-internal-link">TikTok</Link> (watch-time feed), then read <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link> (generic CTR ranking).
              </li>
            </ul>
          </section>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Platform &amp; infra track</h2>
            <p className="text-sm text-[var(--muted)]">DevOps / platform engineering interviews — read from Arch All after Arch 50.</p>
            <ul className="text-sm space-y-1 mt-2 text-[var(--muted)]">
              <li>
                <Link prefetch={false} href="/system-design/problems/107-code-hosting-platform-github" className="text-[var(--fg)] hover:underline font-medium">
                  #107 Git Hosting (GitHub)
                </Link>
                {" → "}
                <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="text-[var(--fg)] hover:underline font-medium">
                  #118 CI/CD (GitLab / Actions)
                </Link>
                {" → "}
                <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="text-[var(--fg)] hover:underline font-medium">
                  #119 Kubernetes Control Plane
                </Link>
              </li>
            </ul>
          </section>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Applied AI systems track</h2>
            <p className="text-sm text-[var(--muted)]">For AI-forward companies — read after Arch 50 or cherry-pick from Arch 75.</p>
            <ul className="text-sm space-y-1 mt-2 text-[var(--muted)]">
              <li>
                <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="text-[var(--fg)] hover:underline font-medium">
                  #108 LLM Chat
                </Link>
                {" · "}
                <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="text-[var(--fg)] hover:underline font-medium">
                  #109 Local IDE Copilot
                </Link>
                {" · "}
                <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="text-[var(--fg)] hover:underline font-medium">
                  #114 Cloud Agent
                </Link>
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="text-[var(--fg)] hover:underline font-medium">
                  #111 Document Q&A (RAG)
                </Link>
                {" · "}
                <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="text-[var(--fg)] hover:underline font-medium">
                  #113 Vector DB
                </Link>
              </li>
            </ul>
          </section>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Recommended path steps</h2>
            <ol className="list-decimal pl-5 space-y-2 text-sm mt-2 text-[var(--muted)]">
              {hldPlan.steps.map((s) => (
                <li key={s.href}>
                  <Link prefetch={false} href={s.href} className="font-semibold text-[var(--fg)] hover:underline">
                    {s.label}
                  </Link>
                  <span> — {s.description}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}

      {isTrackKey(activeRound)
        ? trackPlans
            .filter((plan) => plan.key === activeRound)
            .map((plan) => <TrackPlan key={plan.key} plan={plan} progress={trackProgress[plan.key]} />)
        : null}

      {activeRound === "machine-coding" ? (
        <>
          {hasPlan ? (
            <section className="group-card stack-sm">
              <header className="group-head items-start">
                <div className="group-head-main flex-col !items-start gap-1">
                  <p className="progress-label text-[var(--fg)] opacity-60">Your plan</p>
                  <h2 className="text-xl font-bold tracking-tight text-[var(--fg)]">{mcPlan.title}</h2>
                </div>
                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-3 shrink-0">
                  <Link
                    prefetch={false}
                    href={mcPlan.primaryHref}
                    className="home-cta home-cta-secondary text-sm !py-2 !px-4"
                  >
                    Continue {formatSheetLabel(mcPlan.primarySheet)} →
                  </Link>
                  <button
                    type="button"
                    onClick={resetPlan}
                    className="text-xs text-[var(--muted)] hover:text-[var(--fg)] underline cursor-pointer"
                  >
                    Change timeline
                  </button>
                </div>
              </header>
              <p className="text-sm text-[var(--muted)] max-w-2xl">{mcPlan.summary}</p>
              
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 mt-4 pt-4 border-t border-[var(--line)]">
                {mcSheetProgress.map((row) => {
                  const pct = row.total ? Math.round((row.done / row.total) * 100) : 0;
                  return (
                    <Link
                      key={row.key}
                      prefetch={false}
                      href={row.href}
                      className="group flex flex-col gap-1.5"
                    >
                      <span className="text-xs font-bold uppercase tracking-widest text-[var(--muted)] group-hover:text-[var(--fg)] transition-colors">{row.label}</span>
                      <span className="text-xl font-mono font-medium text-[var(--fg)]">{row.done}<span className="text-[var(--muted)] text-sm ml-0.5">/{row.total}</span></span>
                      <div className="h-1 rounded-full bg-[var(--line)] overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full bg-[var(--fg)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="group-card stack-sm text-center border-dashed">
              <p className="text-sm text-[var(--muted)] mb-2">
                No saved plan yet. The setup wizard will help you build a personalized path based on your available time.
              </p>
              <button
                type="button"
                className="home-cta home-cta-secondary mx-auto text-sm !px-5 !py-2.5 cursor-pointer"
                onClick={resetPlan}
              >
                Open Setup Wizard
              </button>
            </section>
          )}

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">How to approach a machine coding round in 90 mins</h2>
            <p className="text-sm text-[var(--muted)]">
              Machine coding is about extensible, working code. Follow these steps to maximize your signal.
            </p>
            <ol className="list-decimal pl-5 space-y-2 text-sm mt-2 text-[var(--muted)]">
              <li><strong className="text-[var(--fg)]">Setup &amp; Scope</strong> — Confirm edge cases and constraints (10 min).</li>
              <li><strong className="text-[var(--fg)]">Class Diagram</strong> — Define entities and relationships before coding (15 min).</li>
              <li><strong className="text-[var(--fg)]">Core Implementation</strong> — Write clean, working code for main use cases (40 min).</li>
              <li><strong className="text-[var(--fg)]">Extensibility &amp; Patterns</strong> — Apply design patterns where needed (15 min).</li>
              <li><strong className="text-[var(--fg)]">Concurrency</strong> — Handle multi-threading and race conditions (10 min).</li>
            </ol>
          </section>

          <div className="grouped-stack">
            <section className="group-card stack-sm">
              <header className="group-head">
                <div className="group-head-main">
                  <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                    1
                  </span>
                  <h2 className="text-xl font-bold inline">Week 1 — Core Design Patterns</h2>
                </div>
              </header>
              <p className="text-sm text-muted">
                Review Creational, Structural, and Behavioral patterns before jumping into the code.
              </p>
              <Link prefetch={false} href="/machine-coding/design-patterns" className="text-sm font-bold text-[var(--accent-2)] mt-4 inline-block">
                Browse {macoPatternCount} Design Patterns →
              </Link>
            </section>

            {macoSheets
              .filter((s) => s.key !== "macoAll")
              .map((sheet, index) => (
                <section key={sheet.key} className="group-card stack-sm">
                  <header className="group-head">
                    <div className="group-head-main">
                      <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                        {index + 2}
                      </span>
                      <h2 className="text-xl font-bold inline">
                        Weeks {index === 0 ? "2–4" : "5–8"} — {sheet.name}
                      </h2>
                    </div>
                  </header>
                  <p className="text-sm text-muted">{sheet.description}</p>
                  <Link
                    prefetch={false}
                    href={`/machine-coding/sheets/${sheet.key}`}
                    className="text-sm font-bold text-[var(--accent-2)] mt-3 inline-block"
                  >
                    Open {sheet.name} sheet →
                  </Link>
                </section>
              ))}

            <section className="group-card stack-sm">
              <header className="group-head">
                <div className="group-head-main">
                  <span className="step-number inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--fg)] text-[var(--bg)] text-sm font-semibold mr-3">
                    4
                  </span>
                  <h2 className="text-xl font-bold inline">Full archive — MaCo All</h2>
                </div>
              </header>
              <p className="text-sm text-muted">
                Every problem including specific industry tracks (games, concurrent structures, distributed systems).
              </p>
              <Link prefetch={false} href="/machine-coding/sheets/macoAll" className="text-sm font-bold text-[var(--accent-2)] mt-3 inline-block">
                Explore all {macoProblemCount} problems →
              </Link>
            </section>
          </div>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Overlapping problems — practice the root problem first</h2>
            <ul className="text-sm space-y-2 mt-2 text-[var(--muted)]">
              <li>
                <strong className="text-[var(--fg)]">Tic-Tac-Toe</strong> (state + turns) → <strong className="text-[var(--fg)]">Connect 4 / Chess</strong> (complex validation, variant rules)
              </li>
              <li>
                <strong className="text-[var(--fg)]">Parking Lot</strong> (allocation strategy) → <strong className="text-[var(--fg)]">Hotel Booking</strong> (interval reservations)
              </li>
              <li>
                <strong className="text-[var(--fg)]">Snake and Ladder</strong> (dice + linear movement) → <strong className="text-[var(--fg)]">Ludo</strong> (multi-token movement)
              </li>
              <li>
                <strong className="text-[var(--fg)]">Splitwise</strong> (graphs + simplification) → <strong className="text-[var(--fg)]">Expense Tracker</strong> (basic ledgers)
              </li>
            </ul>
          </section>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Specialization: Multi-threading &amp; Concurrency</h2>
            <p className="text-sm text-[var(--muted)]">For roles demanding strong thread-safe data structure implementations.</p>
            <ul className="text-sm space-y-1 mt-2 text-[var(--muted)]">
              <li>
                <span className="text-[var(--fg)] font-medium">Thread-safe Hashmap</span>
                {" → "}
                <span className="text-[var(--fg)] font-medium">Blocking Queue</span>
                {" → "}
                <span className="text-[var(--fg)] font-medium">Custom Thread Pool</span>
              </li>
            </ul>
          </section>

          <section className="group-card stack-sm">
            <h2 className="text-lg font-bold text-[var(--fg)]">Recommended path steps</h2>
            <ol className="list-decimal pl-5 space-y-2 text-sm mt-2 text-[var(--muted)]">
              {mcPlan.steps.map((s) => (
                <li key={s.href}>
                  <Link prefetch={false} href={s.href} className="font-semibold text-[var(--fg)] hover:underline">
                    {s.label}
                  </Link>
                  <span> — {s.description}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}

      <div className="flex flex-wrap gap-4 pt-2">
        <Link prefetch={false} href="/system-design/sheets/arch25" className="home-cta home-cta-secondary">
          System Design sheets
        </Link>
        <Link prefetch={false} href="/machine-coding/sheets/maco30" className="home-cta home-cta-secondary">
          Machine Coding sheets
        </Link>
        {TRACKS.map((track) => (
          <Link key={track.key} prefetch={false} href={track.href} className="home-cta home-cta-secondary">
            {track.name} sheet
          </Link>
        ))}
        <Link prefetch={false} href="/guide" className="home-cta home-cta-secondary">
          Study guide
        </Link>
      </div>
    </div>
  );
}
