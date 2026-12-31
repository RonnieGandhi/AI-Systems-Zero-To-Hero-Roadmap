import type { Metadata } from "next";
import { StructuredData } from "@/components/structured-data";

export const SITE = "https://thedesignround.com";
export const SHARE_IMAGE = { url: "/og.png", width: 1200, height: 630, alt: "The Design Round" };

/** Search results cut titles near 60 characters, so take the richest suffix that still fits. */
const fitTitle = (full: string, suffixes: string[]) => {
  // A long name loses its bracketed aside before it loses the suffix.
  const name = full.length > 58 ? full.replace(/\s*\([^)]*\)$/, "") : full;
  return name + (suffixes.find((suffix) => name.length + suffix.length <= 62) ?? "");
};

const clip = (text: string) => (text.length <= 160 ? text : `${text.slice(0, 157).replace(/[\s,:.]+\S*$/, "")}...`);

export function articleMetadata(page: {
  name: string;
  suffixes: string[];
  description: string;
  path: string;
  keywords?: Metadata["keywords"];
}): Metadata {
  const title = fitTitle(page.name, page.suffixes);
  const description = clip(page.description);
  const url = `${SITE}${page.path}`;
  return {
    title: { absolute: title },
    description,
    keywords: page.keywords,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "The Design Round", locale: "en_US", type: "article", images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE.url] },
  };
}

/** Article and breadcrumb data for search engines. `trail` is the path to the page, excluding home. */
export function ArticleSchema({ headline, description, path, trail }: {
  headline: string;
  description: string;
  path: string;
  trail: Array<[name: string, path: string]>;
}) {
  const url = `${SITE}${path}`;
  const publisher = { "@type": "Organization", name: "The Design Round", url: SITE, logo: `${SITE}/logo-192.png` };
  return (
    <StructuredData
      data={{
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "TechArticle",
            headline,
            description: clip(description),
            url,
            mainEntityOfPage: url,
            image: `${SITE}${SHARE_IMAGE.url}`,
            author: publisher,
            publisher,
            inLanguage: "en",
            isAccessibleForFree: true,
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [["Home", ""] as [string, string], ...trail, [headline, path] as [string, string]].map(
              ([name, to], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE}${to}` }),
            ),
          },
        ],
      }}
    />
  );
}
