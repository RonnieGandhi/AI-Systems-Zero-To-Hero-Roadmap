import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MachineCodingExplorer } from "@/components/machine-coding-explorer";
import { SiteShell } from "@/components/site-shell";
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

  return (
    <SiteShell>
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
