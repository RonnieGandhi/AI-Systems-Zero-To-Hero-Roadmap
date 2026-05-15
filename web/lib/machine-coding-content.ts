import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { getAllPatterns, getPattern } from "@/content/machine-coding/design-patterns/registry";
import { getAllProblems, getProblem } from "@/content/machine-coding/problems/registry";

const MACHINE_CODING_DIR = path.resolve(process.cwd(), "..", "machine-coding");
const MACHINE_CODING_PROBLEMS_DIR = path.join(MACHINE_CODING_DIR, "problems");
const MACHINE_CODING_PATTERNS_DIR = path.join(MACHINE_CODING_DIR, "design-patterns");

const PATTERN_PRIORITY: string[] = [
  "singleresponsibility",
  "openclosed",
  "liskovsubstitution",
  "interfacesegregation",
  "dependencyinversion",
  "strategy",
  "factory",
  "observer",
  "decorator",
  "command",
  "adapter",
  "state",
  "singleton",
  "builder",
  "prototype",
  "abstractfactory",
  "proxy",
  "facade",
  "bridge",
  "composite",
  "flyweight",
  "iterator",
  "chainofresponsibility",
  "templatemethod",
  "mediator",
  "memento",
  "interpreter",
  "visitor",
  "mvc",
  "nullobject",
  "objectpool",
];

const PATTERN_PRIORITY_INDEX = new Map(PATTERN_PRIORITY.map((name, index) => [name, index]));

export type MachineCodingSheetKey = "maco30" | "maco60" | "macoAll";

export type MachineCodingItem = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  difficulty: number;
  keyFocus: string;
  sourcePath: string;
  order: number;
};

export type MachineCodingSheet = {
  key: MachineCodingSheetKey;
  name: string;
  description: string;
  itemIds: string[];
};

const SHEET_META: Record<MachineCodingSheetKey, Omit<MachineCodingSheet, "itemIds">> = {
  maco30: {
    key: "maco30",
    name: "MaCo 30",
    description: "Core 30 machine-coding problems — highest ROI for interviews.",
  },
  maco60: {
    key: "maco60",
    name: "MaCo 60",
    description: "MaCo 30 plus extended coverage across all categories.",
  },
  macoAll: {
    key: "macoAll",
    name: "MaCo All",
    description: "Complete list of all 103 machine-coding problems.",
  },
};

function listMarkdownFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".md") && file.toLowerCase() !== "readme.md")
    .sort((a, b) => {
      const numA = Number.parseInt(a.match(/^(\d+)/)?.[1] ?? "0", 10);
      const numB = Number.parseInt(b.match(/^(\d+)/)?.[1] ?? "0", 10);
      return numA !== numB ? numA - numB : a.localeCompare(b);
    });
}

function formatTitleFromFilename(filename: string): string {
  return filename
    .replace(/\.md$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function toSlug(filename: string): string {
  return filename
    .replace(/\.md$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function extractTitle(markdown: string, fallback: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading && heading.length > 0 ? heading : fallback;
}

function extractSummary(markdown: string): string {
  const lines = markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  return lines[0] ?? "Machine coding study note.";
}

type Frontmatter = {
  category?: string;
  difficulty?: number;
  keyFocus?: string;
};

function parseFrontmatter(markdown: string): { frontmatter: Frontmatter; body: string } {
  // Normalize line endings to handle both Unix (\n) and Windows (\r\n)
  const normalized = markdown.replace(/\r\n/g, "\n");
  
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: markdown };
  }

  const raw = match[1];
  const body = match[2];
  const frontmatter: Frontmatter = {};

  for (const line of raw.split("\n")) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) {
      continue;
    }

    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

    if (key === "category") {
      frontmatter.category = value;
    } else if (key === "difficulty") {
      const parsed = Number.parseInt(value, 10);
      if (!Number.isNaN(parsed)) {
        frontmatter.difficulty = parsed;
      }
    } else if (key === "keyFocus") {
      frontmatter.keyFocus = value;
    }
  }

  return { frontmatter, body };
}

function buildItems(dir: string): MachineCodingItem[] {
  const isPatternDir = dir === MACHINE_CODING_PATTERNS_DIR;

  const files = listMarkdownFiles(dir);
  const orderedFiles = isPatternDir
    ? [...files].sort((a, b) => comparePatternPriority(a.replace(/\.md$/i, "").toLowerCase(), b.replace(/\.md$/i, "").toLowerCase()))
    : files;

  return orderedFiles.map((file, index) => {
    const sourcePath = path.join(dir, file);
    const rawMarkdown = fs.readFileSync(sourcePath, "utf8");
    const { frontmatter, body } = parseFrontmatter(rawMarkdown);
    const fallback = formatTitleFromFilename(file);
    const baseName = file.replace(/\.md$/i, "").toLowerCase();

    const inferredCategory = isPatternDir
      ? inferPatternCategory(baseName)
      : "Other";

    return {
      id: file.replace(/\.md$/i, ""),
      slug: toSlug(file),
      title: extractTitle(body, fallback),
      summary: extractSummary(body),
      category: frontmatter.category ?? inferredCategory,
      difficulty: frontmatter.difficulty ?? 0,
      keyFocus: frontmatter.keyFocus ?? "",
      sourcePath,
      order: index + 1,
    };
  });
}

