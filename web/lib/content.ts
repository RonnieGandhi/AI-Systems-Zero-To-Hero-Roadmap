import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import type { CategoryKey, Problem, Sheet, SheetKey } from "@/lib/types";
import { getAllSlugs, getContent } from "@/content/registry";
import { PROBLEM_MAPPING } from "./problem-mapping";

const CORE_CONCEPTS_DIR = path.resolve(process.cwd(), "..", "system-design", "Core");
const ROOT_README_PATH = path.resolve(process.cwd(), "..", "system-design", "Readme.md");

export type CoreConcept = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  sourcePath: string;
  order: number;
};

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  "web-services": "Web Services",
  infrastructure: "Infrastructure",
  storage: "Storage",
  search: "Search",
  messaging: "Messaging",
  social: "Social",
  "realtime-systems": "Realtime Systems",
  "media-streaming": "Media Streaming",
  "commerce-marketplace": "Commerce Marketplace",
  "fintech-payments": "Fintech Payments",
  "geo-location": "Geo Location",
  "data-analytics": "Data Analytics",
  "machine-learning": "Machine Learning",
  "observability-devops": "Observability DevOps",
  "security-trust": "Security Trust",
};

const SHEET_META: Record<SheetKey, Omit<Sheet, "problemIds">> = {
  arch25: {
    key: "arch25",
    name: "Arch 25",
    description:
      "Crash sheet for broad HLD readiness: the highest-frequency systems and reusable patterns to cover first.",
  },
  arch50: {
    key: "arch50",
    name: "Arch 50",
    description:
      "Serious SDE2/Senior prep: Arch25 plus deeper infra, data, reliability, and advanced product systems.",
  },
  arch75: {
    key: "arch75",
    name: "Arch 75",
    description:
      "Overprepared track: Arch50 plus high-signal variants, niche domains, and company-style specialization.",
  },
  archAll: {
    key: "archAll",
    name: "Arch All",
    description: "Complete HLD question bank for full coverage, SEO discovery, and long-term mastery.",
  },
};

const ARCH25_IDS = [
  "1",
  "2",
  "4",
  "30",
  "17",
  "3",
  "27",
  "31",
  "32",
  "5",
  "6",
  "8",
  "7",
  "12",
  "11",
  "13",
  "19",
  "24",
  "23",
  "22",
  "15",
  "28",
  "33",
  "48",
  "84",
] as const;

const ARCH50_ADDITIONAL_IDS = [
  "25",
  "34",
  "29",
  "16",
  "14",
  "43",
  "21",
  "68",
  "87",
  "86",
  "82",
  "83",
  "54",
  "57",
  "75",
  "76",
  "78",
  "77",
  "80",
  "81",
  "89",
  "88",
  "85",
  "102",
  "103",
] as const;

const ARCH75_ADDITIONAL_IDS = [
  "9",
  "45",
  "10",
  "51",
  "50",
  "36",
  "35",
  "55",
  "56",
  "59",
  "18",
  "61",
  "60",
  "62",
  "63",
  "66",
  "69",
  "74",
  "79",
  "90",
  "98",
  "92",
  "99",
  "101",
  "93",
] as const;

const ARCH50_IDS = [...ARCH25_IDS, ...ARCH50_ADDITIONAL_IDS] as const;
const ARCH75_IDS = [...ARCH50_IDS, ...ARCH75_ADDITIONAL_IDS] as const;

const RAW_CATEGORY_TO_CANONICAL: Record<string, CategoryKey> = {
  "web services": "web-services",
  infrastructure: "infrastructure",
  storage: "storage",
  search: "search",
  messaging: "messaging",
  social: "social",
  "realtime systems": "realtime-systems",
  "media / streaming": "media-streaming",
  "commerce / marketplace": "commerce-marketplace",
  "fintech / payments": "fintech-payments",
  "geo / location": "geo-location",
  "data / analytics": "data-analytics",
  "machine learning": "machine-learning",
  "observability / devops": "observability-devops",
  "security / trust": "security-trust",

  "media streaming": "media-streaming",
  "geo location": "geo-location",
  "commerce marketplace": "commerce-marketplace",
  "fintech payments": "fintech-payments",
  "observability devops": "observability-devops",
  "security trust": "security-trust",
  "data analytics": "data-analytics",

  "ad tech": "data-analytics",
  analytics: "data-analytics",
  architecture: "infrastructure",
  collaboration: "realtime-systems",
  commerce: "commerce-marketplace",
  "data infra": "data-analytics",
  devops: "observability-devops",
  distributed: "infrastructure",
  "feed & social": "social",
  fintech: "fintech-payments",
  geo: "geo-location",
  "geo / iot": "geo-location",
  "geo / social": "geo-location",
  "location & matching": "geo-location",
  matching: "geo-location",
  marketplace: "commerce-marketplace",
  media: "media-streaming",
  "ml / product": "machine-learning",
  "ml / security": "machine-learning",
  "ml infra": "machine-learning",
  "ml systems": "machine-learning",
  observability: "observability-devops",
  "real-time": "realtime-systems",
  "real-time collab": "realtime-systems",
  resilience: "infrastructure",
  security: "security-trust",
  "social / search": "search",
  "trust & safety": "security-trust",
};

