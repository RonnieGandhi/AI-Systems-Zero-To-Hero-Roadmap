"use client";

import { useEffect, useState } from "react";
import Link from "@/components/link";
import {
  getLearningPathPlan,
  getMachineCodingPathPlan,
  readStudyOnboarding,
  TIMELINE_OPTIONS,
  writeStudyOnboarding,
  getTimelineSubtitle,
  type StudyTimeline,
} from "@/lib/learning-path";
import { INTERVIEW_ROUNDS, type InterviewRound } from "@/lib/constants";
import { getTrack, isTrackKey } from "@/lib/tracks";
import { usePathname } from "next/navigation";

type Step = "welcome" | "rounds" | "timeline" | "plan" | "done";

export function StudyOnboardingWizard() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("welcome");
  const [timeline, setTimeline] = useState<StudyTimeline>("2-3w");
  const [selectedRounds, setSelectedRounds] = useState<InterviewRound[]>(["system-design"]);
  const pathname = usePathname();
  const router = require("next/navigation").useRouter();

  useEffect(() => {
    const handleOpenWizard = () => {
      const existing = readStudyOnboarding();
      if (existing) {
        setTimeline(existing.timeline);
        setSelectedRounds(existing.rounds || ["system-design"]);
      }
      setStep("welcome");
      setOpen(true);
    };
    window.addEventListener("tdr-open-wizard", handleOpenWizard);

    const existing = readStudyOnboarding();
    let timer: number | undefined;
    if (!existing?.completed) {
      const path = window.location.pathname;
      if (path === "/") {
        timer = window.setTimeout(() => setOpen(true), 20000);
      }
    }

    return () => {
      window.removeEventListener("tdr-open-wizard", handleOpenWizard);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!open) return null;

  const hldPlan = getLearningPathPlan(timeline);
  const mcPlan = getMachineCodingPathPlan(timeline);
  const selectedTracks = selectedRounds.filter(isTrackKey).map(getTrack);
  const soloTrack = selectedRounds.length === 1 ? selectedTracks[0] : undefined;

  const finish = (navigate: boolean) => {
    writeStudyOnboarding({
      version: 1,
      completed: true,
      timeline,
      rounds: selectedRounds,
      completedAt: new Date().toISOString(),
    });
    window.dispatchEvent(new CustomEvent("tdr-study-onboarding-change"));
    setOpen(false);
    if (navigate) {
      if (soloTrack) {
        router.push(soloTrack.href);
      } else if (selectedRounds.length === 1 && selectedRounds[0] === "machine-coding") {
        router.push(mcPlan.primaryHref);
      } else if (selectedRounds.length === 1 && selectedRounds[0] === "system-design") {
        router.push(hldPlan.primaryHref);
      } else {
        router.push("/prep-plan");
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 backdrop-blur-md"
      style={{ background: "rgba(0, 0, 0, 0.5)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-onboarding-title"
    >
      <div
        className="relative w-full max-w-lg p-6 sm:p-8 rounded-2xl border shadow-2xl flex flex-col gap-5"
        style={{
          background: "color-mix(in srgb, var(--bg-panel), transparent 2%)",
          borderColor: "var(--line)",
        }}
      >
        {step === "welcome" && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--primary)]">Welcome</p>
            <h2 id="study-onboarding-title" className="text-xl font-bold leading-snug">
              Let&apos;s build your prep plan
            </h2>
            <p className="text-sm text-[var(--muted)] leading-relaxed">
              The Design Round covers hundreds of problems across System Design and Machine Coding, plus study tracks on the AI stack. A curated path beats reading at random — we&apos;ll recommend a starting sheet and links based on how much time you have.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                className="home-cta home-cta-primary flex-1 justify-center cursor-pointer"
                onClick={() => setStep("rounds")}
              >
                Get my path
              </button>
              <button
                type="button"
                className="home-cta home-cta-secondary flex-1 justify-center cursor-pointer"
                onClick={() => finish(false)}
              >
                Browse on my own
              </button>
            </div>
          </>
        )}

        {step === "rounds" && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--primary)]">Step 1 of 3</p>
            <h2 className="text-xl font-bold">Which rounds are you preparing for?</h2>
            <div className="flex flex-col gap-2">
              {INTERVIEW_ROUNDS.map((round) => {
                const isSelected = selectedRounds.includes(round.id);
                return (
                  <div
                    key={round.id}
                    onClick={() => {
                      if (!round.available) return;
                      setSelectedRounds((prev) =>
                        prev.includes(round.id)
                          ? prev.filter((r) => r !== round.id)
                          : [...prev, round.id]
                      );
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors ${!round.available ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    style={{
                      borderColor: isSelected ? "var(--primary)" : "var(--line)",
                      background: isSelected
                        ? "color-mix(in srgb, var(--primary), transparent 92%)"
                        : "var(--bg-panel)",
                    }}
                  >
                    <span className="font-semibold text-sm block">
                      {round.label}
                      {!round.available && (
                        <span className="ml-2 text-[9px] uppercase tracking-wider font-bold opacity-70">Soon</span>
                      )}
                    </span>
                    <span className="text-xs text-[var(--muted)]">{round.description}</span>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              disabled={selectedRounds.length === 0}
              className="home-cta home-cta-primary w-full justify-center disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              onClick={() => setStep("timeline")}
            >
              Continue
            </button>
          </>
        )}

        {step === "timeline" && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--primary)]">Step 2 of 3</p>
            <h2 className="text-xl font-bold">How much time do you have?</h2>
            <div className="flex flex-col gap-2">
              {TIMELINE_OPTIONS.map((opt) => (
                <div
                  key={opt.id}
                  onClick={() => setTimeline(opt.id)}
                  className="text-left p-4 rounded-xl border transition-colors cursor-pointer"
                  style={{
                    borderColor: timeline === opt.id ? "var(--primary)" : "var(--line)",
                    background:
                      timeline === opt.id
                        ? "color-mix(in srgb, var(--primary), transparent 92%)"
                        : "var(--bg-panel)",
                  }}
                >
                  <span className="font-semibold text-sm block">{opt.label}</span>
                  <span className="text-xs text-[var(--muted)]">{getTimelineSubtitle(opt.id, selectedRounds)}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-3">
              <button type="button" className="text-xs text-[var(--muted)] hover:text-[var(--fg)] cursor-pointer" onClick={() => setStep("rounds")}>
                ← Back
              </button>
              <button type="button" className="home-cta home-cta-primary flex-1 justify-center cursor-pointer" onClick={() => setStep("plan")}>
                Continue
              </button>
            </div>
          </>
        )}

        {step === "plan" && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--primary)]">Your plan</p>
            {selectedRounds.length > 1 ? (
              <>
                <h2 className="text-xl font-bold">Combined Prep Path</h2>
                <p className="text-sm text-[var(--muted)]">
                  You have selected multiple tracks. We&apos;ve combined your paths so you can track progress across them.
                </p>
                <div className="space-y-3 mt-2">
                  {selectedRounds.includes("system-design") && (
                    <div className="p-3 rounded-lg border border-line bg-panel stack-sm">
                      <span className="font-semibold text-[var(--primary)] text-sm">System Design: {hldPlan.title}</span>
                      <p className="text-xs text-[var(--muted)]">{hldPlan.summary}</p>
                    </div>
                  )}
                  {selectedRounds.includes("machine-coding") && (
                    <div className="p-3 rounded-lg border border-line bg-panel stack-sm">
                      <span className="font-semibold text-[var(--primary)] text-sm">Machine Coding: {mcPlan.title}</span>
                      <p className="text-xs text-[var(--muted)]">{mcPlan.summary}</p>
                    </div>
                  )}
                  {selectedTracks.map((track) => (
                    <div key={track.key} className="p-3 rounded-lg border border-line bg-panel stack-sm">
                      <span className="font-semibold text-[var(--primary)] text-sm">{track.title}</span>
                      <p className="text-xs text-[var(--muted)]">{track.description}</p>
                    </div>
                  ))}
                </div>
              </>
            ) : soloTrack ? (
              <>
                <h2 className="text-xl font-bold">{soloTrack.title}</h2>
                <p className="text-sm text-[var(--muted)]">{soloTrack.description}</p>
                <p className="text-sm text-[var(--muted)]">{soloTrack.completionStandard}</p>
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold">{selectedRounds[0] === "machine-coding" ? mcPlan.title : hldPlan.title}</h2>
                <p className="text-sm text-[var(--muted)]">{selectedRounds[0] === "machine-coding" ? mcPlan.summary : hldPlan.summary}</p>
                <ol className="list-decimal pl-5 space-y-3 text-sm">
                  {(selectedRounds[0] === "machine-coding" ? mcPlan : hldPlan).steps.map((s) => (
                    <li key={s.href}>
                      <Link prefetch={false} href={s.href} className="font-semibold text-[var(--primary)]">
                        {s.label}
                      </Link>
                      <span className="text-[var(--muted)]"> — {s.description}</span>
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-[var(--muted)]">
                  Tip: do a first pass of each article in about 20 minutes, covering requirements, the whiteboard, capacity and then the deep dives. Details are in <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
                </p>
              </>
            )}

            <button
              type="button"
              className="text-xs text-[var(--muted)] hover:text-[var(--fg)] cursor-pointer"
              onClick={() => setStep("timeline")}
            >
              ← Change timeline
            </button>
            <div className="flex flex-col sm:flex-row gap-3">
              <button type="button" className="home-cta home-cta-primary flex-1 justify-center cursor-pointer" onClick={() => finish(true)}>
                {selectedRounds.length > 1 ? "Open Prep Plan Hub" : soloTrack ? `Open ${soloTrack.name} sheet` : `Start ${(selectedRounds[0] === "machine-coding" ? mcPlan.primarySheet : hldPlan.primarySheet).replace("arch", "Arch ").replace("maco", "MaCo ")}`}
              </button>
              <button type="button" className="home-cta home-cta-secondary flex-1 justify-center cursor-pointer" onClick={() => setStep("done")}>
                Save plan
              </button>
            </div>
          </>
        )}

        {step === "done" && (
          <>
            <h2 className="text-xl font-bold">You&apos;re set</h2>
            <p className="text-sm text-[var(--muted)]">
              We&apos;ll show a compact prep reminder on article pages. View your full plan anytime from{" "}
              <Link prefetch={false} href="/prep-plan" className="text-[var(--primary)] font-medium">
                Prep Plan
              </Link>
              .
            </p>
            <button type="button" className="home-cta home-cta-primary w-full justify-center cursor-pointer" onClick={() => finish(false)}>
              Got it
            </button>
          </>
        )}
      </div>
    </div>
  );
}
