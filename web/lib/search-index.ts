export type SearchDocument = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  type: "hld-problem" | "core-concept" | "lld-problem" | "design-pattern";
  url: string;
  aliases: string[];
  companies: string[];
  tags: string[];
};

export type RankedSearchResult = SearchDocument & {
  score: number;
  matchReason?: string;
};

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreDocument(doc: SearchDocument, tokens: string[]): { score: number; reason?: string } {
  const haystacks = [
    doc.title,
    doc.summary,
    doc.category,
    doc.slug.replace(/-/g, " "),
    ...doc.aliases,
    ...doc.companies,
    ...doc.tags,
  ]
    .join(" ")
    .toLowerCase();

  let score = 0;
  let reason: string | undefined;

  for (const token of tokens) {
    const titleIdx = doc.title.toLowerCase().indexOf(token);
    if (titleIdx >= 0) {
      score += titleIdx === 0 ? 120 : 80;
      reason = reason ?? "Title match";
      continue;
    }
    if (doc.slug.includes(token)) {
      score += 60;
      reason = reason ?? "Slug match";
      continue;
    }
    if (haystacks.includes(token)) {
      score += 40;
      reason = reason ?? "Content match";
      continue;
    }
    if (haystacks.includes(token)) {
      score += 25;
    }
  }

  return { score, reason };
}

export function extractSearchAliases(title: string, slug: string, extra: string[] = []): string[] {
  const fromTitle = title
    .split(/[–—:|/(),]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const fromSlug = slug.replace(/^\d+-/, "").replace(/-/g, " ");
  return Array.from(new Set([...fromTitle, fromSlug, ...extra]));
}

export function buildProblemSummary(
  title: string,
  companies: string[],
  kind: "hld" | "lld",
): string {
  const companyText =
    companies.length > 0 ? ` Companies: ${companies.slice(0, 4).join(", ")}.` : "";
  const prefix =
    kind === "hld"
      ? "System design walkthrough with requirements, HLD, APIs, data model, and trade-offs."
      : "Machine coding walkthrough with scope, class design, patterns, and implementation notes.";
  return `${prefix} ${title}.${companyText}`.trim();
}

export function rankSearchResults(
  items: SearchDocument[],
  query: string,
  limit = 25,
): RankedSearchResult[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  return items
    .map((doc) => {
      const { score, reason } = scoreDocument(doc, tokens);
      return { ...doc, score, matchReason: reason };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
