import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { getAllPatterns, getPattern } from "@/content/machine-coding/design-patterns/registry";
import { getAllProblems, getProblem } from "@/content/machine-coding/problems/registry";
import { problemsMetadata } from "@/content/machine-coding/problems/metadata";
import { enrichContentItems } from "./content-meta";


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
  creationDate?: string;
  isoDate?: string;
  author?: string;
  readTime?: number;
  sheets?: MachineCodingSheetKey[];
  tags?: string[];
  companies?: string[];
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
    description: "Complete list of all 110 machine-coding problems.",
  },
};



export const getAllMachineCodingProblems = cache((): MachineCodingItem[] => {
  // The registry is alphabetical ("100" sorts before "11"), so sort by the numeric slug prefix to make MaCo 30 and MaCo 60 the first 30 and 60 problems.
  const numericPrefix = (slug: string) => Number.parseInt(slug, 10);
  const ordered = [...getAllProblems()].sort((a, b) => numericPrefix(a.slug) - numericPrefix(b.slug));
  const rawProblems = ordered.map((problem, index) => {
    const meta = problemsMetadata[problem.slug];
    const category = meta ? meta.category : (problem.category as any)?.toString() || "";
    const keyFocus = meta ? meta.keyFocus : (problem.keyFocus as any)?.toString() || "";
    
    // Generate tags based on category and keyFocus
    const tags = [category.toLowerCase().replace(/\s+/g, "-")];
    if (keyFocus) {
      keyFocus.split(",").forEach((t: string) => {
        const clean = t.trim().toLowerCase().replace(/\s+/g, "-");
        if (clean && !tags.includes(clean)) {
          tags.push(clean);
        }
      });
    }

    // Determine sheets based on index
    const sheets: MachineCodingSheetKey[] = [];
    if (index < 30) {
      sheets.push("maco30", "maco60", "macoAll");
    } else if (index < 60) {
      sheets.push("maco60", "macoAll");
    } else {
      sheets.push("macoAll");
    }

    return {
      id: problem.slug,
      slug: problem.slug,
      title: meta ? meta.title : (problem.title as any)?.toString() || "",
      summary: meta ? meta.summary : (problem.summary as any)?.toString() || "",
      category,
      difficulty: meta ? meta.difficulty : problem.difficulty,
      keyFocus,
      sourcePath: "",
      order: index + 1,
      sheets,
      tags,
      companies: meta ? ((meta as any).companies || []) : [],
    };
  });
  return enrichContentItems(rawProblems, "machine-coding-problem");
});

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
  const concurrency = new Set(["threadpool", "blockingqueue", "readwritelock", "deadlockavoidance"]);
  const framework = new Set(["lldinterviewframework"]);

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
  if (concurrency.has(baseName)) {
    return "Concurrency Primitives";
  }
  if (framework.has(baseName)) {
    return "Interview Framework";
  }

  return "Other";
}

export const getAllMachineCodingDesignPatterns = cache((): MachineCodingItem[] => {
  const rawPatterns = getAllPatterns().map((pattern, index) => {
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
  return enrichContentItems(rawPatterns, "design-pattern");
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
  return "";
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
