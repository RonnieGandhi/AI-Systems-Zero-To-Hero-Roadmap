import type { Metadata } from "next";
import { CurriculumGuideIndex } from "@/components/curriculum-guide-index";

export const metadata: Metadata = {
  title: "Technology Field Guides – System Design",
  description: "Practical technology responsibilities, access models, operating limits, failure behavior, and alternatives for system design interviews.",
  alternates: { canonical: "https://thedesignround.com/system-design/technologies" },
};

export default function TechnologiesPage() {
  return <CurriculumGuideIndex kind="technologies" />;
}
