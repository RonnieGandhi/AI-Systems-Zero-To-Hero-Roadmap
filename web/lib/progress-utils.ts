import type { ArticleProgressMetrics, ProgressValue } from "./types";

export interface DepthTierInfo {
  tier: "speed" | "solid" | "deep";
  label: string;
  badge: string;
  xp: number;
  description: string;
}

export interface UserTierInfo {
  tier: string;
  badge: string;
  level: number;
}

/**
 * Maps solved problem counts (System Design + Machine Coding) to study-progress tiers.
 * Single-track gating ensures HLD-only and LLD-only learners progress fairly.
 */
export function calculateUserTier(params: {
  totalSolved: number;
  sysDesignSolved: number;
  mcSolved?: number;
}): UserTierInfo {
  const { sysDesignSolved, mcSolved = 0 } = params;
  const problemsSolved = sysDesignSolved + mcSolved;

  if (problemsSolved >= 100) {
    return { tier: "Master", badge: "👑 Master", level: 6 };
  }
  if (problemsSolved >= 60) {
    return { tier: "Expert", badge: "⚡️ Expert", level: 5 };
  }
  if (problemsSolved >= 30) {
    return { tier: "Advanced", badge: "🧠 Advanced", level: 4 };
  }
  if (problemsSolved >= 15) {
    return { tier: "Proficient", badge: "🚀 Proficient", level: 3 };
  }
  if (problemsSolved >= 5) {
    return { tier: "Consistent", badge: "🛠️ Consistent", level: 2 };
  }
  return { tier: "Starter", badge: "🌱 Starter", level: 1 };
}

/**
 * Safely computes complete user domain solved stats and engineering tier from user progress json.
 */
export function computeUserStatsFromProgress(rawProgress: Record<string, any> = {}) {
  const hldProgress = rawProgress["hld-progress"] || {};
  const mcProgress = rawProgress["machine-coding-problems-progress"] || {};
  const coreProgress = rawProgress["hld-core-progress"] || {};
  const mcPatternsProgress = rawProgress["machine-coding-patterns-progress"] || {};
  const aiInfraProgress = rawProgress["ai-infra-progress"] || {};
  const appliedAiProgress = rawProgress["applied-ai-progress"] || {};

  let totalXp = 0;
  let weeklyXp = 0;
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  const seenIds = new Set<string>();

  // idNamespace keeps a new category's ids from colliding with ids already counted in another one.
  const processCategory = (progressMap: any, countXp: boolean, idNamespace = "") => {
    let solvedCount = 0;
    Object.entries(progressMap).forEach(([id, val]: [string, any]) => {
      if (isProgressCompleted(val) && !seenIds.has(idNamespace + id)) {
        seenIds.add(idNamespace + id);
        solvedCount++;
        if (!countXp) return;

        const wTime = getCappedWeightedTimeSpent(val);
        const completedAt = getProgressTimestamp(val);

        const xpGained = wTime > 0 ? Math.max(15, Math.round((wTime / 60) * 10)) : 15;

        totalXp += xpGained;

        // Add to weekly XP if completed in the last 7 days
        if (completedAt && (Date.now() - completedAt) < SEVEN_DAYS_MS) {
          weeklyXp += xpGained;
        }
      }
    });
    return solvedCount;
  };

  const sysDesignSolved = processCategory(hldProgress, true);
  const mcSolved = processCategory(mcProgress, true);
  const coreSolved = processCategory(coreProgress, false);
  const patternsSolved = processCategory(mcPatternsProgress, false);
  const aiInfraSolved = processCategory(aiInfraProgress, true, "ai-infra:");
  const appliedAiSolved = processCategory(appliedAiProgress, true, "applied-ai:");

  const totalSolved = sysDesignSolved + mcSolved + coreSolved + patternsSolved + aiInfraSolved + appliedAiSolved;
  const tierInfo = calculateUserTier({ totalSolved, sysDesignSolved, mcSolved });

  return {
    totalSolved,
    sysDesignSolved,
    mcSolved,
    coreSolved,
    patternsSolved,
    aiInfraSolved,
    appliedAiSolved,
    totalXp,
    weeklyXp,
    tier: tierInfo.tier,
    badge: tierInfo.badge,
    level: tierInfo.level,
  };
}

/**
 * Gets the active user-selected depth level from localStorage ("entry" | "senior" | "staff").
 */
export function getActivePreferredDepth(): string | undefined {
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem("preferred-depth");
    if (saved === "staff" || saved === "senior" || saved === "entry") {
      return saved;
    }
  }
  return undefined;
}

/**
 * Maps problem difficulty, targetLevel, and user preferred-depth to standard leaderboard variant ("entry" | "senior" | "staff") and weight multiplier.
 * Active user-selected preferred-depth ("staff", "senior", "entry") takes top priority.
 */
