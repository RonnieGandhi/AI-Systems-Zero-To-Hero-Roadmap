import type { Metadata } from "next";
import Link from "@/components/link";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { getAllCoreConcepts, getAllProblems, getAllSheets } from "@/lib/content";
import { TrackIcon } from "@/components/track-icon";
import { getTrackTopics } from "@/lib/track-content";
import { TRACK_SERIES_NAME, TRACKS } from "@/lib/tracks";
import { getAllMachineCodingDesignPatterns, getAllMachineCodingProblems, getAllMachineCodingSheets, getMachineCodingSheetItems } from "@/lib/machine-coding-content";

const TOP_HLD_SEO_SLUGS = [
  "01-url-shortener",
  "02-api-rate-limiter",
  "07-real-time-chat",
  "15-video-streaming-platform",
  "19-ride-hailing-uber",
  "06-news-feed-system",
  "08-twitter-timeline",
  "09-instagram",
  "25-dropbox-google-drive",
  "82-google-docs-collaborative-editing",
  "108-llm-chat-application-chatgpt",
  "27-distributed-cache",
] as const;

export const metadata: Metadata = {
  alternates: { canonical: "https://thedesignround.com" },
  title: "The Design Round – System Design & Machine Coding Interview Prep",
  description:
    "Structured interview prep for system design and machine coding rounds. Curated sheets — Arch 25, Arch 50, Arch 75, Arch All, MaCo 30, Design Patterns, Core Concepts — built for senior engineering interviews, plus study tracks for AI infrastructure and agent engineering.",
  keywords: [
    "system design interview prep",
    "machine coding interview",
    "software engineer interview",
    "distributed systems interview",
    "system design roadmap",
    "architecture interview questions",
    "hld interview preparation",
    "lld interview preparation",
    "llm systems roadmap",
    "ai agent engineering roadmap",
  ],
};

