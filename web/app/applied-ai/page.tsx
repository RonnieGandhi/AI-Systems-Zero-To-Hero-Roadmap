import type { Metadata } from "next";
import { TrackSheetPage, trackSheetMetadata } from "@/components/track-sheet-page";

export const metadata: Metadata = trackSheetMetadata("applied-ai");

export default function AppliedAiPage() {
  return <TrackSheetPage track="applied-ai" />;
}