export function resolveVariantLevel(
  difficulty?: string | number,
  targetLevel?: string,
  preferredDepth?: string
): {
  variant: "entry" | "senior" | "staff";
  weight: number;
} {
  const activePref = preferredDepth || getActivePreferredDepth();
  if (activePref === "staff" || activePref === "senior" || activePref === "entry") {
    const weight = activePref === "staff" ? 2.0 : activePref === "senior" ? 1.5 : 1.0;
    return { variant: activePref as "entry" | "senior" | "staff", weight };
  }

  const level = targetLevel?.toLowerCase();
  const diff = String(difficulty || "").toLowerCase();

  if (level === "staff" || diff === "hard" || (typeof difficulty === "number" && difficulty >= 4)) {
    return { variant: "staff", weight: 2.0 };
  }
  if (level === "senior" || diff === "medium" || (typeof difficulty === "number" && difficulty === 3)) {
    return { variant: "senior", weight: 1.5 };
  }
  return { variant: "entry", weight: 1.0 };
}

/**
 * Calculates reading depth tier based on actual time spent vs estimated read time.
 */
export function calculateReadingDepthTier(
  timeSpentSeconds: number,
  estimatedReadTimeMinutes: number = 15
): DepthTierInfo {
  const targetSeconds = Math.max(1, estimatedReadTimeMinutes * 60);
  const ratio = timeSpentSeconds / targetSeconds;

  if (ratio < 0.3) {
    return {
      tier: "speed",
      label: "Speed Reader",
      badge: "Speed Reader ⚡️",
      xp: 5,
      description: "Fast scan completed!",
    };
  }

  if (ratio <= 0.8) {
    return {
      tier: "solid",
      label: "Solid Grasp",
      badge: "Solid Grasp 🧠",
      xp: 15,
      description: "Great focus & comprehension!",
    };
  }

  return {
    tier: "deep",
    label: "Deep Dive",
    badge: "Deep Dive 🤿",
    xp: 30,
    description: "Mastery achieved with dedicated study!",
  };
}

/**
 * Creates a structured ArticleProgressMetrics object when completing an article.
 */
export function createProgressMetric(params: {
  timeSpentSeconds: number;
  estimatedReadTimeMinutes?: number;
  difficulty?: string | number;
  targetLevel?: string;
  preferredDepth?: string;
  isCompleted?: boolean;
  customWeight?: number;
}): ArticleProgressMetrics {
  const {
    timeSpentSeconds,
    estimatedReadTimeMinutes = 15,
    difficulty,
    targetLevel,
    preferredDepth,
    isCompleted = true,
    customWeight,
  } = params;

  const { variant, weight } = resolveVariantLevel(difficulty, targetLevel, preferredDepth);
  const appliedWeight = customWeight ?? weight;
  const depth = calculateReadingDepthTier(timeSpentSeconds, estimatedReadTimeMinutes);
  const weightedTime = Math.round(timeSpentSeconds * appliedWeight);

  return {
    completedAt: isCompleted ? Date.now() : 0,
    timeSpentSeconds,
    variant,
    weightApplied: appliedWeight,
    depthTier: depth.tier,
    weightedTimeSpentSeconds: weightedTime,
  };
}

/**
 * Check if a progress value represents a completed article across all historical formats:
 * - boolean: true/false
 * - number: unix timestamp (> 0)
 * - object: ArticleProgressMetrics (with completedAt > 0)
 */
export function isProgressCompleted(val: ProgressValue): boolean {
  if (!val) return false;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val > 0;
  if (typeof val === "object" && val !== null) {
    return Boolean(val.completedAt && val.completedAt > 0);
  }
  return false;
}

/**
 * Extract completion timestamp in ms from any progress value format.
 */
export function getProgressTimestamp(val: ProgressValue): number | null {
  if (!val) return null;
  if (typeof val === "number") return val;
  if (typeof val === "object" && val !== null && typeof val.completedAt === "number" && val.completedAt > 0) {
    return val.completedAt;
  }
  return null;
}

/**
 * Extract earliest completion timestamp in ms across all category maps in rawProgress.
 */
export function getEarliestProgressTimestamp(rawProgress: Record<string, any> = {}): number | null {
  let minTs: number | null = null;
  Object.values(rawProgress).forEach((catMap) => {
    if (typeof catMap === "object" && catMap !== null) {
      Object.values(catMap).forEach((val: any) => {
        const ts = getProgressTimestamp(val);
        if (ts && ts > 0) {
          if (minTs === null || ts < minTs) {
            minTs = ts;
          }
        }
      });
    }
  });
  return minTs;
}

/**
 * Extract actual time spent in seconds from any progress value format.
 */
