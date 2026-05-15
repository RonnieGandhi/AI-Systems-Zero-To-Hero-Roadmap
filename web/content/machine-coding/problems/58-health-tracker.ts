export const title = "Health Tracker";
export const summary = "Design a health and fitness tracker storing vitals (heart rate, steps, sleep, blood pressure), aggregating daily/weekly stats, and alerting on threshold breaches.";
export const category = "Management";
export const difficulty = 2;
export const keyFocus = "Time-series Data Aggregation";
export const content = `# Health Tracker

## Problem statement

Design a health and fitness tracker storing vitals (heart rate, steps, sleep, blood pressure), aggregating daily/weekly stats, and alerting on threshold breaches.

## Core entities

- \`Measurement\` with type (\`VitalType\`), value, unit, timestamp, deviceId
- \`HealthRecord\` per user storing time-ordered \`Measurement\` list per vital type
- \`AggregationService\` computing daily min/max/avg and weekly rollups
- \`AlertRule\` with vital type, threshold, comparison (above/below), notification target
- \`HealthInsightReport\` with trend summaries

## Key design decisions

- Time-series storage: per-type sorted list of measurements enables efficient range queries
- Aggregation on-demand or pre-computed nightly for yesterday's stats
- Alert evaluation: run after each measurement insertion; fire notification if threshold crossed

## Critical interview points

- Device sync: wearable batches measurements, syncs on connectivity — deduplication by deviceId + timestamp
- Anomaly detection: sudden spike vs gradual trend — configurable window-based z-score check
- Privacy: health data is sensitive — stored encrypted at rest; shared with third-party only with explicit consent

## Interview checklist

1. Store measurements by type in sorted time-series structure
2. Compute daily aggregates (min/max/avg/count) for a vital type
3. Evaluate alert rules on each new measurement
4. Generate weekly trend summary per vital
5. Discuss time-series database (InfluxDB/TimescaleDB) for production scale`;