function inferPatternCategory(baseName: string): string {
  const solid = new Set(["singleresponsibility", "openclosed", "liskovsubstitution", "interfacesegregation", "dependencyinversion"]);
  const creational = new Set(["abstractfactory", "builder", "factory", "objectpool", "prototype", "singleton"]);
  const structural = new Set(["adapter", "bridge", "composite", "decorator", "facade", "flyweight", "proxy"]);
  const behavioral = new Set([
    "chainofresponsibility",
    "command",
    "interpreter",
    "iterator",
    "mediator",
    "memento",
    "observer",
    "state",
    "strategy",
    "templatemethod",
    "visitor",
  ]);
  const additional = new Set(["mvc", "nullobject"]);

  if (solid.has(baseName)) {
    return "SOLID Principles";
  }
  if (creational.has(baseName)) {
    return "Creational Patterns";
  }
  if (structural.has(baseName)) {
    return "Structural Patterns";
  }
  if (behavioral.has(baseName)) {
    return "Behavioral Patterns";
  }
  if (additional.has(baseName)) {
    return "Additional Patterns";
  }

  return "Other";
}

function comparePatternPriority(a: string, b: string): number {
  const aRank = PATTERN_PRIORITY_INDEX.get(a);
  const bRank = PATTERN_PRIORITY_INDEX.get(b);

  if (aRank !== undefined && bRank !== undefined) {
    return aRank - bRank;
  }
  if (aRank !== undefined) {
    return -1;
  }
  if (bRank !== undefined) {
    return 1;
  }

  return a.localeCompare(b);
}

export const getAllMachineCodingProblems = cache((): MachineCodingItem[] => {
  return getAllProblems().map((problem, index) => {
    return {
      id: problem.slug,
      slug: problem.slug,
      title: problem.title,
      summary: problem.summary,
      category: problem.category,
      difficulty: problem.difficulty,
      keyFocus: problem.keyFocus,
      sourcePath: "",
      order: index + 1,
    };
  });
});

export const getAllMachineCodingDesignPatterns = cache((): MachineCodingItem[] => {
  return getAllPatterns().map((pattern, index) => {
    return {
      id: pattern.slug,
      slug: pattern.slug,
      title: pattern.title,
      summary: pattern.summary,
      category: inferPatternCategory(pattern.slug),
      difficulty: 0,
      keyFocus: "",
      sourcePath: "",
      order: index + 1,
    };
  });
});

export const getMachineCodingProblemBySlug = cache((slug: string): MachineCodingItem | undefined => {
  return getAllMachineCodingProblems().find((item) => item.slug === slug);
});

export const getMachineCodingDesignPatternBySlug = cache((slug: string): MachineCodingItem | undefined => {
  return getAllMachineCodingDesignPatterns().find((item) => item.slug === slug);
});

export const getMachineCodingProblemMarkdown = cache((item: MachineCodingItem): string => {
  return getProblem(item.slug)?.content ?? "";
});

export const getMachineCodingDesignPatternMarkdown = cache((item: MachineCodingItem): string => {
  return getPattern(item.slug)?.content ?? "";
});

export function getAllMachineCodingSheets(): MachineCodingSheet[] {
  const allProblems = getAllMachineCodingProblems();
  const allIds = allProblems.map((item) => item.id);
  return [
    {
      ...SHEET_META.maco30,
      itemIds: allIds.slice(0, 30),
    },
    {
      ...SHEET_META.maco60,
      itemIds: allIds.slice(0, 60),
    },
    {
      ...SHEET_META.macoAll,
      itemIds: allIds,
    },
  ];
}

export function getMachineCodingSheet(key: MachineCodingSheetKey): MachineCodingSheet | undefined {
  return getAllMachineCodingSheets().find((sheet) => sheet.key === key);
}

export function getMachineCodingSheetItems(key: MachineCodingSheetKey): MachineCodingItem[] {
  const sheet = getMachineCodingSheet(key);
  if (!sheet) {
    return [];
  }

  const byId = new Map(getAllMachineCodingProblems().map((item) => [item.id, item]));
  return sheet.itemIds
    .map((id) => byId.get(id))
    .filter((item): item is MachineCodingItem => Boolean(item));
}
