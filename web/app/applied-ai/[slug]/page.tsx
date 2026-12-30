import type { Metadata } from "next";
import { TrackModulePage, trackModuleMetadata, trackModuleParams } from "@/components/track-module-page";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return trackModuleParams("applied-ai");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return trackModuleMetadata("applied-ai", (await params).slug);
}

export default async function AppliedAiModulePage({ params }: Props) {
  return <TrackModulePage track="applied-ai" slug={(await params).slug} />;
}
