import type { Metadata } from "next";
import { CurriculumGuidePage, guideMetadata, guideStaticParams } from "@/components/curriculum-guide-page";

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() { return guideStaticParams("playbooks"); }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return guideMetadata("playbooks", (await params).slug);
}
export default async function PlaybookPage({ params }: Props) {
  return <CurriculumGuidePage kind="playbooks" slug={(await params).slug} />;
}
