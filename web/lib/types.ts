export type HldSheetKey = "arch25" | "arch50" | "arch75" | "archAll";
export type MacoSheetKey = "maco30" | "maco60" | "macoAll";
export type SheetKey = HldSheetKey | MacoSheetKey;

export type CategoryKey =
  | "web-services"
  | "infrastructure"
  | "storage"
  | "search"
  | "messaging"
  | "social"
  | "realtime-systems"
  | "media-streaming"
  | "commerce-marketplace"
  | "fintech-payments"
  | "geo-location"
  | "data-analytics"
  | "machine-learning"
  | "ai-applied-systems"
  | "observability-devops"
  | "security-trust";

export interface Problem {
  id: string;
  order: number;
  major: number;
  minor?: number;
  slug: string;
  title: string;
  fileName: string;
  sourcePath: string;
  batch: 1 | 2 | 3;
  category: CategoryKey;
  stars: number;
  keyConcepts: string;
  tags: string[];
  difficulty: "easy" | "medium" | "hard";
  targetLevel?: "senior" | "staff";
  score: number;
  sheets: SheetKey[];
  companies?: string[];
  creationDate?: string;
  isoDate?: string;
  author?: string;
  readTime?: number;
}

export interface Sheet {
  key: SheetKey;
  name: string;
  description: string;
  problemIds: string[];
}

export interface ArticleProgressMetrics {
  completedAt: number;
  timeSpentSeconds: number;
  variant?: "entry" | "senior" | "staff" | "interview" | "deep-dive" | "base" | string;
  weightApplied?: number;
  depthTier?: "speed" | "solid" | "deep";
  weightedTimeSpentSeconds?: number;
}

export type ProgressValue = boolean | number | ArticleProgressMetrics | null | undefined;
export type ProgressMap = Record<string, ProgressValue>;