export default function HomePage() {
  const hldSheets = getAllSheets();
  const macoSheets = getAllMachineCodingSheets();
  const allHldProblems = getAllProblems();
  const hldBySlug = new Map(allHldProblems.map((p) => [p.slug, p]));
  const totalHldProblems = allHldProblems.length;
  const totalMacoProblems = getAllMachineCodingProblems().length;
  const totalConcepts = getAllCoreConcepts().length;
  const totalPatterns = getAllMachineCodingDesignPatterns().length;
  const topHldProblems = TOP_HLD_SEO_SLUGS.map((slug) => hldBySlug.get(slug)).filter(
    (p): p is NonNullable<typeof p> => Boolean(p)
  );
  const topLldProblems = getMachineCodingSheetItems("maco30").slice(0, 12);
  const trackSections = TRACKS.map((track) => {
    const topics = getTrackTopics(track.key);
    return {
      ...track,
      topicCount: topics.length,
      chapterCount: new Set(topics.map((topic) => topic.chapter)).size,
      starters: topics.filter((topic) => topic.hasNotes).slice(0, 3),
    };
  });
  const totalTrackTopics = trackSections.reduce((sum, track) => sum + track.topicCount, 0);

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "url": "https://thedesignround.com",
    "name": "The Design Round",
  };

  return (
    <SiteShell showSectionSwitcher={false} isHomePage={true}>
      <StructuredData data={websiteSchema} />

      <div className="w-full max-w-[100vw] overflow-x-clip flex flex-col items-center">
        <div className="flex flex-col gap-12 items-center relative w-full max-w-5xl mx-auto px-4 py-12 lg:py-20">

          {/* ── HERO ── */}
          <section className="home-hero w-full relative flex flex-col items-center justify-center min-h-[60vh] pt-12 lg:pt-20 overflow-hidden">
            {/* Ring Animation Background */}
            <div className="absolute inset-0 z-0 flex items-center justify-center pointer-events-none">
              {/* Ring 1 — 400px — Google, Apple, Meta */}
              <div className="hero-ring ring-1">
                <div className="orbit-arm" style={{ '--chip-angle': '330deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* Google — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="none"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" /><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" /><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" /><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '50deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* Apple — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.8-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '240deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* Meta (Facebook F) — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" fill="#1877F2" /></svg>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ring 2 — 650px — Microsoft, Stripe, Netflix */}
              <div className="hero-ring ring-2">
                <div className="orbit-arm" style={{ '--chip-angle': '310deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                    <div className="orbit-chip-inner" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                      {/* Microsoft — verified 4 squares */}
                      <svg width="36" height="36" viewBox="0 0 24 24"><rect x="1" y="1" width="10" height="10" fill="#f25022" /><rect x="13" y="1" width="10" height="10" fill="#7fba00" /><rect x="1" y="13" width="10" height="10" fill="#00a4ef" /><rect x="13" y="13" width="10" height="10" fill="#ffb900" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '55deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                    <div className="orbit-chip-inner" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                      {/* Stripe — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="#635BFF"><path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '260deg', '--orbit-duration': '120s' } as React.CSSProperties}>
                  <div className="orbit-spin" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                    <div className="orbit-chip-inner" style={{ animationDirection: 'reverse' } as React.CSSProperties}>
                      {/* Netflix — verified Simple Icons N */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="#E50914"><path d="M5.398 0v.006c3.028 8.556 5.37 15.175 8.348 23.596 2.344.058 4.85.398 4.854.398-2.8-7.924-5.923-16.933-8.487-24H5.398zm8.489 0v9.63L18.6 22.951c-.043-7.86-.004-15.913.002-22.95h-4.715zM5.398 1.05V24c1.873-.225 2.81-.312 4.715-.398V14.61L5.398 1.05z" /></svg>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ring 3 — 950px — OpenAI, LinkedIn, X */}
              <div className="hero-ring ring-3">
                <div className="orbit-arm" style={{ '--chip-angle': '340deg', '--orbit-duration': '150s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* OpenAI — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.032.067L9.773 19.7a4.5 4.5 0 0 1-6.173-1.396zM2.577 8.934a4.497 4.497 0 0 1 2.346-1.97V12.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.577 8.934zm16.615 3.954-5.843-3.37 2.02-1.164a.076.076 0 0 1 .071 0l4.83 2.786a4.5 4.5 0 0 1-.696 8.122V12.6a.767.767 0 0 0-.382-.712zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.657 10.36V8.027a.071.071 0 0 1 .028-.069l4.83-2.782a4.5 4.5 0 0 1 6.68 4.66l.007.029zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V7.256a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.96 6.64a.795.795 0 0 0-.393.681v5.679zm1.097-2.365 2.602-1.5 2.607 1.5v2.993l-2.602 1.5-2.607-1.5V11.635z" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '65deg', '--orbit-duration': '150s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* LinkedIn — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="#0A66C2"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" /></svg>
                    </div>
                  </div>
                </div>
                <div className="orbit-arm" style={{ '--chip-angle': '280deg', '--orbit-duration': '150s' } as React.CSSProperties}>
                  <div className="orbit-spin">
                    <div className="orbit-chip-inner">
                      {/* X (Twitter) — verified Simple Icons */}
                      <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.259 5.63zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="home-hero-main stack-md text-center flex flex-col items-center z-10 relative -mt-16 sm:-mt-24">
              <p className="eyebrow"></p>
              <h1 className="max-w-4xl mx-auto">Crack design round<br />every time</h1>
              <p className="lead max-w-2xl mx-auto">
                Curated problem sheets and core concept deep dives for tech interviews.<br />
                Track progress, build intuition, ship confidence.
              </p>
              <div className="home-hero-actions mt-12 lg:mt-16 justify-center w-full flex flex-row flex-wrap gap-4">
                <Link prefetch={false} href="/prep-plan" className="home-cta home-cta-primary">
                  Build my prep plan
                </Link>
                <Link prefetch={false} href="/system-design/sheets/arch25" className="home-cta home-cta-secondary">
                  Arch 25 Sheet
                </Link>
                <Link prefetch={false} href="/machine-coding/sheets/maco30" className="home-cta home-cta-secondary">
                  Machine Coding
                </Link>
                {TRACKS.map((track) => (
                  <Link key={track.key} prefetch={false} href={track.href} className="home-cta home-cta-secondary">
                    {track.name}
                  </Link>
                ))}
              </div>
            </div>

            {/* STATS ROW */}
            <div className="flex flex-row flex-wrap justify-center gap-x-8 gap-y-6 sm:gap-x-16 mt-6 lg:mt-8 pt-8 border-t border-[color-mix(in_srgb,var(--line),transparent_80%)] w-full max-w-3xl mx-auto relative z-10">
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalHldProblems}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">HLD Cases</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalMacoProblems}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">LLD Problems</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalConcepts}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Concepts</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalPatterns}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">Patterns</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-3xl font-mono tracking-tight text-[var(--fg)]">{totalTrackTopics}</span>
                <span className="text-xs font-medium uppercase tracking-widest text-[color-mix(in_srgb,var(--fg),transparent_40%)]">AI Topics</span>
              </div>
            </div>
          </section>

          {/* Main Content Column */}
          <div className="w-full flex flex-col gap-10 mt-8">

            {/* HLD Section */}
            <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 lg:p-12 border border-[var(--line)]">
              <div className="flex flex-col gap-2 relative z-10 w-full mb-2">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                      </div>
                      System Design (HLD)
                    </h2>
                    <p className="text-sm sm:text-base text-[var(--muted)] mt-2 font-medium max-w-xl">
                      Master large-scale distributed systems. Learn how to design scalable architectures that handle millions of users.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <Link prefetch={false} href="/prep-plan" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="M9 14l2 2 4-4" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Prep Plan</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Curated learning paths for HLD and LLD — foundations → Arch sheets → specialization tracks. Track progress by timeline.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Open prep plan <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/system-design/sheets/arch25" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Arch 25</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Crash sheet for broad HLD readiness. 25 core system design problems to build your intuition.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/system-design/sheets/arch50" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Arch 50</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Serious SDE2/Senior prep across core and advanced systems.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/system-design/sheets/arch75" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Arch 75</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Overprepared track with high-signal variants and specialization.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/system-design/sheets/archAll" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Arch All</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Complete list of all available system design problems.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Explore All <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/system-design/core-concepts" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Core Concepts</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Concepts, patterns and technologies behind every design, each linked to problems that use it.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Explore Core Concepts <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
              </div>

              <div className="mt-2 pt-5 border-t border-[var(--line)]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Most Asked HLD Problems
                  </h3>
                  <Link prefetch={false} href="/system-design/sheets/archAll" className="text-xs font-semibold text-[var(--primary)] hover:underline">
                    View all {totalHldProblems} →
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {topHldProblems.map((problem) => (
                    <Link
                      key={problem.slug}
                      prefetch={false}
                      href={`/system-design/problems/${problem.slug}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] text-sm font-medium text-[var(--fg)] hover:text-[var(--primary)] transition-colors"
                    >
                      <span className="truncate">{problem.title}</span>
                      <span aria-hidden="true" className="text-[var(--muted)] shrink-0">→</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            {/* LLD Section */}
            <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 lg:p-12 border border-[var(--line)]">
              <div className="flex flex-col gap-2 relative z-10 w-full mb-2">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>
                      </div>
                      Machine Coding (LLD)
                    </h2>
                    <p className="text-sm sm:text-base text-[var(--muted)] mt-2 font-medium max-w-xl">
                      Nail the low-level design and machine coding rounds. Object-oriented design, design patterns, and clean code principles.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <Link prefetch={false} href="/machine-coding/sheets/maco30" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">MaCo 30</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Core 30 machine-coding problems — highest ROI for interviews.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/machine-coding/sheets/maco60" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">MaCo 60</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      MaCo 30 plus extended coverage across all categories.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Start Practice <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/machine-coding/sheets/macoAll" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">MaCo All</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Complete list of all machine-coding problems.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Explore All <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>

                <Link prefetch={false} href="/machine-coding/design-patterns" className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                  <div className="p-5 sm:p-6 flex flex-col h-full">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>
                      </div>
                      <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">Design Patterns</h3>
                    </div>
                    <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                      Master reusable object-oriented design patterns for cleaner, extensible code.
                    </p>
                    <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                      Learn Patterns <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                    </div>
                  </div>
                </Link>
              </div>

              <div className="mt-2 pt-5 border-t border-[var(--line)]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Most Asked LLD Problems
                  </h3>
                  <Link prefetch={false} href="/machine-coding/sheets/maco30" className="text-xs font-semibold text-[var(--primary)] hover:underline">
                    View all 30 →
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {topLldProblems.map((problem) => (
                    <Link
                      key={problem.slug}
                      prefetch={false}
                      href={`/machine-coding/problems/${problem.slug}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] text-sm font-medium text-[var(--fg)] hover:text-[var(--primary)] transition-colors"
                    >
                      <span className="truncate">{problem.title}</span>
                      <span aria-hidden="true" className="text-[var(--muted)] shrink-0">→</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            {/* AI Stack Section */}
            <div className="flex flex-col gap-5 w-full bg-[color-mix(in_srgb,var(--line),transparent_70%)] rounded-2xl p-6 sm:p-10 lg:p-12 border border-[var(--line)]">
              <div className="mb-2">
                <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center shadow-sm">
                    <TrackIcon track="ai-infra" size={20} />
                  </div>
                  {TRACK_SERIES_NAME}
                </h2>
                <p className="text-sm sm:text-base text-[var(--muted)] mt-2 font-medium max-w-xl">
                  An implementation-first roadmap for learning, building and publishing production AI systems.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {trackSections.map((track) => (
                  <Link key={track.key} prefetch={false} href={track.href} className="group block bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] rounded-xl overflow-hidden transition-all duration-300 hover:shadow-lg hover:shadow-[color-mix(in_srgb,var(--primary),transparent_85%)] hover:-translate-y-1">
                    <div className="p-5 sm:p-6 flex flex-col h-full">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] flex items-center justify-center shrink-0">
                          <TrackIcon track={track.key} size={18} />
                        </div>
                        <h3 className="text-xl font-bold group-hover:text-[var(--primary)] transition-colors">{track.title}</h3>
                      </div>
                      <p className="text-sm text-[var(--muted)] mb-4 flex-grow font-medium leading-relaxed">
                        {track.description}
                      </p>
                      <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] mb-3">
                        {track.chapterCount} chapters · {track.topicCount} topics
                      </p>
                      <div className="text-sm font-bold text-[var(--primary)] flex items-center gap-1 mt-auto">
                        Start studying <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>

              <div className="mt-2 pt-5 border-t border-[var(--line)]">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted)] mb-3">Start here</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {trackSections.flatMap((track) =>
                    track.starters.map((topic) => (
                      <Link
                        key={`${track.key}-${topic.slug}`}
                        prefetch={false}
                        href={`${track.href}/${topic.slug}`}
                        title={topic.title}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--line)] hover:border-[var(--primary)] text-sm font-medium text-[var(--fg)] hover:text-[var(--primary)] transition-colors"
                      >
                        <span className="truncate">{topic.title}</span>
                        <span aria-hidden="true" className="text-[var(--muted)] shrink-0">→</span>
                      </Link>
                    )),
                  )}
                </div>
              </div>
            </div>

          </div>
        </div>
      </div >
    </SiteShell >
  );
}
