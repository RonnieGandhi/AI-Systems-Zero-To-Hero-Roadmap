import {
  INTERNAL_LINK_ENTRIES,
  MACHINE_CODING_LINK_ENTRIES,
  type InternalLinkEntry,
} from "./data.generated";

export type { InternalLinkEntry };

/** Content area whose internal-link table should be used for `#N` resolution. */
export type LinkSection = "system-design" | "machine-coding";

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildLinkRegex(entry: InternalLinkEntry): RegExp {
  const escaped = escapeRegex(entry.text);
  if (entry.text.startsWith("#")) {
    return new RegExp(`(?<![\\d])${escaped}(?![\\d_])`, "gi");
  }
  if (entry.wordBoundary) {
    return new RegExp(`(?<![\\w/])${escaped}(?![\\w])`, "gi");
  }
  return new RegExp(escaped, "gi");
}

export function getInternalLinkEntries(section: LinkSection = "system-design"): InternalLinkEntry[] {
  return section === "machine-coding" ? MACHINE_CODING_LINK_ENTRIES : INTERNAL_LINK_ENTRIES;
}
