import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleNotesButton } from "@/components/article-notes-button";
import { ContentMetaHeader } from "@/components/content-meta-header";
import { CoreConceptRenderer } from "@/components/core-concept-renderer";
import { ProblemSidebar } from "@/components/problem-sidebar";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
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
  const title = `${topic.title} – ${track.title}`;
  const url = `https://thedesignround.com${track.href}/${slug}`;
  return {
    title,
    description: topic.summary,
    alternates: { canonical: url },
    openGraph: { title, description: topic.summary, url, siteName: "The Design Round", type: "article" },
    twitter: { card: "summary_large_image", title, description: topic.summary },
  };
}

export function TrackModulePage({ track: key, slug }: { track: TrackKey; slug: string }) {
  const track = getTrack(key);
  const topic = getTrackTopic(key, slug);
  if (!topic?.hasNotes) notFound();
  const url = `https://thedesignround.com${track.href}/${slug}`;

  return (
    <SiteShell showSectionSwitcher={false} sidebar={<ProblemSidebar round={key} activeSlug={slug} />}>
      <StructuredData data={{ "@context": "https://schema.org", "@type": "WebPage", name: topic.title, url }} />
      <StructuredData
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: "https://thedesignround.com" },
            { "@type": "ListItem", position: 2, name: track.title, item: `https://thedesignround.com${track.href}` },
            { "@type": "ListItem", position: 3, name: topic.title, item: url },
          ],
        }}
      />
      <section className="stack-lg">
        <div className="stack-sm">
          <p className="eyebrow">
            {track.name} · Chapter {topic.chapter}: {topic.chapterTitle}
          </p>
          <h1 className="!mb-0">{topic.title}</h1>
          <div className="flex flex-wrap items-center gap-4 mt-3">
            <ContentMetaHeader readTime={topic.readTime} slug={slug} hidePopularity />
            <ArticleNotesButton id={topic.slug} round={key} />
          </div>
        </div>
        <hr />
        <article>
          <CoreConceptRenderer markdown={getTrackNotes(topic)} />
        </article>
      </section>
    </SiteShell>
  );
}
