/** Legacy boilerplate from early senior-depth generator — detect to show a better UI */

export const LEGACY_GENERIC_IN_SCOPE = [
  "Core functional flows and API contracts",
  "High-level architecture with major components",
  "Data model and storage choices with rationale",
  "Capacity estimation with shown math",
  "Failure modes and mitigations",
] as const;

export const LEGACY_GENERIC_OUT_OF_SCOPE = [
  "Full ML model training pipeline internals (unless core to the problem)",
  "Detailed frontend/UI implementation",
  "Organization-level team structure",
  "Exact cloud pricing negotiations",
] as const;

export const LEGACY_GENERIC_ASSUMPTIONS = [
  "Multi-tenant SaaS with global user base unless stated otherwise",
  "Standard 3-tier reliability target (99.9%–99.99%) — clarify early",
  "Team can operate managed services (RDS, S3, Kafka) where appropriate",
] as const;

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export const GENERIC_FALLBACK_OUT_OF_SCOPE_MARKERS = [
  "Full ML model training pipeline internals",
  "Full payment settlement, PCI audit, and PSP contract details",
  "Full identity provider / OAuth SSO platform (#76)",
] as const;

export function isGenericFallbackOutOfScope(outOfScope: string[]): boolean {
  return (
    outOfScope.includes("Full ML model training pipeline internals") &&
    outOfScope.includes("Full payment settlement, PCI audit, and PSP contract details")
  );
}

/** @deprecated use isGenericFallbackOutOfScope for partial template detection */
export function isLegacyGenericPreamble(preamble: {
  inScope: string[];
  outOfScope: string[];
  assumptions: string[];
}): boolean {
  return (
    arraysEqual(preamble.inScope, LEGACY_GENERIC_IN_SCOPE) &&
    arraysEqual(preamble.outOfScope, LEGACY_GENERIC_OUT_OF_SCOPE) &&
    arraysEqual(preamble.assumptions, LEGACY_GENERIC_ASSUMPTIONS)
  );
}
