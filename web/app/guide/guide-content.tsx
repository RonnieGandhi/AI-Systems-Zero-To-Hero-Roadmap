"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "@/components/link";
import { INTERVIEW_ROUNDS, type InterviewRound } from "@/lib/constants";
import { useSearchParams } from "next/navigation";
import { readStudyOnboarding } from "@/lib/learning-path";
import { TrackStudyLoop } from "@/components/track-study-loop";
import { getTrack, isTrackKey } from "@/lib/tracks";

export function GuideContent() {
  const searchParams = useSearchParams();
  const roundParam = searchParams.get("round") as InterviewRound | null;
  const [activeRound, setActiveRound] = useState<InterviewRound>(roundParam || "system-design");
  const [selectedRounds, setSelectedRounds] = useState<InterviewRound[] | null>(null);

  const loadOnboarding = useCallback(() => {
    const state = readStudyOnboarding();
    if (state?.completed && state.rounds && state.rounds.length > 0) {
      setSelectedRounds(state.rounds);
      setActiveRound((prev) => (!roundParam && !state.rounds!.includes(prev)) ? state.rounds![0] : prev);
    } else {
      setSelectedRounds(null);
    }
  }, [roundParam]);

  useEffect(() => {
    loadOnboarding();
    window.addEventListener("tdr-study-onboarding-change", loadOnboarding);
    return () => window.removeEventListener("tdr-study-onboarding-change", loadOnboarding);
  }, [loadOnboarding]);

  return (
    <>
      <div className="flex justify-center mb-10">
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
              onClick={() => setActiveRound(round.id)}
              role="tab"
              aria-selected={selected}
              className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors border ${
                selected
                  ? "bg-[color-mix(in_srgb,var(--accent-2),transparent_88%)] text-[var(--accent-2)] shadow-sm border-[color-mix(in_srgb,var(--accent-2),transparent_50%)] cursor-pointer pointer-events-none"
                  : round.available
                    ? "border-transparent text-[var(--muted)] hover:text-[var(--accent-2)] hover:bg-[color-mix(in_srgb,var(--accent-2),transparent_95%)] cursor-pointer"
                    : "border-transparent text-[var(--muted)] opacity-50 pointer-events-none"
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

      {isTrackKey(activeRound) ? (
        <div className="flex flex-col gap-6">
          <TrackStudyLoop track={getTrack(activeRound)} />
          <Link prefetch={false} href={getTrack(activeRound).href} className="home-cta home-cta-secondary self-start">
            Open the {getTrack(activeRound).name} sheet
          </Link>
        </div>
      ) : activeRound === "system-design" ? (
        <div className="flex flex-col gap-6">
          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)]">Study Strategy by Time Available</h2>
            <div className="overflow-x-auto mb-4 border border-[var(--line)] rounded-lg">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-[color-mix(in_srgb,var(--bg-panel),transparent_40%)]">
                    <th className="border-b border-r border-[var(--line)] p-3 text-left text-sm font-semibold text-[var(--fg)] w-32">Time</th>
                    <th className="border-b border-[var(--line)] p-3 text-left text-sm font-semibold text-[var(--fg)]">Focus</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">1 week</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">Core concepts on estimation, scaling, consistent hashing, caching and interview patterns, plus the first 10 problems of Arch 25</td>
                  </tr>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">2–3 weeks</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">Complete Arch 25 sheet (25 problems)</td>
                  </tr>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">4–6 weeks</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">Arch 50 — senior depth + fintech (#112)</td>
                  </tr>
                  <tr>
                    <td className="border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">8+ weeks</td>
                    <td className="border-[var(--line)] p-3 text-sm text-[var(--muted)]">Arch 75 + Arch All variants (AI stack #108–#115, security #116)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-sm text-[var(--muted)] mt-4 leading-relaxed">
              <strong className="text-[var(--fg)] font-semibold">Per-problem approach (~20 min first pass):</strong> 30-second answer → Requirements → Whiteboard → Capacity → Deep dives → 60-second recall. See the{" "}
              <Link href="/prep-plan" className="text-[var(--accent-2)] hover:underline font-medium">Prep Plan</Link> hub for curated learning paths across interview rounds.
            </p>
            <p className="text-sm text-[var(--muted)] mt-2 leading-relaxed">
              <strong className="text-[var(--fg)] font-semibold">Mock interview prep (45 min):</strong> Draw the HLD from memory first, read the file to note what you missed, focus on Fault Tolerance + Deep Dives + Interview Guide, and say the trade-offs aloud.
            </p>
          </section>

          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)]">45-Minute Interview Execution Framework</h2>
            <div className="flex flex-col gap-2">
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 0–5:</strong> Clarify requirements. Ask about scale. State assumptions.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 5–10:</strong> Back-of-envelope capacity estimation.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 10–20:</strong> High-level design. Draw the system.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 20–30:</strong> Deep dive 1–2 components.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 30–40:</strong> Bottlenecks + scaling.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 40–45:</strong> Questions.</p>
            </div>
          </section>

          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)]">Top 10 Concepts That Span Multiple Problems</h2>
            <ul className="flex flex-col gap-2.5">
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Consistent Hashing:</strong> KV Store, Distributed Cache, Message Broker, CDN</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Fan-out strategies:</strong> News Feed, Twitter, Instagram, Notification System</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Idempotency keys:</strong> Payment, Rate Limiter, Job Scheduler, CDC Pipeline</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">CAP Theorem applied:</strong> KV Store, Chat, Distributed Cache, Consensus</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Redis patterns:</strong> Typeahead, Rate Limiter, Live Reactions, Leaderboard</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Kafka patterns:</strong> Message Broker, Stream Processing, CDC, Analytics</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Saga pattern vs 2PC:</strong> Payment, Ticketing, Order Management, Digital Wallet</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Geospatial indexing:</strong> Uber, Proximity, Geofencing, Food Delivery</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">JWT + token revocation:</strong> Auth, any problem involving user sessions</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-[var(--accent-2)] font-bold opacity-60">•</span> <span><strong className="text-[var(--fg)] font-semibold">Write-ahead log (WAL):</strong> Stock Exchange, CDC, Event Sourcing, any durability question</span></li>
            </ul>
          </section>

          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500/80"></span>
              Red Flags Interviewers Watch For
            </h2>
            <ul className="flex flex-col gap-2.5">
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">No scale reasoning</strong> — saying "use a database" without sharding, indexing, or query pattern discussion.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">No failure handling</strong> — happy path only, never mentioning what happens when a node dies.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Over-engineering</strong> — proposing Kafka + Flink + Redis + Cassandra for a problem that needs a CRUD app.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Technology namedropping</strong> — "just use Elasticsearch" without explaining why or how it's configured.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Ignoring consistency trade-offs</strong> — not acknowledging the CAP trade-off you're making.</span></li>
            </ul>
          </section>
        </div>
      ) : activeRound === "machine-coding" ? (
        <div className="flex flex-col gap-6">
          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)]">Study Strategy by Time Available</h2>
            <div className="overflow-x-auto mb-4 border border-[var(--line)] rounded-lg">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-[color-mix(in_srgb,var(--bg-panel),transparent_40%)]">
                    <th className="border-b border-r border-[var(--line)] p-3 text-left text-sm font-semibold text-[var(--fg)] w-32">Time</th>
                    <th className="border-b border-[var(--line)] p-3 text-left text-sm font-semibold text-[var(--fg)]">Focus</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">1 week</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">Design Patterns (Creational & Structural) + MaCo 30 (first 10 problems)</td>
                  </tr>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">2–3 weeks</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">Complete MaCo 30 sheet (30 problems) + all core patterns</td>
                  </tr>
                  <tr>
                    <td className="border-b border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">4–6 weeks</td>
                    <td className="border-b border-[var(--line)] p-3 text-sm text-[var(--muted)]">MaCo 60 — complex class relations + multithreading</td>
                  </tr>
                  <tr>
                    <td className="border-r border-[var(--line)] p-3 text-sm text-[var(--fg)] font-medium">8+ weeks</td>
                    <td className="border-[var(--line)] p-3 text-sm text-[var(--muted)]">MaCo All + games, simulations, and algorithmic intensive systems</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-sm text-[var(--muted)] mt-4 leading-relaxed">
              <strong className="text-[var(--fg)] font-semibold">Focus on extensibility:</strong> Machine coding interviews prioritize clean code, separation of concerns, and the correct application of OOP patterns over raw algorithmic speed. See the{" "}
              <Link href="/prep-plan" className="text-[var(--accent-2)] hover:underline font-medium">Prep Plan</Link> hub for curated learning paths.
            </p>
          </section>

          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)]">90-Minute Interview Execution Framework</h2>
            <div className="flex flex-col gap-2">
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 0–10:</strong> Requirements gathering. Define explicit edge cases and constraints.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 10–25:</strong> Class diagram / Schema design. Define entities and their relationships.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 25–65:</strong> Core Implementation. Write clean, working code for the primary use cases.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 65–80:</strong> Extensibility & Patterns. Apply Factory/Strategy where needed to decouple logic.</p>
              <p className="text-sm text-[var(--muted)]"><strong className="text-[var(--fg)] font-mono text-[13px] mr-2">Minutes 80–90:</strong> Concurrency handling and testing edge cases.</p>
            </div>
          </section>

          <section className="group-card">
            <h2 className="text-lg font-bold mb-6 text-[var(--fg)] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500/80"></span>
              Red Flags Interviewers Watch For
            </h2>
            <ul className="flex flex-col gap-2.5">
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">God Classes</strong> — putting all logic into a single massive service class.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Tight Coupling</strong> — hardcoding dependencies instead of using interfaces or dependency injection.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Ignoring Concurrency</strong> — failing to protect shared state in multi-threaded environments.</span></li>
              <li className="text-sm text-[var(--muted)] flex items-start gap-2"><span className="text-red-500/60 font-bold">•</span> <span><strong className="text-[var(--fg)] font-semibold">Unrunnable Code</strong> — focusing on patterns but failing to produce a working end-to-end driver method.</span></li>
            </ul>
          </section>
        </div>
      ) : null}
    </>
  );
}
