export type CoreCategoryKey =
  | "reasoning-and-contracts"
  | "state-and-consistency"
  | "traffic-and-placement"
  | "events-and-derivation"
  | "durable-storage"
  | "coordination-and-specialized";

export const CORE_CATEGORY_CONFIG: Array<{ key: CoreCategoryKey; label: string; min: number; max: number }> = [
  { key: "reasoning-and-contracts", label: "Reasoning and Contracts", min: 1, max: 5 },
  { key: "state-and-consistency", label: "State and Consistency", min: 6, max: 11 },
  { key: "traffic-and-placement", label: "Traffic and Placement", min: 12, max: 16 },
  { key: "events-and-derivation", label: "Events and Derived State", min: 17, max: 20 },
  { key: "durable-storage", label: "Durable Storage", min: 21, max: 24 },
  { key: "coordination-and-specialized", label: "Coordination and Specialized Systems", min: 25, max: 42 },
];

const categoryOverrides: Record<number, CoreCategoryKey> = {
  31: "reasoning-and-contracts",
  32: "reasoning-and-contracts",
  36: "state-and-consistency",
  39: "traffic-and-placement",
  40: "state-and-consistency",
  41: "coordination-and-specialized",
  42: "state-and-consistency",
};

export function coreConceptCategory(order: number): { key: CoreCategoryKey; label: string } {
  const key = categoryOverrides[order];
  if (key) return { key, label: CORE_CATEGORY_CONFIG.find((entry) => entry.key === key)!.label };
  const match = CORE_CATEGORY_CONFIG.find((entry) => order >= entry.min && order <= entry.max);
  if (!match) throw new Error(`No Design Primitive category registered for concept ${order}`);
  return { key: match.key, label: match.label };
}
