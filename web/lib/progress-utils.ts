import type { ArticleProgressMetrics, ProgressValue } from "./types";

export interface DepthTierInfo {
  tier: "speed" | "solid" | "deep";
  label: string;
  badge: string;
  xp: number;
  description: string;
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
 * Extract actual time spent in seconds from any progress value format.
 */
export function getProgressTimeSpent(val: ProgressValue): number {
  if (typeof val === "object" && val !== null && typeof val.timeSpentSeconds === "number") {
    return val.timeSpentSeconds;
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
