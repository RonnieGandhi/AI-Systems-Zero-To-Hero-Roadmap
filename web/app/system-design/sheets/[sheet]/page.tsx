import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import { getAllSheets, getSheet, getSheetProblems } from "@/lib/content";
import type { SheetKey } from "@/lib/types";

type Props = {
  params: Promise<{ sheet: string }>;
};

export function generateStaticParams() {
  return getAllSheets().map((sheet) => ({ sheet: sheet.key }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sheet } = await params;
  const current = getSheet(sheet as SheetKey);
  if (!current) return {};
  return {
    title: `${current.name} – System Design Sheet`,
    alternates: { canonical: `https://thedesignround.com/system-design/sheets/${sheet}` },
    description: `${current.name} is a curated system design problem sheet on The Design Round. Track your progress across ${current.name} problems covering distributed systems, databases, caching, and more.`,
  };
}

export default async function SystemDesignSheetPage({ params }: Props) {
  const { sheet } = await params;
  const key = sheet as SheetKey;
  const current = getSheet(key);

  if (!current) {
    notFound();
  }

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": `${current.name} – System Design Sheet`,
    "url": `https://thedesignround.com/system-design/sheets/${sheet}`
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://thedesignround.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "System Design",
        "item": "https://thedesignround.com/system-design/sheets/arch25"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": current.name,
        "item": `https://thedesignround.com/system-design/sheets/${sheet}`
      }
    ]
  };

  return (
    <SiteShell>
      <StructuredData data={collectionSchema} />
      <StructuredData data={breadcrumbSchema} />
      <ProblemExplorer
        problems={getSheetProblems(key)}
        title={current.name}
        subtitle={current.description}
      />
    </SiteShell>
  );
}
