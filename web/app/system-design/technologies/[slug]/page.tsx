import type { Metadata } from "next";
import { CurriculumGuidePage, guideMetadata, guideStaticParams } from "@/components/curriculum-guide-page";

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() { return guideStaticParams("technologies"); }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return guideMetadata("technologies", (await params).slug);
}
export default async function TechnologyPage({ params }: Props) {
  return <CurriculumGuidePage kind="technologies" slug={(await params).slug} />;
}