export function getProgressTimeSpent(val: ProgressValue): number {
  if (typeof val === "object" && val !== null && typeof val.timeSpentSeconds === "number") {
    return val.timeSpentSeconds;
  }
  return 0;
}

/**
 * Maximum active reading time (seconds) counted toward XP for a single problem
 * so leaving an article tab open does not disproportionately inflate XP.
 */
export const MAX_XP_TIME_SECONDS = 1800; // 30 minutes

/**
 * Extract weighted time spent in seconds capped at MAX_XP_TIME_SECONDS raw seconds.
 */
export function getCappedWeightedTimeSpent(val: ProgressValue): number {
  if (typeof val === "object" && val !== null) {
    const w = val.weightApplied ?? 1.0;
    if (typeof val.timeSpentSeconds === "number" && val.timeSpentSeconds > 0) {
      const cappedSeconds = Math.min(val.timeSpentSeconds, MAX_XP_TIME_SECONDS);
      return Math.round(cappedSeconds * w);
    }
    if (typeof val.weightedTimeSpentSeconds === "number" && val.weightedTimeSpentSeconds > 0) {
      return Math.round(Math.min(val.weightedTimeSpentSeconds, MAX_XP_TIME_SECONDS * w));
    }
  }
  return 0;
}

/**
 * Extract weighted time spent in seconds from any progress value format.
 */
export function getWeightedTimeSpent(val: ProgressValue): number {
  if (typeof val === "object" && val !== null) {
    if (typeof val.weightedTimeSpentSeconds === "number") {
      return val.weightedTimeSpentSeconds;
    }
    if (typeof val.timeSpentSeconds === "number") {
      const w = val.weightApplied ?? 1.0;
      return Math.round(val.timeSpentSeconds * w);
    }
  }
  return 0;
}

/**
 * Intelligently merges cloud & local progress maps with full backward compatibility.
 * Retains accumulated time spent across both devices/sessions.
 */
export function mergeProgressMaps(
  mapA: Record<string, ProgressValue> = {},
  mapB: Record<string, ProgressValue> = {}
): Record<string, ProgressValue> {
  const merged: Record<string, ProgressValue> = { ...mapA };

  for (const [key, valB] of Object.entries(mapB)) {
    const valA = merged[key];

    if (!valA) {
      merged[key] = valB;
      continue;
    }

    if (!valB) {
      continue;
    }

    const isAObj = typeof valA === "object" && valA !== null;
    const isBObj = typeof valB === "object" && valB !== null;

    if (isBObj && !isAObj) {
      const tsA = getProgressTimestamp(valA);
      const metricB = valB as ArticleProgressMetrics;
      merged[key] = {
        ...metricB,
        completedAt: tsA ? Math.min(tsA, metricB.completedAt || Date.now()) : metricB.completedAt,
      };
      continue;
    }

    if (isAObj && !isBObj) {
      const tsB = getProgressTimestamp(valB);
      const metricA = valA as ArticleProgressMetrics;
      merged[key] = {
        ...metricA,
        completedAt: tsB ? Math.min(tsB, metricA.completedAt || Date.now()) : metricA.completedAt,
      };
      continue;
    }

    if (isAObj && isBObj) {
      const metricA = valA as ArticleProgressMetrics;
      const metricB = valB as ArticleProgressMetrics;
      
      const isDoneA = Boolean(metricA.completedAt && metricA.completedAt > 0);
      const isDoneB = Boolean(metricB.completedAt && metricB.completedAt > 0);

      const tsA = metricA.completedAt || Number.MAX_SAFE_INTEGER;
      const tsB = metricB.completedAt || Number.MAX_SAFE_INTEGER;
      const combinedCompletedAt = (isDoneA || isDoneB) ? Math.min(tsA, tsB) : 0;

      const maxTimeSpent = Math.max(metricA.timeSpentSeconds || 0, metricB.timeSpentSeconds || 0);

      merged[key] = {
        completedAt: combinedCompletedAt,
        timeSpentSeconds: maxTimeSpent,
        variant: metricB.variant || metricA.variant || "entry",
        weightApplied: Math.max(metricA.weightApplied || 1, metricB.weightApplied || 1),
        depthTier: metricB.depthTier || metricA.depthTier,
        weightedTimeSpentSeconds: Math.max(
          metricA.weightedTimeSpentSeconds || 0,
          metricB.weightedTimeSpentSeconds || 0
        ),
      };
      continue;
    }

    const tsA = getProgressTimestamp(valA);
    const tsB = getProgressTimestamp(valB);

    if (tsA && tsB) {
      merged[key] = Math.min(tsA, tsB);
    } else {
      merged[key] = valA || valB;
    }
  }

  return merged;
}
