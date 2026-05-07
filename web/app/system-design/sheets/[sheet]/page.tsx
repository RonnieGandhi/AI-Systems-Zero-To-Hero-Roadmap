import { notFound } from "next/navigation";
import { ProblemExplorer } from "@/components/problem-explorer";
import { SiteShell } from "@/components/site-shell";
import { getAllSheets, getSheet, getSheetProblems } from "@/lib/content";
import type { SheetKey } from "@/lib/types";

type Props = {
  params: Promise<{ sheet: string }>;
};

export function generateStaticParams() {
  return getAllSheets().map((sheet) => ({ sheet: sheet.key }));
}

export default async function SystemDesignSheetPage({ params }: Props) {
  const { sheet } = await params;
  const key = sheet as SheetKey;
  const current = getSheet(key);

  if (!current) {
    notFound();
  }

  return (
    <SiteShell>
      <ProblemExplorer
        problems={getSheetProblems(key)}
        title={current.name}
        subtitle=""
      />
    </SiteShell>
  );
}
