import type { ReactNode } from "react";
import type { Section, SectionType } from "@/content/content-types";
import {
  getHldSectionDefaultOpen,
  getHldSectionOrder,
  getHldSectionWrapperClass,
  HLD_SECTION_META,
} from "@/content/system-design/hld-section-meta";

export type NormalizedSection = {
  type: SectionType;
  title: string;
  icon: string;
  content: ReactNode;
  defaultOpen: boolean;
  wrapperClass: string;
};

export function normalizeProblemSections(sections: Section[]): NormalizedSection[] {
  return [...sections]
    .sort((a, b) => getHldSectionOrder(a.type) - getHldSectionOrder(b.type))
    .map((section) => {
      const meta = HLD_SECTION_META[section.type];
      return {
        type: section.type,
        title: section.title || meta?.title || section.type,
        icon: section.icon || meta?.icon || "›",
        content: section.content,
        defaultOpen: getHldSectionDefaultOpen(section.type),
        wrapperClass: getHldSectionWrapperClass(section.type),
      };
    });
}
