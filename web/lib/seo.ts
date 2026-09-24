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

/**
 * Generates hyphenated, space-separated, and compound variants for technical terms.
 */
export function getCompoundVariants(alias: string): string[] {
  const variants = new Set<string>();

  // 1. If alias has hyphens, add space-separated variant
  if (alias.includes("-")) {
    variants.add(alias.replace(/-/g, " "));
    if (/\be-commerce\b/i.test(alias)) {
      variants.add(alias.replace(/\be-commerce\b/gi, "Ecommerce"));
    }
  }

  // 2. Solid words to compound forms
  if (/\becommerce\b/i.test(alias)) {
    variants.add(alias.replace(/\becommerce\b/gi, "E-Commerce"));
    variants.add(alias.replace(/\becommerce\b/gi, "E Commerce"));
  }
  if (/\boncall\b/i.test(alias)) {
    variants.add(alias.replace(/\boncall\b/gi, "On-Call"));
    variants.add(alias.replace(/\boncall\b/gi, "On Call"));
  }

  // 3. Space-separated compound words to hyphenated variants
  const compounds = [
    { pattern: /\bon\s+call\b/gi, replacement: "On-Call" },
    { pattern: /\breal\s+time\b/gi, replacement: "Real-Time" },
    { pattern: /\bstripe\s+style\b/gi, replacement: "Stripe-style" },
    { pattern: /\be\s+commerce\b/gi, replacement: "E-Commerce" },
    { pattern: /\btime\s+series\b/gi, replacement: "Time-Series" },
    { pattern: /\bkey\s+value\b/gi, replacement: "Key-Value" },
    { pattern: /\bclient\s+server\b/gi, replacement: "Client-Server" },
    { pattern: /\bpeer\s+to\s+peer\b/gi, replacement: "Peer-to-Peer" },
    { pattern: /\bwrite\s+ahead\b/gi, replacement: "Write-Ahead" },
    { pattern: /\bmulti\s+currency\b/gi, replacement: "Multi-Currency" },
    { pattern: /\bmulti\s+agent\b/gi, replacement: "Multi-Agent" },
    { pattern: /\bback\s+of\s+the\s+envelope\b/gi, replacement: "Back-of-the-Envelope" },
    { pattern: /\bcheck\s+ins\b/gi, replacement: "Check-ins" },
    { pattern: /\brate\s+limiter\b/gi, replacement: "Rate-Limiter" },
    { pattern: /\bpub\s+sub\b/gi, replacement: "Pub-Sub" },
  ];

  for (const { pattern, replacement } of compounds) {
    if (pattern.test(alias)) {
      variants.add(alias.replace(pattern, replacement));
    }
  }

  return Array.from(variants);
}

export function expandAliases(baseAliases: Iterable<string>, type: "hld" | "lld" | "concept"): Set<string> {
  const allBase = new Set<string>();
  for (const item of baseAliases) {
    const trimmed = item.trim();
    if (trimmed.length < 3) continue;
    allBase.add(trimmed);
    for (const variant of getCompoundVariants(trimmed)) {
      if (variant.trim().length >= 3) {
        allBase.add(variant.trim());
      }
    }
  }

  const expanded = new Set<string>();
  for (const alias of allBase) {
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