type TopicProfile = {
  tag: string;
  synopsis: string;
  keyPhrases: string[];
};

const TOPIC_PROFILES: TopicProfile[] = [
  {
    tag: "caching",
    synopsis: "cache invalidation cache aside write through write behind hot key mitigation redis",
    keyPhrases: ["cache aside", "write through", "write behind", "hot key", "redis"],
  },
  {
    tag: "messaging",
    synopsis: "message broker queue consumer groups replay offset dead letter backpressure kafka rabbitmq sqs",
    keyPhrases: ["consumer groups", "dead letter", "message replay", "offset management", "kafka"],
  },
  {
    tag: "storage",
    synopsis: "database storage engine lsm b tree compaction wal indexing blob object store",
    keyPhrases: ["lsm", "b tree", "wal", "compaction", "object storage"],
  },
  {
    tag: "consistency",
    synopsis: "consensus quorum replication cap theorem raft paxos vector clock exactly once",
    keyPhrases: ["quorum", "raft", "paxos", "vector clock", "exactly once"],
  },
  {
    tag: "scalability",
    synopsis: "horizontal scaling partitioning sharding load balancing fanout hotspot mitigation",
    keyPhrases: ["consistent hashing", "fan out", "sharding", "partitioning", "load balancer"],
  },
  {
    tag: "reliability",
    synopsis: "fault tolerance retry failover idempotency deduplication disaster recovery",
    keyPhrases: ["failover", "idempotency", "deduplication", "retry strategy", "high availability"],
  },
  {
    tag: "realtime",
    synopsis: "websocket low latency online presence pub sub streaming live updates",
    keyPhrases: ["websocket", "presence", "low latency", "real time", "pub sub"],
  },
  {
    tag: "search-ranking",
    synopsis: "inverted index retrieval ranking tf idf bm25 autocomplete query parsing",
    keyPhrases: ["inverted index", "bm25", "tf idf", "autocomplete", "query parsing"],
  },
  {
    tag: "ml-recommendations",
    synopsis: "recommendation candidate generation reranking feature store online inference",
    keyPhrases: ["recommendation", "reranking", "feature store", "learning to rank", "candidate generation"],
  },
  {
    tag: "security",
    synopsis: "authentication authorization encryption token secrets fraud abuse prevention",
    keyPhrases: ["oauth", "jwt", "encryption", "fraud", "abuse prevention"],
  },
  {
    tag: "observability",
    synopsis: "metrics tracing logging alerting dashboard slo oncall",
    keyPhrases: ["distributed tracing", "metrics", "log aggregation", "dashboard", "alerting"],
  },
  {
    tag: "workflows",
    synopsis: "workflow orchestration saga compensation durable execution scheduler temporal",
    keyPhrases: ["workflow orchestration", "saga", "compensation", "durable execution", "temporal"],
  },
  {
    tag: "payments-ledger",
    synopsis: "payments ledger double entry settlement reconciliation wallet",
    keyPhrases: ["double entry", "ledger", "settlement", "reconciliation", "payment gateway"],
  },
  {
    tag: "geo-distributed",
    synopsis: "geo spatial geofencing routing proximity map tiles eta location",
    keyPhrases: ["geofencing", "proximity", "map rendering", "eta", "location tracking"],
  },
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "your",
  "when",
  "where",
  "will",
  "have",
  "using",
  "system",
  "design",
  "problem",
  "service",
]);

const MAX_TAGS_PER_PROBLEM = 4;
const MIN_TOPIC_SCORE = 3;
const TOP_SCORE_RATIO_THRESHOLD = 0.45;
const SECONDARY_MIN_SCORE = 2.5;
const TAG_FILTER_MIN_COVERAGE = 0.03;
const TAG_FILTER_MAX_COVERAGE = 0.45;
const MEDIUM_TO_EASY_RATIO = 0.25;
const HARD_TO_MEDIUM_RATIO = 0.4;

