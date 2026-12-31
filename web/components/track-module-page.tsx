import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { TrackNotes } from "@/components/track-notes";
import { TSXConceptContent } from "@/components/tsx-concept-content";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { SiteShell } from "@/components/site-shell";
import Link from "@/components/link";
import { KeepReading } from "@/components/keep-reading";
import { articleMetadata, ArticleSchema } from "@/lib/article-seo";
import { neighbours } from "@/lib/related";
import { getTrackTopic, getTrackTopics } from "@/lib/track-content";
import { getTrackNotes } from "@/lib/track-notes";
import { getTrack, type TrackKey } from "@/lib/tracks";

export function trackModuleParams(track: TrackKey) {
  return getTrackTopics(track)
    .filter((topic) => topic.hasNotes)
    .map((topic) => ({ slug: topic.slug }));
}

export function trackModuleMetadata(key: TrackKey, slug: string): Metadata {
  const track = getTrack(key);
  const topic = getTrackTopic(key, slug);
  if (!topic) return {};
  return articleMetadata({
    name: topic.title,
    suffixes: key === "ai-infra" ? [" – LLM Infrastructure Guide", " – LLM Infrastructure"] : [" – AI Agent Engineering", " – AI Engineering"],
    description: `${topic.title}: ${topic.summary}`,
    path: `${track.href}/${slug}`,
  });
}

export function TrackModulePage({ track: key, slug }: { track: TrackKey; slug: string }) {
  const track = getTrack(key);
  const topic = getTrackTopic(key, slug);
  if (!topic?.hasNotes) notFound();
  const topics = getTrackTopics(key).filter((t) => t.hasNotes);
  const link = (t: (typeof topics)[number]) => ({ href: `${track.href}/${t.slug}`, title: t.title });
  // The page shows its own title and chapter, so drop the note's heading and "Study notes" line.
  // [SIMULATED] is an author's marker, and each marked paragraph already states its assumptions.
  const notes = getTrackNotes(topic)
    .replace(/^# .*\n+(> Study notes.*\n+)?/, "")
    .replace(/\[SIMULATED\] /g, "");

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round={key} activeSlug={slug} />}>
      <ArticleSchema headline={topic.title} description={topic.summary} path={`${track.href}/${slug}`} trail={[[track.title, track.href]]} />
      <section className="stack-lg">
        <div className="stack-sm">
          <p className="eyebrow">
            <Link prefetch={false} href={track.href}>{track.name}</Link> · Chapter {topic.chapter}: {topic.chapterTitle}
          </p>
          <h1 className="!mb-0">{topic.title}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader readTime={topic.readTime} slug={slug} hidePopularity />
            <ArticleNotesButton id={topic.slug} round={key} />
          </div>
        </div>
        <hr />
        <article>
          <TSXConceptContent
            content={{ slug, title: topic.title, summary: "", order: 0, sections: [] }}
            article={{ body: <TrackNotes source={notes} />, depth: [] }}
            footer={<KeepReading {...neighbours(topics, topics.findIndex((t) => t.slug === slug), link)} />}
          />
        </article>
      </section>
    </SiteShell>
  );
}
