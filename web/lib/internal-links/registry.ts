import { INTERNAL_LINK_ENTRIES, type InternalLinkEntry } from "./data.generated";

export type { InternalLinkEntry };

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

export function getInternalLinkEntries(): InternalLinkEntry[] {
  return INTERNAL_LINK_ENTRIES;
}
