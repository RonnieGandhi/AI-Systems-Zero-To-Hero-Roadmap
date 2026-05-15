export const title = "Metrics Aggregator";
export const summary = "Design a metrics aggregation system collecting raw metric samples, computing rollups at multiple resolutions (1m/5m/1h), and serving percentile queries (p50/p95/p99).";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "Rollup Logic, Percentiles";
export const content = `# Metrics Aggregator

## Problem statement

Design a metrics aggregation system collecting raw metric samples, computing rollups at multiple resolutions (1m/5m/1h), and serving percentile queries (p50/p95/p99).

## Core entities

- \`MetricSample\` (metricName, value, timestamp, tags)
- \`RawStore\` time-series ring buffer per metric
- \`RollupJob\` aggregating raw samples into \`RollupBucket\` (min/max/sum/count/histogram)
- \`PercentileCalculator\` computing p-values from histogram buckets (t-digest or DDSketch)
- \`QueryService\` returning aggregated stats for a time range and resolution

## Key design decisions

- Ring buffer bounds raw storage per metric; older samples rolled up and discarded
- Histogram buckets enable approximate percentile without storing all values
- Multiple rollup resolutions: 1-min raw → 5-min rollup → 1-hour rollup (pyramidal aggregation)

## Interview checklist

1. Accept samples into per-metric ring buffer
2. Rollup job computes min/max/sum/count and histogram per bucket window
3. Serve p50/p95/p99 from histogram using interpolation
4. Query spanning multiple buckets merges rollup data
5. Discuss t-digest for mergeable approximate percentiles`;
