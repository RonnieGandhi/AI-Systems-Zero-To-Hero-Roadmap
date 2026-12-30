import type { Metadata } from "next";
import { TrackModulePage, trackModuleMetadata, trackModuleParams } from "@/components/track-module-page";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return trackModuleParams("ai-infra");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return trackModuleMetadata("ai-infra", (await params).slug);
}

export default async function AiInfraModulePage({ params }: Props) {
  return <TrackModulePage track="ai-infra" slug={(await params).slug} />;
}
