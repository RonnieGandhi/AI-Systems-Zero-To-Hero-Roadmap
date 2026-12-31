import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
import { StructuredData } from "@/components/structured-data";
import {
  getAllMachineCodingSheets,
  getMachineCodingSheet,
  getMachineCodingSheetItems,
  type MachineCodingSheetKey,
} from "@/lib/machine-coding-content";

type Props = {
  params: Promise<{ sheet: string }>;
};

export function generateStaticParams() {
  return getAllMachineCodingSheets().map((sheet) => ({ sheet: sheet.key }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sheet } = await params;
  const current = getMachineCodingSheet(sheet as MachineCodingSheetKey);
  if (!current) return {};
  return {
    title: `${current.name} – Machine Coding Sheet`,
    alternates: { canonical: `https://thedesignround.com/machine-coding/sheets/${sheet}` },
    description: `${current.name} is a curated machine coding problem sheet on The Design Round. Practice OOP design, LLD, and low-level system design problems for senior engineering interviews.`,
  };
}

export default async function MachineCodingSheetPage({ params }: Props) {
  const { sheet } = await params;
  const key = sheet as MachineCodingSheetKey;
  const current = getMachineCodingSheet(key);

  if (!current) {
    notFound();
  }

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": `${current.name} – Machine Coding Sheet`,
    "url": `https://thedesignround.com/machine-coding/sheets/${sheet}`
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
        "name": "Machine Coding",
        "item": "https://thedesignround.com/machine-coding/sheets/maco30"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": current.name,
        "item": `https://thedesignround.com/machine-coding/sheets/${sheet}`
      }
    ]
  };

  return (
    <SiteShell>
      <StructuredData data={collectionSchema} />
      <StructuredData data={breadcrumbSchema} />
      <MachineCodingExplorer
        items={getMachineCodingSheetItems(key)}
        title={current.name}
        subtitle={current.description}
        hrefBase="/machine-coding/problems"
        storageKeyPrefix="machine-coding-problems"
      />
    </SiteShell>
  );
}
