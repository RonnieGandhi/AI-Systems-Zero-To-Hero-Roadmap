import type { Metadata } from "next";
import { CurriculumGuideIndex } from "@/components/curriculum-guide-index";

export const metadata: Metadata = {
  title: "Design Playbooks – System Design Decisions",
  description: "Original, reusable decision guides for hot state, safe retries, live delivery, durable work, large payloads, retrieval, aggregation, and AI systems.",
  alternates: { canonical: "https://thedesignround.com/system-design/playbooks" },
};

export default function PlaybooksPage() {
  return <CurriculumGuideIndex kind="playbooks" />;
}
