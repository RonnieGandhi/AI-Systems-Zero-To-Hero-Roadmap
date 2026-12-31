import { SHARE_IMAGE } from "@/lib/article-seo";
import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { TrackExplorer } from "@/components/track-explorer";
import { getTrackTopics } from "@/lib/track-content";
import { getTrack, type TrackKey } from "@/lib/tracks";

export function trackSheetMetadata(key: TrackKey): Metadata {
  const track = getTrack(key);
  const title = `${track.title} – Study Sheet`;
  const url = `https://thedesignround.com${track.href}`;
  return {
    title,
    description: track.description,
    alternates: { canonical: url },
    openGraph: { title, description: track.description, url, siteName: "The Design Round", type: "website", images: [SHARE_IMAGE] },
  };
}

export function TrackSheetPage({ track: key }: { track: TrackKey }) {
  const track = getTrack(key);
  const url = `https://thedesignround.com${track.href}`;

  return (
    <SiteShell>
      <StructuredData
        data={{ "@context": "https://schema.org", "@type": "CollectionPage", name: track.title, url }}
      />
      <StructuredData
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: "https://thedesignround.com" },
            { "@type": "ListItem", position: 2, name: track.title, item: url },
          ],
        }}
      />
      <TrackExplorer track={track} topics={getTrackTopics(key)} />
    </SiteShell>
  );
}
