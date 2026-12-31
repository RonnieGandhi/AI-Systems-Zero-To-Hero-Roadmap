export type SearchContentType = "hld-problem" | "core-concept" | "technologies" | "playbooks" | "lld-problem" | "design-pattern" | "track-topic" | "sheet";

export type SearchDocument = {
  id: string;
  slug: string;
  title: string;
  /** Short description for the result row — not used for ranking */
  summary: string;
  category: string;
  type: SearchContentType;
  url: string;
  aliases: string[];
  companies: string[];
  tags: string[];
};

export type RankedSearchResult = SearchDocument & {
  score: number;
  matchReason: string;
};

const SLUG_STOP_WORDS = new Set([
  "system",
  "service",
  "platform",
  "application",
  "design",
  "distributed",
  "real",
  "time",
  "like",
  "and",
  "the",
  "for",
  "with",
]);

/** Names in parentheses, slug tokens, and cleaned title */
export function extractSearchAliases(title: string, slug: string, tags: string[] = []): string[] {
  const aliases = new Set<string>();

  const paren = title.match(/\(([^)]+)\)/);
  if (paren) {
    for (const part of paren[1].split(/[/,|]/)) {
      const trimmed = part.trim();
      if (trimmed.length >= 2) aliases.add(trimmed);
    }
  }

  for (const part of slug.split("-")) {
    if (part.length >= 3 && !/^\d+$/.test(part) && !SLUG_STOP_WORDS.has(part)) {
      aliases.add(part.replace(/-/g, " "));
    }
  }

  const cleanTitle = title
    .replace(/^(Design|Build)\s+(an?|the)?\s*/i, "")
    .replace(/\s*\([^)]*\)$/, "")
    .trim();
  if (cleanTitle.length >= 3) aliases.add(cleanTitle);

  for (const tag of tags) {
    const label = tag.replace(/-/g, " ").trim();
    if (label.length >= 2) aliases.add(label);
  }

  return [...aliases];
}

function normalize(text: string): string {
  return text.toLowerCase().trim();
}

function tokenize(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}

function scoreTokenAgainstField(token: string, field: string, weights: { exact: number; prefix: number; includes: number }): number {
  const f = normalize(field);
  if (!f || !token) return 0;
  if (f === token) return weights.exact;
  if (f.startsWith(token)) return weights.prefix;
  if (token.length >= 3 && f.includes(token)) return weights.includes;
  return 0;
}

function bestTokenScore(token: string, doc: SearchDocument): { score: number; reason?: string } {
  let best = 0;
  let reason: string | undefined;

  const consider = (score: number, nextReason: string) => {
    if (score > best) {
      best = score;
      reason = nextReason;
    }
  };

  consider(scoreTokenAgainstField(token, doc.title, { exact: 200, prefix: 160, includes: 120 }), "Title match");

  for (const alias of doc.aliases) {
    consider(
      scoreTokenAgainstField(token, alias, { exact: 150, prefix: 120, includes: 90 }),
      `Matches “${alias}”`,
    );
  }

  consider(scoreTokenAgainstField(token, doc.slug.replace(/-/g, " "), { exact: 80, prefix: 70, includes: 55 }), "Slug match");
  consider(scoreTokenAgainstField(token, doc.category, { exact: 50, prefix: 45, includes: 35 }), "Category match");

  for (const tag of doc.tags) {
    consider(scoreTokenAgainstField(token, tag, { exact: 45, prefix: 40, includes: 30 }), "Tag match");
  }

  // Company tags are intentionally lower priority than title/alias matches
  for (const company of doc.companies) {
    consider(
      scoreTokenAgainstField(token, company, { exact: 40, prefix: 32, includes: 22 }),
      `Asked at ${company}`,
    );
  }

  return { score: best, reason };
}

export function rankSearchResults(documents: SearchDocument[], query: string, limit = 25): RankedSearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const ranked: RankedSearchResult[] = [];

  for (const doc of documents) {
    let total = 0;
    let primaryReason: string | undefined;
    let matchedTokens = 0;

    for (const token of tokens) {
      const { score, reason } = bestTokenScore(token, doc);
      if (score > 0) {
        matchedTokens += 1;
        total += score;
        if (!primaryReason || score >= 90) primaryReason = reason;
      }
    }

    if (matchedTokens === 0) continue;
    if (matchedTokens < tokens.length) total = Math.floor(total * 0.65);

    ranked.push({
      ...doc,
      score: total,
      matchReason: primaryReason ?? "Match",
    });
  }

  return ranked
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}

export function buildProblemSummary(title: string, companies: string[], kind: "hld" | "lld"): string {
  const lead =
    kind === "hld"
      ? `${title} — functional requirements, capacity, HLD, APIs, and trade-offs.`
      : `${title} — classes, state, APIs, and concurrency patterns.`;

  if (companies.length === 0) return lead;
  const shown = companies.slice(0, 4).join(", ");
  const extra = companies.length > 4 ? ` +${companies.length - 4} more` : "";
  return `${lead} Commonly asked at ${shown}${extra}.`;
}