function formatTitleFromFilename(filename: string): string {
  return filename
    .replace(/\.md$/i, "")
    .replace(/^\d+[_-]?/, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function extractCoreTitle(markdown: string, fallback: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading && heading.length > 0 ? heading : fallback;
}

function extractCoreSummary(markdown: string): string {
  const lines = markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  return lines[0] ?? "Core concept notes and interview-focused fundamentals.";
}

function toCoreSlug(filename: string): string {
  return filename
    .replace(/\.md$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

const FOUNDATION_KEYWORDS = [
  "distributed",
  "cache",
  "queue",
  "broker",
  "search",
  "feed",
  "chat",
  "rate_limiter",
  "id_generator",
  "key_value",
  "consensus",
  "lock",
  "cdn",
  "payment",
  "tracing",
  "event_sourcing",
];

function parseOrder(fileName: string): number {
  const match = fileName.match(/^(\d+)(?:_(\d+))?_/);
  if (!match) {
    return Number.MAX_SAFE_INTEGER;
  }

  const major = Number.parseInt(match[1], 10);
  const minor = match[2] ? Number.parseInt(match[2], 10) : 0;
  return major * 10 + minor;
}

function parseIdentity(fileName: string): {
  major: number;
  minor?: number;
  order: number;
  id: string;
  slug: string;
} {
  const base = fileName.replace(/\.md$/, "");
  const match = base.match(/^(\d+)(?:_(\d+))?_(.+)$/);

  if (!match) {
    throw new Error(`Unable to parse problem identity for ${fileName}`);
  }

  const major = Number.parseInt(match[1], 10);
  const minor = match[2] ? Number.parseInt(match[2], 10) : undefined;
  const rawTitle = match[3];
  const id = minor ? `${major}_${minor}` : `${major}`;
  const order = major * 10 + (minor ?? 0);
  const slug = `${id}-${rawTitle.toLowerCase().replace(/_/g, "-")}`;

  return { major, minor, order, id, slug };
}

function extractHeading(markdown: string, fileName: string): string {
  const firstHeading = markdown
    .split("\n")
    .find((line) => line.trimStart().startsWith("# "));

  if (!firstHeading) {
    return fileName.replace(/\.md$/, "").replace(/^\d+(?:_\d+)?_/, "").replace(/_/g, " ");
  }

  return firstHeading
    .replace(/^#\s*/, "")
    .replace(/^\d+(?:[._]\d+)*(?:\.)?\s+/, "")
    .replace(/^Design\s+/i, "")
    .replace(/^(?:a|an)\s+/i, "")
    .trim();
}

function normalizeReadmeCategory(rawCategory: string): CategoryKey {
  const normalized = rawCategory.trim().toLowerCase();
  return RAW_CATEGORY_TO_CANONICAL[normalized] ?? "infrastructure";
}

function inferCategory(fileName: string, title: string, categoryMap: Map<string, CategoryKey>): CategoryKey {
  const mapped = categoryMap.get(fileName);
  if (mapped) {
    return mapped;
  }

  const fallback = normalizeForMatching(`${fileName} ${title}`);
  if (fallback.includes("search") || fallback.includes("autocomplete")) {
    return "search";
  }
  if (fallback.includes("payment") || fallback.includes("ledger")) {
    return "fintech-payments";
  }
  if (fallback.includes("chat") || fallback.includes("websocket")) {
    return "realtime-systems";
  }

  return "infrastructure";
}

function normalizeForMatching(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasPhrase(normalizedText: string, phrase: string): boolean {
  if (!normalizedText || !phrase) {
    return false;
  }

  const haystack = ` ${normalizedText} `;
  const needle = ` ${phrase} `;
  return haystack.includes(needle);
}

function tokenize(value: string): string[] {
  const normalized = normalizeForMatching(value);
  if (!normalized) {
    return [];
  }

  return normalized
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function termFrequency(tokens: string[]): Map<string, number> {
  const frequency = new Map<string, number>();
  for (const token of tokens) {
    frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  return frequency;
}

function overlapScore(problemTerms: Map<string, number>, topicTerms: Map<string, number>): number {
  let score = 0;
  for (const [token, topicWeight] of topicTerms.entries()) {
    const problemWeight = problemTerms.get(token);
    if (!problemWeight) {
      continue;
    }
    score += Math.min(problemWeight, topicWeight);
  }
  return score;
}

function inferTags(fileName: string, title: string, markdown: string, readmeConcepts?: string): string[] {
  const fileContext = normalizeForMatching(fileName);
  const titleContext = normalizeForMatching(title);
  const conceptContext = normalizeForMatching(readmeConcepts ?? "");
  const bodyContext = normalizeForMatching(markdown);

  const titleTerms = termFrequency(tokenize(`${fileContext} ${titleContext}`));
  const conceptTerms = termFrequency(tokenize(conceptContext));
  const bodyTerms = termFrequency(tokenize(bodyContext));

  const scoredTags = TOPIC_PROFILES.map((topic) => {
    let score = 0;

    for (const phrase of topic.keyPhrases) {
      const normalizedPhrase = normalizeForMatching(phrase);
      if (!normalizedPhrase) {
        continue;
      }

      if (hasPhrase(conceptContext, normalizedPhrase)) {
        score += 3.5;
      } else if (hasPhrase(titleContext, normalizedPhrase) || hasPhrase(fileContext, normalizedPhrase)) {
        score += 2.5;
      } else if (hasPhrase(bodyContext, normalizedPhrase)) {
        score += 1;
      }
    }

    const topicTerms = termFrequency(tokenize(topic.synopsis));
    score += overlapScore(titleTerms, topicTerms) * 1.4;
    score += overlapScore(conceptTerms, topicTerms) * 2;
    score += overlapScore(bodyTerms, topicTerms) * 0.4;

    return { tag: topic.tag, score };
  })
    .filter((topic) => topic.score >= MIN_TOPIC_SCORE)
    .sort((a, b) => b.score - a.score);

  if (scoredTags.length === 0) {
    return [];
  }

  const topScore = scoredTags[0].score;
  const selected = scoredTags
    .filter((topic) => topic.score >= topScore * TOP_SCORE_RATIO_THRESHOLD)
    .slice(0, MAX_TAGS_PER_PROBLEM)
    .map((topic) => topic.tag)
    .sort();

  if (selected.length === 1 && scoredTags.length > 1 && scoredTags[1].score >= SECONDARY_MIN_SCORE) {
    selected.push(scoredTags[1].tag);
    selected.sort();
  }

  return selected;
}

function extractReadmeMetadataFromReadme(): {
  categoryMap: Map<string, CategoryKey>;
  difficultyMap: Map<string, Problem["difficulty"]>;
  starsMap: Map<string, number>;
  conceptsMap: Map<string, string>;
} {
  const categoryMap = new Map<string, CategoryKey>();
  const difficultyMap = new Map<string, Problem["difficulty"]>();
  const starsMap = new Map<string, number>();
  const conceptsMap = new Map<string, string>();

  if (!fs.existsSync(ROOT_README_PATH)) {
    return { categoryMap, difficultyMap, starsMap, conceptsMap };
  }

  const markdown = fs.readFileSync(ROOT_README_PATH, "utf8");
  const rowPattern =
    /^\|\s*\d+\s*\|\s*\[[^\]]+\]\(Problems\/([^\)]+)\)\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/;

  for (const line of markdown.split("\n")) {
    const match = line.match(rowPattern);
    if (!match) {
      continue;
    }

    const rawFileName = match[1].trim();
    const slug = rawFileName.replace(".md", "").toLowerCase().replace(/_/g, "-");
    const rawCategory = match[2].trim();
    const rawComplexity = match[3].trim();
    const complexity = rawComplexity.toLowerCase();
    const concepts = match[4].trim();
    const stars = (rawComplexity.match(/⭐/g) ?? []).length;

    categoryMap.set(slug, normalizeReadmeCategory(rawCategory));

    if (stars > 0) {
      starsMap.set(slug, stars);
    }

    if (complexity.includes("very hard") || complexity.includes("hard")) {
      difficultyMap.set(slug, "hard");
    } else if (complexity.includes("medium")) {
      difficultyMap.set(slug, "medium");
    } else if (complexity.includes("easy")) {
      difficultyMap.set(slug, "easy");
    }

    if (concepts) {
      conceptsMap.set(slug, concepts);
    }
  }

  return { categoryMap, difficultyMap, starsMap, conceptsMap };
}

function inferDifficulty(
  order: number,
  fileName: string,
  difficultyMap: Map<string, Problem["difficulty"]>
): Problem["difficulty"] {
  const mapped = difficultyMap.get(fileName);
  if (mapped) {
    return mapped;
  }

  if (order <= 250) {
    return "hard";
  }
  if (order <= 800) {
    return "medium";
  }
  return "hard";
}

function rebalanceDifficultyMap(
  files: string[],
  difficultyMap: Map<string, Problem["difficulty"]>
): Map<string, Problem["difficulty"]> {
  const adjusted = new Map(difficultyMap);

  const mediumFiles = files.filter((file) => adjusted.get(file) === "medium");
  const hardFiles = files.filter((file) => adjusted.get(file) === "hard");

  const mediumToEasyCount = Math.floor(mediumFiles.length * MEDIUM_TO_EASY_RATIO);
  const hardToMediumCount = Math.floor(hardFiles.length * HARD_TO_MEDIUM_RATIO);

  for (const file of mediumFiles.slice(0, mediumToEasyCount)) {
    adjusted.set(file, "easy");
  }

  for (const file of hardFiles.slice(0, hardToMediumCount)) {
    adjusted.set(file, "medium");
  }

  return adjusted;
}

function scoreProblem(problem: Omit<Problem, "score" | "sheets">): number {
  let score = 0;

  if (problem.batch === 1) {
    score += 80;
  } else if (problem.batch === 2) {
    score += 45;
  } else {
    score += 20;
  }

  if (problem.difficulty === "hard") {
    score += 20;
  }

  const fileToken = problem.fileName.toLowerCase();
  for (const keyword of FOUNDATION_KEYWORDS) {
    if (fileToken.includes(keyword)) {
      score += 14;
    }
  }

  if (problem.category === "infrastructure" || problem.category === "storage") {
    score += 10;
  }

  return score;
}

function assertKnownSheetIds(problems: Problem[], ids: readonly string[], sheetKey: SheetKey): void {
  const knownIds = new Set(problems.map((problem) => problem.id));
  const missing = ids.filter((id) => !knownIds.has(id));

  if (missing.length > 0) {
    throw new Error(`${sheetKey} contains unknown problem id(s): ${missing.join(", ")}`);
  }
}

function appendRemainingProblems(problems: Problem[], selectedIds: readonly string[]): string[] {
  const selected = new Set(selectedIds);
  const remaining = problems
    .filter((problem) => !selected.has(problem.id))
    .sort((a, b) => a.order - b.order)
    .map((problem) => problem.id);

  return [...selectedIds, ...remaining];
}

function computeSheets(problems: Problem[]): Record<SheetKey, string[]> {
  assertKnownSheetIds(problems, ARCH25_IDS, "arch25");
  assertKnownSheetIds(problems, ARCH50_IDS, "arch50");
  assertKnownSheetIds(problems, ARCH75_IDS, "arch75");

  return {
    arch25: [...ARCH25_IDS],
    arch50: [...ARCH50_IDS],
    arch75: [...ARCH75_IDS],
    archAll: appendRemainingProblems(problems, ARCH75_IDS),
  };
}

const loadProblemData = cache(() => {
  const slugs = getAllSlugs();

  const baseProblems = slugs.map((slug, index) => {
    const content = getContent(slug);
    if (!content) {
      throw new Error(`Content not found for slug: ${slug}`);
    }

    const id = content.order.toString();
    const title = content.title;
    // Remove "Design a", "Design an", "Design the" and parentheses
    const cleanTitle = title.replace(/^(Design|Build)\s+(an?|the)?\s*/i, "").replace(/\s*\(.*\)$/, "").replace(/&/g, "and").trim();

    // Find mapping by title
    let mapped = PROBLEM_MAPPING[title];
    if (!mapped) {
      // Try to find a match by clean title
      const key = Object.keys(PROBLEM_MAPPING).find(k => {
        const cleanKey = k.replace(/\s*\(.*\)$/, "").replace(/&/g, "and").trim();
        const ct = cleanTitle.toLowerCase();
        const ck = cleanKey.toLowerCase();
        // Check if they are equal or if one contains the other
        return ct === ck || ct.includes(ck) || ck.includes(ct);
      });
      if (key) {
        mapped = PROBLEM_MAPPING[key];
      } else {
        console.warn(`[Mapping Failed] No match found for: "${title}" (Clean: "${cleanTitle}")`);
      }
    }

    const category = mapped ? normalizeReadmeCategory(mapped.category.toLowerCase()) : "infrastructure";
    const difficulty: "easy" | "medium" | "hard" = mapped ? mapped.difficulty : "hard";
    const stars = difficulty === "easy" ? 2 : difficulty === "medium" ? 3 : 4;
    const tags = inferTags(slug, title, "", "");
    const keyConcepts = "";

    const batch: 1 | 2 | 3 = index < 31 ? 1 : index < 63 ? 2 : 3;

    return {
      id,
      order: content.order,
      major: content.order,
      minor: 0,
      slug: content.slug,
      title,
      fileName: `${slug}.tsx`,
      sourcePath: `content/system-design/problems/${slug}`,
      batch,
      category,
      stars,
      keyConcepts,
      tags,
      difficulty,
    };
  });

  const withScore: Problem[] = baseProblems.map((problem) => ({
    ...problem,
    score: scoreProblem(problem),
    sheets: [],
  }));

  const sheetMembership = computeSheets(withScore);

  const problems = withScore
    .map((problem) => {
      const sheets = (Object.keys(sheetMembership) as SheetKey[]).filter((sheet) =>
        sheetMembership[sheet].includes(problem.id)
      );

      return {
        ...problem,
        sheets,
      };
    })
    .sort((a, b) => a.order - b.order);

  const sheets: Sheet[] = (Object.keys(SHEET_META) as SheetKey[]).map((key) => ({
    ...SHEET_META[key],
    problemIds: sheetMembership[key],
  }));

  return { problems, sheets };
});

const loadCoreConcepts = cache(() => {
  if (!fs.existsSync(CORE_CONCEPTS_DIR)) {
    return [] as CoreConcept[];
  }

  const files = fs
    .readdirSync(CORE_CONCEPTS_DIR)
    .filter((file) => file.toLowerCase().endsWith(".md") && file.toLowerCase() !== "readme.md");

  return files
    .map((file) => {
      const sourcePath = path.join(CORE_CONCEPTS_DIR, file);
      const markdown = fs.readFileSync(sourcePath, "utf8");
      const fallbackTitle = formatTitleFromFilename(file);
      const order = Number(file.match(/^(\d+)/)?.[1] ?? Number.MAX_SAFE_INTEGER);

      return {
        id: file.replace(/\.md$/i, ""),
        slug: toCoreSlug(file),
        title: extractCoreTitle(markdown, fallbackTitle),
        summary: extractCoreSummary(markdown),
        sourcePath,
        order,
      };
    })
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
});

export function getAllProblems(): Problem[] {
  return loadProblemData().problems;
}

export function getProblemBySlug(slug: string): Problem | undefined {
  return getAllProblems().find((problem) => problem.slug === slug);
}

export function getProblemMarkdown(problem: Problem): string {
  return fs.readFileSync(problem.sourcePath, "utf8");
}

export function getSheet(key: SheetKey): Sheet | undefined {
  return loadProblemData().sheets.find((sheet) => sheet.key === key);
}

export function getSheetProblems(key: SheetKey): Problem[] {
  const sheet = getSheet(key);
  if (!sheet) {
    return [];
  }

  const map = new Map(getAllProblems().map((problem) => [problem.id, problem]));
  return sheet.problemIds.map((id) => map.get(id)).filter((p): p is Problem => Boolean(p));
}

export function getAllSheets(): Sheet[] {
  return loadProblemData().sheets;
}

export function getCategories(): Array<{ key: CategoryKey; label: string; count: number }> {
  const problems = getAllProblems();
  return (Object.keys(CATEGORY_LABELS) as CategoryKey[]).map((key) => ({
    key,
    label: CATEGORY_LABELS[key],
    count: problems.filter((problem) => problem.category === key).length,
  }));
}

export function getCategoryLabel(key: CategoryKey): string {
  return CATEGORY_LABELS[key];
}

export function getTags(): Array<{ key: string; count: number }> {
  const counts = new Map<string, number>();
  for (const problem of getAllProblems()) {
    for (const tag of problem.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function getFilterTags(): Array<{ key: string; count: number }> {
  const totalProblems = getAllProblems().length;
  if (totalProblems === 0) {
    return [];
  }

  return getTags().filter(({ count }) => {
    const coverage = count / totalProblems;
    return coverage >= TAG_FILTER_MIN_COVERAGE && coverage <= TAG_FILTER_MAX_COVERAGE;
  });
}

export function getAllCoreConcepts(): CoreConcept[] {
  return loadCoreConcepts();
}

export function getCoreConceptBySlug(slug: string): CoreConcept | undefined {
  return getAllCoreConcepts().find((concept) => concept.slug === slug);
}

export function getCoreConceptMarkdown(concept: CoreConcept): string {
  return fs.readFileSync(concept.sourcePath, "utf8");
}
