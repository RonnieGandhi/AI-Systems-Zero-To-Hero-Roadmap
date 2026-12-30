import type { Metadata } from "next";
import { TrackSheetPage, trackSheetMetadata } from "@/components/track-sheet-page";

export const metadata: Metadata = trackSheetMetadata("ai-infra");

export default function AiInfraPage() {
  return <TrackSheetPage track="ai-infra" />;
}
