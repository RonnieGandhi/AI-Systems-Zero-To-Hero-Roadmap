export const title = "A/B Testing Library";
export const summary = "Design an A/B testing library supporting experiment creation with multiple variants, deterministic user bucketing, traffic allocation, feature flag integration, and experiment result tracking.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Hashing, User Bucketing";
export const content = `# A/B Testing Library

## Problem statement

Design an A/B testing library supporting experiment creation with multiple variants, deterministic user bucketing, traffic allocation, feature flag integration, and experiment result tracking.

## Core entities

- \`Experiment\` with name, variants (each with weight), status (DRAFT, RUNNING, STOPPED)
- \`Variant\` with name, traffic percentage, and associated feature config
- \`BucketingService\` hashing \`userId + experimentId\` to a consistent bucket (0–99)
- \`ExposureLogger\` recording \`userId + experimentId + variantName + timestamp\`
- \`FeatureFlagService\` returning variant config for a given user

## Key design decisions

- Deterministic bucketing: \`hash(userId + experimentId) % 100\` ensures same user always gets same variant
- Traffic allocation: variant ranges defined as \`[start, end)\` within 0–99; mutually exclusive and exhaustive
- Override: specific users can be force-assigned to a variant for internal testing

## Critical interview points

- Mutual exclusion: if two experiments target the same user, they must be on independent hash spaces (different salt) or explicitly excluded
- Holdout group: a permanent control group never exposed to any experiment — special variant with reserved bucket range
- Statistical significance: library tracks exposures and conversions; significance test run offline or in analytics pipeline

## Interview checklist

1. Hash \`userId + experimentId\` to bucket 0–99
2. Map bucket to variant using range configuration
3. Check experiment status before assignment; return default on DRAFT/STOPPED
4. Log exposure event with deduplication (only once per user per experiment)
5. Discuss namespace isolation between concurrent experiments`;
