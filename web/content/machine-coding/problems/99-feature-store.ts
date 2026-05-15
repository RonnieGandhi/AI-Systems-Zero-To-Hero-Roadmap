export const title = "Feature Store (ML)";
export const summary = "Design an ML feature store supporting online (low-latency) and offline (bulk) feature serving, point-in-time correct historical feature retrieval, and feature pipeline registration.";
export const category = "ML";
export const difficulty = 4;
export const keyFocus = "Point-in-time Correctness";
export const content = `# Feature Store (ML)

## Problem statement

Design an ML feature store supporting online (low-latency) and offline (bulk) feature serving, point-in-time correct historical feature retrieval, and feature pipeline registration.

## Core entities

- \`FeatureDefinition\` with name, entity type, transformation logic, freshness SLA
- \`OnlineStore\` (\`Map<entityId, Map<featureName, value>>\`) backed by Redis for <10ms reads
- \`OfflineStore\` (columnar, e.g., Parquet) with timestamped feature rows per entity
- \`FeaturePipeline\` computing features from raw events and writing to both stores
- \`PointInTimeJoiner\` retrieving offline feature values as-of a training label timestamp

## Key design decisions

- Point-in-time correctness: for training data, join features at the exact timestamp of the label event — prevents future data leakage
- Online store freshness: features pushed on entity update; staleness tracked per feature
- Backfill: run pipeline over historical events to populate offline store for past dates

## Interview checklist

1. Register \`FeatureDefinition\` with entity type and SLA
2. Pipeline computes feature; writes to online (latest value) and offline (with timestamp)
3. Online serving: \`getFeatures(entityId, [featureNames])\` from online store < 10ms
4. Offline serving: \`getHistoricalFeatures(entityId, asOfTimestamp, [featureNames])\` — point-in-time lookup
5. Backfill pipeline for historical training data generation`;
