/**
 * SEO Utilities for dynamically generating rich keywords.
 */

export function extractBaseVariants(title: string): Set<string> {
  const variants = new Set<string>();
  variants.add(title.trim());
  
  // Remove prefixes
  const noDesign = title.replace(/^(Design|Build)\s+(an?|the)?\s*/i, "").trim();
  variants.add(noDesign);
  
  // Extract base name before parentheses
  const baseMatch = noDesign.match(/^(.*?)\s*(?:\(|$)/);
  if (baseMatch) {
    variants.add(baseMatch[1].trim());
  }

  // Extract items inside parentheses
  const parenMatch = title.match(/\(([^)]+)\)/);
  if (parenMatch) {
    const innerText = parenMatch[1].replace(/^like\s+/i, "").trim(); 
    const items = innerText.split(/\s*[\/,]\s*/); 
    for (const item of items) {
      variants.add(item.trim());
    }
  }

  return variants;
}

export function expandAliases(baseAliases: Iterable<string>, type: "hld" | "lld" | "concept"): Set<string> {
  const expanded = new Set<string>();
  for (let alias of baseAliases) {
    alias = alias.trim();
    if (alias.length < 3) continue;
    
    expanded.add(alias);
    
    const lower = alias.toLowerCase();
    if (type === "hld") {
      if (!lower.includes("system design") && !lower.includes("architecture")) {
        expanded.add(`${alias} System Design`);
        expanded.add(`${alias} Architecture`);
        if (!lower.startsWith("design ")) expanded.add(`Design ${alias}`);
      }
    } else if (type === "lld") {
      if (!lower.includes("machine coding") && !lower.includes("lld") && !lower.includes("low level design")) {
        expanded.add(`${alias} Machine Coding`);
        expanded.add(`${alias} LLD`);
        expanded.add(`${alias} Low Level Design`);
        if (!lower.startsWith("design ")) expanded.add(`Design ${alias}`);
      }
    }
  }
  return expanded;
}

/**
 * Generates an array of SEO-optimized keywords for a given title and page type.
 */
export function generateSEOKeywords(title: string, type: "hld" | "lld" | "concept", extraAliases: string[] = []): string[] {
  const baseVariants = extractBaseVariants(title);
  for (const alias of extraAliases) {
    baseVariants.add(alias);
  }
  const expanded = expandAliases(baseVariants, type);
  return Array.from(expanded);
}
