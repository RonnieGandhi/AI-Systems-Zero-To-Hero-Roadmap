import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { GuideContent } from "./guide-content";

export const metadata: Metadata = {
  title: "Study Guide – The Design Round",
  alternates: { canonical: "https://thedesignround.com/guide" },
  description: "Strategy, Frameworks, and Core Concepts for System Design Interviews.",
  keywords: ["System Design Interview", "Machine Coding Interview", "Interview Strategy", "Software Engineering Prep", "FAANG Interview Guide", "LLD Framework", "HLD Framework"],
};

export default function GuidePage() {
  return (
    <SiteShell>
      <div className="max-w-4xl mx-auto py-12 px-6">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold mb-3 text-[var(--fg)] tracking-tight">Study Strategy & Frameworks</h1>
          <p className="text-lg text-[var(--muted)] leading-relaxed max-w-2xl mx-auto">
            Tactics and execution frameworks for senior and staff engineers to plug gaps and nail tricky trade-offs in interviews.
          </p>
        </div>
        
        <Suspense fallback={<div className="p-8 text-center text-[var(--muted)] text-sm">Loading guide...</div>}>
          <GuideContent />
        </Suspense>
      </div>
    </SiteShell>
  );
}
