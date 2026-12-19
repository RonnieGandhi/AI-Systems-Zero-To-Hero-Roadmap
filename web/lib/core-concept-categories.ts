export type CoreCategoryKey =
  | "foundations"
  | "data-consistency"
  | "performance-traffic"
  | "events-streaming"
  | "storage-filesystems"
  | "resilience-advanced";

export const CORE_CATEGORY_CONFIG: Array<{ key: CoreCategoryKey; label: string; min: number; max: number }> = [
  { key: "foundations", label: "Foundations", min: 1, max: 5 },
  { key: "data-consistency", label: "Data and Consistency", min: 6, max: 11 },
  { key: "performance-traffic", label: "Performance and Traffic", min: 12, max: 16 },
  { key: "events-streaming", label: "Events and Streaming", min: 17, max: 20 },
  { key: "storage-filesystems", label: "Storage and Filesystems", min: 21, max: 24 },
  { key: "resilience-advanced", label: "Resilience and Advanced Structures", min: 25, max: 30 },
];

export function coreConceptCategory(order: number): { key: CoreCategoryKey; label: string } {
  const match = CORE_CATEGORY_CONFIG.find((entry) => order >= entry.min && order <= entry.max);
  return match ?? CORE_CATEGORY_CONFIG[CORE_CATEGORY_CONFIG.length - 1];
}
