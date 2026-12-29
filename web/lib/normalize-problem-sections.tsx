import type { Section } from "@/content/content-types";
import { ContentStack } from "@/content/components/content-stack";
import { DeepDiveSection } from "@/content/components/deep-dive-section";
import {
  getHldSectionDefaultOpen,
  getHldSectionOrder,
  getHldSectionWrapperClass,
  HLD_SECTION_META,
} from "@/content/system-design/hld-section-meta";

export type NormalizedSection = Section & {
  defaultOpen: boolean;
  wrapperClass: string;
};

/** Sort sections into canonical HLD presentation order */
export function sortProblemSections(sections: Section[]): Section[] {
  return [...sections].sort(
    (a, b) => getHldSectionOrder(a.type) - getHldSectionOrder(b.type),
  );
}

/**
 * Merge multiple component-deep-dive accordions into one,
 * preserving custom titles as h3 subsections.
 */
export function groupComponentDeepDives(sections: Section[]): Section[] {
  const result: Section[] = [];
  let i = 0;

  while (i < sections.length) {
    const current = sections[i];
    if (current.type !== "component-deep-dive") {
      result.push(current);
      i += 1;
      continue;
    }

    const group: Section[] = [current];
    while (i + 1 < sections.length && sections[i + 1].type === "component-deep-dive") {
      i += 1;
      group.push(sections[i]);
    }

    if (group.length === 1) {
      result.push(current);
    } else {
      const meta = HLD_SECTION_META["component-deep-dive"]!;
      result.push({
        type: "component-deep-dive",
        title: meta.title,
        icon: meta.icon,
        content: (
          <ContentStack>
            {group.map((section, idx) => (
              <DeepDiveSection key={idx} title={section.title}>
                {section.content}
              </DeepDiveSection>
            ))}
          </ContentStack>
        ),
      });
    }

    i += 1;
  }

  return result;
}

/** Apply canonical icons/titles from HLD_SECTION_META */
export function applySectionMeta(sections: Section[]): Section[] {
  const typeCounts = sections.reduce<Record<string, number>>((acc, s) => {
    acc[s.type] = (acc[s.type] ?? 0) + 1;
    return acc;
  }, {});

  return sections.map((section) => {
    const meta = HLD_SECTION_META[section.type];
    if (!meta) return section;

    const isDuplicateType = (typeCounts[section.type] ?? 0) > 1;

    // Duplicate deep-dives are merged before this runs; other dupes keep custom titles
    if (isDuplicateType && section.type !== "component-deep-dive") {
      return { ...section, icon: meta.icon };
    }

    return {
      ...section,
      title: meta.title,
      icon: meta.icon,
    };
  });
}

export function normalizeProblemSections(
  sections: Section[],
  options?: { isSystemDesign?: boolean; preserveTitles?: boolean }
): NormalizedSection[] {
  const isSystemDesign = options?.isSystemDesign ?? true;

  const sorted = isSystemDesign ? sortProblemSections(sections) : sections;
  const grouped = groupComponentDeepDives(sorted);
  const withMeta = isSystemDesign && !options?.preserveTitles ? applySectionMeta(grouped) : grouped;

  return withMeta.map((section) => ({
    ...section,
    defaultOpen: getHldSectionDefaultOpen(section.type),
    wrapperClass: getHldSectionWrapperClass(section.type),
  }));
}
