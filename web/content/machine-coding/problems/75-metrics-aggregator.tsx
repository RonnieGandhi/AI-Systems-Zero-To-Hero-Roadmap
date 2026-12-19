import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Metrics Aggregator";
export const summary = "Design a metrics aggregation system collecting raw metric samples, computing rollups at multiple resolutions (1m/5m/1h), and serving percentile queries (p50/p95/p99).";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "Rollup Logic, Percentiles";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class MetricSample {
    private final String metricName;
    private final double value;
    private final long timestampMs;
    private final Map<String, String> tags;

    public MetricSample(String metricName, double value, long timestampMs, Map<String, String> tags) {
        this.metricName = metricName;
        this.value = value;
        this.timestampMs = timestampMs;
        this.tags = new HashMap<>(tags);
    }

    public String getMetricName() { return metricName; }
    public double getValue() { return value; }
    public long getTimestampMs() { return timestampMs; }
    public Map<String, String> getTags() { return tags; }
}

class RollupBucket {
    private final long startTimeMs;
    private final long endTimeMs;
    private double min;
    private double max;
    private double sum;
    private long count;
    private final double[] bucketBoundaries;
    private final long[] histogramCounts;

    public RollupBucket(long startTimeMs, long endTimeMs, double[] bucketBoundaries) {
        this.startTimeMs = startTimeMs;
        this.endTimeMs = endTimeMs;
        this.min = Double.MAX_VALUE;
        this.max = Double.NEGATIVE_INFINITY; // MIN_VALUE is the smallest positive double, which breaks negative samples
        this.sum = 0.0;
        this.count = 0;
        this.bucketBoundaries = bucketBoundaries.clone();
        this.histogramCounts = new long[bucketBoundaries.length + 1];
    }

    public synchronized void recordValue(double val) {
        this.count++;
        this.sum += val;
        if (val < this.min) this.min = val;
        if (val > this.max) this.max = val;

        int bucketIndex = bucketBoundaries.length;
        for (int i = 0; i < bucketBoundaries.length; i++) {
            if (val <= bucketBoundaries[i]) {
                bucketIndex = i;
                break;
            }
        }
        this.histogramCounts[bucketIndex]++;
    }

    public synchronized void merge(RollupBucket other) {
        if (other == null || other.count == 0) return;
        this.count += other.count;
        this.sum += other.sum;
        this.min = Math.min(this.min, other.min);
        this.max = Math.max(this.max, other.max);
        for (int i = 0; i < this.histogramCounts.length; i++) {
            this.histogramCounts[i] += other.histogramCounts[i];
        }
    }

    public long getStartTimeMs() { return startTimeMs; }
    public long getEndTimeMs() { return endTimeMs; }
    public synchronized double getMin() { return count == 0 ? 0.0 : min; }
    public synchronized double getMax() { return count == 0 ? 0.0 : max; }
    public synchronized double getSum() { return sum; }
    public synchronized long getCount() { return count; }
    public double[] getBucketBoundaries() { return bucketBoundaries; }
    public synchronized long[] getHistogramCounts() { return histogramCounts.clone(); }
}

class PercentileCalculator {
    public static double computePercentile(RollupBucket bucket, double percentile) {
        if (bucket == null || bucket.getCount() == 0) {
            return 0.0;
        }
        if (percentile < 0.0 || percentile > 100.0) {
            throw new IllegalArgumentException("Percentile must be between 0 and 100");
        }

        double target = bucket.getCount() * (percentile / 100.0);
        double[] boundaries = bucket.getBucketBoundaries();
        long[] counts = bucket.getHistogramCounts();

        double cumulativeCount = 0.0;
        double prevBoundary = 0.0;

        for (int i = 0; i < counts.length; i++) {
            double currentBoundary;
            if (i < boundaries.length) {
                currentBoundary = boundaries[i];
            } else {
                currentBoundary = bucket.getMax() * 1.5;
                if (currentBoundary <= prevBoundary) {
                    currentBoundary = prevBoundary + 100.0;
                }
            }

            long bucketCount = counts[i];
            if (cumulativeCount + bucketCount >= target) {
                if (bucketCount == 0) {
                    return prevBoundary;
                }
                double needed = target - cumulativeCount;
                double ratio = needed / bucketCount;
                return prevBoundary + (currentBoundary - prevBoundary) * ratio;
            }

            cumulativeCount += bucketCount;
            prevBoundary = currentBoundary;
        }

        return bucket.getMax();
    }
}

class MetricsAggregator {
    private final ConcurrentHashMap<String, Queue<MetricSample>> rawStores = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<RollupBucket>> rollups1m = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<RollupBucket>> rollups5m = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<RollupBucket>> rollups1h = new ConcurrentHashMap<>();
    private final double[] bucketBoundaries = {10.0, 50.0, 100.0, 250.0, 500.0, 1000.0, 2500.0, 5000.0, 10000.0};

    public void recordSample(String metricName, double value, Map<String, String> tags) {
        rawStores.computeIfAbsent(metricName, k -> new ConcurrentLinkedQueue<>())
                 .offer(new MetricSample(metricName, value, System.currentTimeMillis(), tags));
    }

    public void runRollup1m(String metricName, long windowStartMs) {
        long windowEndMs = windowStartMs + 60000;
        Queue<MetricSample> queue = rawStores.get(metricName);
        if (queue == null) return;

        RollupBucket bucket = new RollupBucket(windowStartMs, windowEndMs, bucketBoundaries);

        while (true) {
            MetricSample sample = queue.peek();
            if (sample == null) break;
            if (sample.getTimestampMs() >= windowEndMs) {
                break; // belongs to a future window
            }
            queue.poll();
            if (sample.getTimestampMs() >= windowStartMs) {
                bucket.recordValue(sample.getValue());
            }
        }

        rollups1m.computeIfAbsent(metricName, k -> new CopyOnWriteArrayList<>()).add(bucket);
    }

    public void runRollup5m(String metricName, long windowStartMs) {
        long windowEndMs = windowStartMs + 300000;
        List<RollupBucket> buckets1m = rollups1m.get(metricName);
        if (buckets1m == null) return;

        RollupBucket bucket5m = new RollupBucket(windowStartMs, windowEndMs, bucketBoundaries);
        for (RollupBucket b1m : buckets1m) {
            if (b1m.getStartTimeMs() >= windowStartMs && b1m.getEndTimeMs() <= windowEndMs) {
                bucket5m.merge(b1m);
            }
        }
        rollups5m.computeIfAbsent(metricName, k -> new CopyOnWriteArrayList<>()).add(bucket5m);
    }

    public void runRollup1h(String metricName, long windowStartMs) {
        long windowEndMs = windowStartMs + 3600000;
        List<RollupBucket> buckets5m = rollups5m.get(metricName);
        if (buckets5m == null) return;

        RollupBucket bucket1h = new RollupBucket(windowStartMs, windowEndMs, bucketBoundaries);
        for (RollupBucket b5m : buckets5m) {
            if (b5m.getStartTimeMs() >= windowStartMs && b5m.getEndTimeMs() <= windowEndMs) {
                bucket1h.merge(b5m);
            }
        }
        rollups1h.computeIfAbsent(metricName, k -> new CopyOnWriteArrayList<>()).add(bucket1h);
    }

    public List<RollupBucket> query(String metricName, long startTimeMs, long endTimeMs, String resolution) {
        List<RollupBucket> source;
        if ("1m".equals(resolution)) {
            source = rollups1m.get(metricName);
        } else if ("5m".equals(resolution)) {
            source = rollups5m.get(metricName);
        } else {
            source = rollups1h.get(metricName);
        }

        if (source == null) return Collections.emptyList();

        List<RollupBucket> result = new ArrayList<>();
        for (RollupBucket b : source) {
            if (b.getStartTimeMs() >= startTimeMs && b.getEndTimeMs() <= endTimeMs) {
                result.add(b);
            }
        }
        return result;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== JAVA METRICS AGGREGATOR SIMULATION ===");
        MetricsAggregator aggregator = new MetricsAggregator();
        Map<String, String> tags = Map.of("env", "prod");

        long startTime = System.currentTimeMillis();

        aggregator.recordSample("api.latency", 120.5, tags);
        aggregator.recordSample("api.latency", 85.0, tags);
        aggregator.recordSample("api.latency", 450.0, tags);
        aggregator.recordSample("api.latency", 12.0, tags);

        aggregator.runRollup1m("api.latency", startTime - 10000);

        List<RollupBucket> buckets = aggregator.query("api.latency", startTime - 20000, startTime + 100000, "1m");
        System.out.println("Query returned buckets: " + buckets.size());
        if (!buckets.isEmpty()) {
            RollupBucket b = buckets.get(0);
            System.out.println("Min: " + b.getMin());
            System.out.println("Max: " + b.getMax());
            System.out.println("Count: " + b.getCount());
            System.out.println("p50: " + PercentileCalculator.computePercentile(b, 50.0));
            System.out.println("p95: " + PercentileCalculator.computePercentile(b, 95.0));
            System.out.println("p99: " + PercentileCalculator.computePercentile(b, 99.0));
        }
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface MetricSample {
  metricName: string;
  value: number;
  timestampMs: number;
  tags: Record<string, string>;
}

export class RollupBucket {
  public startTimeMs: number;
  public endTimeMs: number;
  public min: number;
  public max: number;
  public sum: number;
  public count: number;
  public bucketBoundaries: number[];
  public histogramCounts: number[];

  constructor(startTimeMs: number, endTimeMs: number, bucketBoundaries: number[]) {
    this.startTimeMs = startTimeMs;
    this.endTimeMs = endTimeMs;
    this.min = Infinity;
    this.max = -Infinity;
    this.sum = 0;
    this.count = 0;
    this.bucketBoundaries = [...bucketBoundaries];
    this.histogramCounts = Array.from({ length: bucketBoundaries.length + 1 }, () => 0);
  }

  public recordValue(val: number): void {
    this.count++;
    this.sum += val;
    if (val < this.min) this.min = val;
    if (val > this.max) this.max = val;

    let bucketIndex = this.bucketBoundaries.length;
    for (let i = 0; i < this.bucketBoundaries.length; i++) {
      if (val <= this.bucketBoundaries[i]) {
        bucketIndex = i;
        break;
      }
    }
    this.histogramCounts[bucketIndex]++;
  }

  public merge(other: RollupBucket): void {
    if (!other || other.count === 0) return;
    this.count += other.count;
    this.sum += other.sum;
    this.min = Math.min(this.min, other.min);
    this.max = Math.max(this.max, other.max);
    for (let i = 0; i < this.histogramCounts.length; i++) {
      this.histogramCounts[i] += other.histogramCounts[i];
    }
  }

  public getMin(): number {
    return this.count === 0 ? 0 : this.min;
  }

  public getMax(): number {
    return this.count === 0 ? 0 : this.max;
  }
}

export class PercentileCalculator {
  public static computePercentile(bucket: RollupBucket, percentile: number): number {
    if (!bucket || bucket.count === 0) {
      return 0;
    }
    if (percentile < 0 || percentile > 100) {
      throw new Error("Percentile must be between 0 and 100");
    }

    const target = bucket.count * (percentile / 100);
    const boundaries = bucket.bucketBoundaries;
    const counts = bucket.histogramCounts;

    let cumulativeCount = 0;
    let prevBoundary = 0;

    for (let i = 0; i < counts.length; i++) {
      let currentBoundary: number;
      if (i < boundaries.length) {
        currentBoundary = boundaries[i];
      } else {
        currentBoundary = bucket.getMax() * 1.5;
        if (currentBoundary <= prevBoundary) {
          currentBoundary = prevBoundary + 100;
        }
      }

      const bucketCount = counts[i];
      if (cumulativeCount + bucketCount >= target) {
        if (bucketCount === 0) {
          return prevBoundary;
        }
        const needed = target - cumulativeCount;
        const ratio = needed / bucketCount;
        return prevBoundary + (currentBoundary - prevBoundary) * ratio;
      }

      cumulativeCount += bucketCount;
      prevBoundary = currentBoundary;
    }

    return bucket.getMax();
  }
}

export class MetricsAggregatorService {
  private rawStores = new Map<string, MetricSample[]>();
  private rollups1m = new Map<string, RollupBucket[]>();
  private rollups5m = new Map<string, RollupBucket[]>();
  private rollups1h = new Map<string, RollupBucket[]>();
  private readonly bucketBoundaries = [10, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

  public recordMetric(metricName: string, value: number, tags: Record<string, string> = {}): void {
    if (!this.rawStores.has(metricName)) {
      this.rawStores.set(metricName, []);
    }
    this.rawStores.get(metricName)!.push({
      metricName,
      value,
      timestampMs: Date.now(),
      tags
    });
  }

  public rollup1m(metricName: string, windowStartMs: number): void {
    const rawSamples = this.rawStores.get(metricName) || [];
    const windowEndMs = windowStartMs + 60000;
    
    const windowSamples = rawSamples.filter(
      s => s.timestampMs >= windowStartMs && s.timestampMs < windowEndMs
    );

    const bucket = new RollupBucket(windowStartMs, windowEndMs, this.bucketBoundaries);
    for (const sample of windowSamples) {
      bucket.recordValue(sample.value);
    }

    if (!this.rollups1m.has(metricName)) {
      this.rollups1m.set(metricName, []);
    }
    this.rollups1m.get(metricName)!.push(bucket);

    // Bounded evictions
    this.rawStores.set(
      metricName,
      rawSamples.filter(s => s.timestampMs >= windowEndMs)
    );
  }

  public rollup5m(metricName: string, windowStartMs: number): void {
    const windowEndMs = windowStartMs + 300000;
    const buckets1m = this.rollups1m.get(metricName) || [];

    const target1mBuckets = buckets1m.filter(
      b => b.startTimeMs >= windowStartMs && b.endTimeMs <= windowEndMs
    );

    const bucket5m = new RollupBucket(windowStartMs, windowEndMs, this.bucketBoundaries);
    for (const b1m of target1mBuckets) {
      bucket5m.merge(b1m);
    }

    if (!this.rollups5m.has(metricName)) {
      this.rollups5m.set(metricName, []);
    }
    this.rollups5m.get(metricName)!.push(bucket5m);
  }

  public rollup1h(metricName: string, windowStartMs: number): void {
    const windowEndMs = windowStartMs + 3600000;
    const buckets5m = this.rollups5m.get(metricName) || [];

    const target5mBuckets = buckets5m.filter(
      b => b.startTimeMs >= windowStartMs && b.endTimeMs <= windowEndMs
    );

    const bucket1h = new RollupBucket(windowStartMs, windowEndMs, this.bucketBoundaries);
    for (const b5m of target5mBuckets) {
      bucket1h.merge(b5m);
    }

    if (!this.rollups1h.has(metricName)) {
      this.rollups1h.set(metricName, []);
    }
    this.rollups1h.get(metricName)!.push(bucket1h);
  }

  public query(metricName: string, startTimeMs: number, endTimeMs: number, resolution: "1m" | "5m" | "1h"): RollupBucket[] {
    let sourceBuckets: RollupBucket[] = [];
    if (resolution === "1m") {
      sourceBuckets = this.rollups1m.get(metricName) || [];
    } else if (resolution === "5m") {
      sourceBuckets = this.rollups5m.get(metricName) || [];
    } else {
      sourceBuckets = this.rollups1h.get(metricName) || [];
    }

    return sourceBuckets.filter(
      b => b.startTimeMs >= startTimeMs && b.endTimeMs <= endTimeMs
    );
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS METRICS AGGREGATOR DEMO ===");
  const service = new MetricsAggregatorService();
  const startTime = Date.now();

  service.recordMetric("api.latency", 120.5, { env: "prod" });
  service.recordMetric("api.latency", 85, { env: "prod" });
  service.recordMetric("api.latency", 450, { env: "prod" });
  service.recordMetric("api.latency", 12, { env: "prod" });

  service.rollup1m("api.latency", startTime - 10000);

  const buckets = service.query("api.latency", startTime - 20000, startTime + 100000, "1m");
  console.log(\`Query returned buckets: \${buckets.length}\`);
  if (buckets.length > 0) {
    const b = buckets[0];
    console.log(\`Min: \${b.getMin()}\`);
    console.log(\`Max: \${b.getMax()}\`);
    console.log(\`Count: \${b.count}\`);
    console.log(\`p50: \${PercentileCalculator.computePercentile(b, 50)}\`);
    console.log(\`p95: \${PercentileCalculator.computePercentile(b, 95)}\`);
    console.log(\`p99: \${PercentileCalculator.computePercentile(b, 99)}\`);
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
import threading
from typing import Dict, List

class MetricSample:
    def __init__(self, metric_name: str, value: float, timestamp_ms: int, tags: dict):
        self.metric_name = metric_name
        self.value = value
        self.timestamp_ms = timestamp_ms
        self.tags = tags

class RollupBucket:
    def __init__(self, start_time_ms: int, end_time_ms: int, bucket_boundaries: List[float]):
        self.start_time_ms = start_time_ms
        self.end_time_ms = end_time_ms
        self.min = float("inf")
        self.max = float("-inf")
        self.sum = 0.0
        self.count = 0
        self.bucket_boundaries = list(bucket_boundaries)
        self.histogram_counts = [0] * (len(bucket_boundaries) + 1)
        self.lock = threading.Lock()

    def record_value(self, val: float) -> None:
        with self.lock:
            self.count += 1
            self.sum += val
            if val < self.min:
                self.min = val
            if val > self.max:
                self.max = val

            bucket_index = len(self.bucket_boundaries)
            for i, boundary in enumerate(self.bucket_boundaries):
                if val <= boundary:
                    bucket_index = i
                    break
            self.histogram_counts[bucket_index] += 1

    def merge(self, other: "RollupBucket") -> None:
        if not other:
            return
        with self.lock:
            with other.lock:
                if other.count == 0:
                    return
                self.count += other.count
                self.sum += other.sum
                self.min = min(self.min, other.min)
                self.max = max(self.max, other.max)
                for i in range(len(self.histogram_counts)):
                    self.histogram_counts[i] += other.histogram_counts[i]

    def get_min(self) -> float:
        with self.lock:
            return 0.0 if self.count == 0 else self.min

    def get_max(self) -> float:
        with self.lock:
            return 0.0 if self.count == 0 else self.max

    def get_count(self) -> int:
        with self.lock:
            return self.count

    def get_histogram_counts(self) -> List[int]:
        with self.lock:
            return list(self.histogram_counts)

class PercentileCalculator:
    @staticmethod
    def compute_percentile(bucket: RollupBucket, percentile: float) -> float:
        if not bucket or bucket.get_count() == 0:
            return 0.0
        if not (0.0 <= percentile <= 100.0):
            raise ValueError("Percentile must be between 0 and 100")

        target = bucket.get_count() * (percentile / 100.0)
        boundaries = bucket.bucket_boundaries
        counts = bucket.get_histogram_counts()

        cumulative_count = 0.0
        prev_boundary = 0.0

        for i, bucket_count in enumerate(counts):
            if i < len(boundaries):
                current_boundary = boundaries[i]
            else:
                current_boundary = bucket.get_max() * 1.5
                if current_boundary <= prev_boundary:
                    current_boundary = prev_boundary + 100.0

            if cumulative_count + bucket_count >= target:
                if bucket_count == 0:
                    return prev_boundary
                needed = target - cumulative_count
                ratio = needed / bucket_count
                return prev_boundary + (current_boundary - prev_boundary) * ratio

            cumulative_count += bucket_count
            prev_boundary = current_boundary

        return bucket.get_max()

class MetricsAggregator:
    def __init__(self):
        self.raw_stores: Dict[str, List[MetricSample]] = {}
        self.rollups_1m: Dict[str, List[RollupBucket]] = {}
        self.rollups_5m: Dict[str, List[RollupBucket]] = {}
        self.rollups_1h: Dict[str, List[RollupBucket]] = {}
        self.bucket_boundaries = [10.0, 50.0, 100.0, 250.0, 500.0, 1000.0, 2500.0, 5000.0, 10000.0]
        self.lock = threading.Lock()

    def record_sample(self, metric_name: str, value: float, tags: dict = None) -> None:
        with self.lock:
            if metric_name not in self.raw_stores:
                self.raw_stores[metric_name] = []
            self.raw_stores[metric_name].append(
                MetricSample(metric_name, value, int(time.time() * 1000), tags or {})
            )

    def run_rollup_1m(self, metric_name: str, window_start_ms: int) -> None:
        window_end_ms = window_start_ms + 60000
        with self.lock:
            raw_samples = self.raw_stores.get(metric_name, [])
            window_samples = [s for s in raw_samples if window_start_ms <= s.timestamp_ms < window_end_ms]
            bucket = RollupBucket(window_start_ms, window_end_ms, self.bucket_boundaries)
            for sample in window_samples:
                bucket.record_value(sample.value)

            if metric_name not in self.rollups_1m:
                self.rollups_1m[metric_name] = []
            self.rollups_1m[metric_name].append(bucket)

            # Evict processed
            self.raw_stores[metric_name] = [s for s in raw_samples if s.timestamp_ms >= window_end_ms]

    def run_rollup_5m(self, metric_name: str, window_start_ms: int) -> None:
        window_end_ms = window_start_ms + 300000
        with self.lock:
            buckets_1m = self.rollups_1m.get(metric_name, [])
            target_1m = [b for b in buckets_1m if window_start_ms <= b.start_time_ms and b.end_time_ms <= window_end_ms]
            bucket_5m = RollupBucket(window_start_ms, window_end_ms, self.bucket_boundaries)
            for b1m in target_1m:
                bucket_5m.merge(b1m)

            if metric_name not in self.rollups_5m:
                self.rollups_5m[metric_name] = []
            self.rollups_5m[metric_name].append(bucket_5m)

    def run_rollup_1h(self, metric_name: str, window_start_ms: int) -> None:
        window_end_ms = window_start_ms + 3600000
        with self.lock:
            buckets_5m = self.rollups_5m.get(metric_name, [])
            target_5m = [b for b in buckets_5m if window_start_ms <= b.start_time_ms and b.end_time_ms <= window_end_ms]
            bucket_1h = RollupBucket(window_start_ms, window_end_ms, self.bucket_boundaries)
            for b5m in target_5m:
                bucket_1h.merge(b5m)

            if metric_name not in self.rollups_1h:
                self.rollups_1h[metric_name] = []
            self.rollups_1h[metric_name].append(bucket_1h)

    def query(self, metric_name: str, start_time_ms: int, end_time_ms: int, resolution: str) -> List[RollupBucket]:
        with self.lock:
            if resolution == "1m":
                source = self.rollups_1m.get(metric_name, [])
            elif resolution == "5m":
                source = self.rollups_5m.get(metric_name, [])
            else:
                source = self.rollups_1h.get(metric_name, [])

            return [b for b in source if start_time_ms <= b.start_time_ms and b.end_time_ms <= end_time_ms]

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON METRICS AGGREGATOR DEMO ===")
    aggregator = MetricsAggregator()
    start_time = int(time.time() * 1000)

    aggregator.record_sample("api.latency", 120.5, {"env": "prod"})
    aggregator.record_sample("api.latency", 85.0, {"env": "prod"})
    aggregator.record_sample("api.latency", 450.0, {"env": "prod"})
    aggregator.record_sample("api.latency", 12.0, {"env": "prod"})

    aggregator.run_rollup_1m("api.latency", start_time - 10000)

    buckets = aggregator.query("api.latency", start_time - 20000, start_time + 100000, "1m")
    print(f"Query returned buckets: {len(buckets)}")
    if buckets:
        b = buckets[0]
        print(f"Min: {b.get_min()}")
        print(f"Max: {b.get_max()}")
        print(f"Count: {b.get_count()}")
        print(f"p50: {PercentileCalculator.compute_percentile(b, 50.0)}")
        print(f"p95: {PercentileCalculator.compute_percentile(b, 95.0)}")
        print(f"p99: {PercentileCalculator.compute_percentile(b, 99.0)}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "75-metrics-aggregator",
  quickCard: {
    kind: "lld",
    entities: [
      "MetricsAggregator",
      "MetricSample",
      "RollupBucket",
      "PercentileCalculator",
    ],
    patterns: [
      { pattern: "Pyramidal Tiered Aggregation", where: "1-minute buckets merge into 5-minute ones and those into 1-hour ones, so a raw sample is touched only once." },
      { pattern: "Fixed Histogram Sketch", where: "Each bucket counts values into fixed boundaries, so percentiles are estimated in constant memory and bins merge by addition." },
      { pattern: "Single Responsibility", where: "`PercentileCalculator` holds the interpolation math and `RollupBucket` its statistics, so `MetricsAggregator` only routes samples and tiers." },
    ],
    keyIdea: "Store only mergeable statistics. Sum, count, min, max and histogram bins all combine by addition, so coarser tiers come from merging finer buckets with no raw rescan, and a fixed histogram keeps percentile memory constant at any volume.",
    hazard: "Samples lost or torn while a rollup sweep runs. The Java sweep polls a `ConcurrentLinkedQueue` only up to the window end, so fresh samples stay, and `recordValue()` and `merge()` are `synchronized` against torn counts.",
    extensions: [
      "Group buckets by `MetricSample` tags such as host or region, keeping one bucket series per tag combination.",
      "Replace linear interpolation with DDSketch or t-digest when wide histogram bins make p99 too coarse.",
      "Retention policy that drops 1-minute buckets once the covering 1-hour bucket exists, so memory stays bounded.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The scheduler retries runRollup1m for a window that already ran. Do samples get counted twice?",
        answer: "No, because the first sweep polled those samples off the ConcurrentLinkedQueue, so a second sweep finds nothing to count. But it still builds an empty RollupBucket and adds it to rollups1m, so query returns two buckets for one window, and the empty one reports min as zero. I would keep buckets in a sorted map keyed by window start and skip a window that exists. Two sweeps running at the same moment can still both peek the same head sample, so the sweep needs one lock per metric.",
        level: "senior",
      },
      {
        question: "Two writer threads record samples a millisecond apart and the later timestamp lands in the queue first. What happens at the window edge?",
        answer: "recordSample takes the timestamp before offer, so queue order can differ slightly from time order. The drain loop in runRollup1m stops at the first head with a timestamp at or after windowEndMs, so an earlier sample behind it waits. The next sweep polls it, sees it is before its windowStartMs, and drops it silently. I would only roll up windows that ended a few seconds ago, and count late samples into the existing bucket instead of discarding them. The cost is that results lag by the grace period.",
        level: "staff",
      },
      {
        question: "How do you test PercentileCalculator without relying on the real clock?",
        answer: "The percentile math needs no clock. Build a RollupBucket with the shared boundaries and call recordValue with 12, 85, 120.5 and 450. The count is four, so the p50 target rank is two. That rank crosses the bin ending at 100, and the interpolation returns 100. Add edge cases for an empty bucket, which returns zero, and a value above the last boundary. For the aggregator, runRollup1m already takes windowStartMs, but recordSample reads System.currentTimeMillis, so add a timestamp overload or a clock.",
        level: "senior",
      },
      {
        question: "Latency in milliseconds and a ratio between zero and one share the same aggregator. What goes wrong?",
        answer: "MetricsAggregator owns one bucketBoundaries array, so every ratio lands in the first bin, which spans zero to ten, and its percentiles are meaningless. Boundaries should come from per metric configuration. Buckets for one metric must keep identical boundaries forever, because RollupBucket.merge adds histogramCounts index by index and does not check lengths. PercentileCalculator also starts from zero, so negative values interpolate wrongly. If bins stay too coarse for p99, put DDSketch behind an estimator interface.",
        level: "staff",
      },
      {
        question: "The service now runs on fifty hosts and you need one global p99. What do you change?",
        answer: "Never average the per host p99 values. Each host keeps its own MetricsAggregator and ships finished RollupBucket objects, and a central one merges them. This works because merge adds count, sum and histogramCounts, and takes min and max, so the result equals one big bucket. It needs identical bucketBoundaries and windows aligned to the same minute boundaries on every host. Clock skew then decides which window a sample lands in. The cost is that a missing host's bucket silently lowers the count unless you track which hosts reported.",
        level: "staff",
      },
      {
        question: "MetricSample carries tags but we need p99 per region. Where does it break?",
        answer: "rawStores and every rollup map are keyed only by metric name, so all regions mix into one bucket and recordSample never reads the tags. I would introduce a key made of the name plus the tags sorted by key and use it in all four maps. runRollup and query then take that key. The risk is cardinality, since each tag combination holds its own queue and bucket lists forever. Cap the allowed tag keys, or reject a new combination past a limit. Without a cap, a tag such as user id exhausts memory.",
        level: "senior",
      },
      {
        question: "The five minute rollup returns far fewer samples than the one minute buckets hold. Why?",
        answer: "runRollup5m only merges a 1m bucket whose start and end both fall inside the window. If the caller starts one minute windows at arbitrary times, like the demo's startTime minus ten seconds, those buckets straddle the five minute edges and are skipped without any error. I would have MetricsAggregator align windowStartMs down to a multiple of the tier size itself, instead of trusting callers. query has the same rule, so partial buckets never show up. Also an unknown resolution string falls through to the hour list, so use an enum.",
        level: "senior",
      },
    ],
  },
  title: "Metrics Aggregator",
  order: 75,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Time-Series Sample Ingestion</strong>: Captures high-frequency raw float samples decorated with metadata labels.</li>
              <li><strong>Tiered Multi-Resolution Aggregators</strong>: Computes tiered windowed summaries (1-minute, 5-minute, and 1-hour rolls) using pyramidal consolidation.</li>
              <li><strong>Approximate Percentiles (Histogram Buckets)</strong>: Employs boundary arrays and linear interpolation algorithms to resolve p50, p95, and p99 metrics under low memory overhead.</li>
              <li><strong>Range Query API</strong>: Filters, maps, and returns consolidated stats across custom intervals and resolution levels.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Full Alerting Engine</strong>: Excludes threshold evaluation loops and integration webhooks.</li>
              <li><strong>Cold Data Compression</strong>: Skips filesystem serialization and Gorillas/Chimp XOR float delta-compression techniques to prioritize memory structure and interpolation mechanics.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Raw samples flow into per-minute buckets that merge upward into coarser tiers, while a stateless calculator derives percentiles from each bucket's histogram. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Metrics Aggregator  ·  UML Class Diagram
================================================================================================================

                ┌───────────────────────────────────────────────────┐
                │                 MetricsAggregator                 │
                ├───────────────────────────────────────────────────┤
                │ - rawStores: Map<String, Queue<MetricSample>>     │
                │ - rollups1m: Map<String, List<RollupBucket>>      │
                │ - rollups5m: Map<String, List<RollupBucket>>      │
                │ - rollups1h: Map<String, List<RollupBucket>>      │
                │ - bucketBoundaries: double[]                      │
                ├───────────────────────────────────────────────────┤
                │ + recordSample(name, value, tags)                 │
                │ + runRollup1m/5m/1h(name, start)  «AHA merge up»  │
                │ + query(name, start, end, res)                    │
                └─────────────────────────┬─────────────────────────┘
                                          │
                      ┌───────────────────┴────────────────────┬───────────────────────────────────────────────┐
                      │ tiered buckets                         │ raw input                                     │ reads bucket
                      ▼                                        ▼                                               ▼
  ┌───────────────────────────────────────┐     ┌─────────────────────────────┐     ┌────────────────────────────────────────────────────┐
  │             RollupBucket              │     │        MetricSample         │     │                      «static»                      │
  ├───────────────────────────────────────┤     ├─────────────────────────────┤     │                PercentileCalculator                │
  │ - startTimeMs, endTimeMs: long        │     │ - metricName: String        │     ├────────────────────────────────────────────────────┤
  │ - min, max, sum: double  count: long  │     │ - value: double             │     │ + computePercentile(bucket, p)  «AHA interpolate»  │
  │ - bucketBoundaries: double[]          │     │ - timestampMs: long         │     └────────────────────────────────────────────────────┘
  │ - histogramCounts: long[]             │     │ - tags: Map<String,String>  │
  ├───────────────────────────────────────┤     └─────────────────────────────┘
  │ + recordValue(v)                      │
  │ + merge(other)  «AHA additive»        │
  └───────────────────────────────────────┘

  Pyramid: raw ─1m─▶ RollupBucket ─merge─▶ 5m ─merge─▶ 1h   (each tier reuses the tier below, sample touched once)

  AHA: all stats are MERGEABLE (sum/count/min/max combine; histogram bins add elementwise), so coarser tiers are
  built by ADDING finer buckets -- no re-scan of raw data. Fixed histogram => constant memory regardless of volume;
  percentile = find rank (count*p/100), locate crossing bin, then LINEARLY interpolate within it (approx, no raw kept).

  Legend:   ──▶ association    merge = elementwise add    «static» stateless calculator    histogram = fixed bins
`} />
          <ul>
            <li><strong>RollupBucket</strong>: Holds min, max, sum, count, and a histogram, and knows how to merge another bucket into itself.</li>
            <li><strong>Tiered rollups</strong>: The aggregator keeps 1m, 5m, and 1h bucket lists, each tier built from the one below it.</li>
            <li><strong>PercentileCalculator</strong>: A stateless helper that interpolates p50, p95, and p99 from a bucket's histogram.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Pyramidal Tiered Aggregation Pattern</strong>: Reuses lower-tier aggregated buckets to compute higher-tier summaries, minimizing duplicate iterations over raw data.</li>
            <li><strong>Percentile Calculator Is A Static Helper, Not A Strategy</strong>: <code>PercentileCalculator.computePercentile</code> is a static method that callers invoke directly, and there is no estimator interface. Swapping in DDSketch or t-digest would first need that interface.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>PercentileCalculator</code> holds the interpolation arithmetic and <code>RollupBucket</code> owns its statistics and merging. <code>MetricsAggregator</code> still handles ingestion, rollup scheduling and range querying together.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Pyramidal Rollups & Histogram Percentiles",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two ideas let this system answer percentile queries over long ranges cheaply: aggregates that compose, and a histogram that approximates percentiles in fixed memory.</p>
          <h3>Mergeable Aggregates Build A Pyramid</h3>
          <p>Recomputing a one-hour summary from raw samples every time would be wasteful. The aha moment is that the chosen statistics are all mergeable: sum, count, min, and max of a union are simple combinations of the parts, and histogram bins add elementwise. So a 5-minute bucket is built by merging five 1-minute buckets, and an hour from twelve 5-minute buckets. Each raw sample is touched once at the base tier, and every coarser tier reuses the tier below, turning rollups into cheap additions.</p>
          <h3>Why Means Are Not Enough</h3>
          <p>Averages hide tail latency, so the system tracks percentiles. Storing every sample to compute an exact p99 would cost unbounded memory. Instead each bucket keeps a fixed histogram: counts of values falling between preset boundaries. Memory is constant regardless of sample volume, and crucially histograms merge by adding bins, which is what makes them survive the pyramid.</p>
          <h3>Interpolating A Percentile</h3>
          <p>To find p95, compute the target rank as count times the percentile, then walk the bins accumulating counts until the running total crosses that rank. The answer lies inside the crossing bin, so the calculator linearly interpolates between that bin's lower and upper boundary using how far into the bin the target fell. This yields a close estimate with no raw data retained.</p>
          <ol>
            <li>Record each raw sample into the current 1-minute bucket and histogram.</li>
            <li>Merge lower tiers upward since all stats are additive.</li>
            <li>For a percentile, find the rank and locate the crossing bin.</li>
            <li>Interpolate within that bin for the estimated value.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Pyramidal Consolidation & Percentile Interpolation</h3>
          <ol>
            <li><strong>Raw Ingestion & Eviction</strong>:
              <ol type="a">
                <li>Accept raw metric samples and buffer them in memory.</li>
                <li>At 1-minute intervals, collect all samples in the window, generate the 1-minute rollup bucket, and evict the aggregated raw samples.</li>
              </ol>
            </li>
            <li><strong>Pyramidal Tier Rollup</strong>:
              <ol type="a">
                <li>Every 5 minutes, query the 1-minute buckets in the target window.</li>
                <li>Merge them into a single 5-minute bucket by aggregating min, max, sum, count, and adding up matching histogram bins.</li>
                <li>Every 1 hour, repeat this process to combine twelve 5-minute buckets into a single 1-hour rollup bucket.</li>
              </ol>
            </li>
            <li><strong>Percentile Calculation via Histogram Interpolation</strong>:
              <ol type="a">
                <li>Determine the target sample rank: <code>{"target = count * percentile / 100"}</code>.</li>
                <li>Scan the histogram bins to locate the boundary where the cumulative count crosses the target.</li>
                <li>Apply linear interpolation inside that bin range: <code>{"value = lower_boundary + bin_width * (needed / bin_count)"}</code>.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            Ensuring high-frequency ingestion does not block rollup scheduler calculations:
          </p>
          <ul>
            <li><strong>Thread-Safe Stores</strong>: The Java aggregator keeps its raw samples in a <code>ConcurrentLinkedQueue</code> and its rollups in <code>CopyOnWriteArrayList</code> values of a <code>ConcurrentHashMap</code>, so ingestion never waits for a sweep. The Python blueprint holds one <code>Lock</code> around each aggregator operation, and TypeScript runs on a single thread.</li>
            <li><strong>Draining Only The Closed Window</strong>: The Java 1-minute rollup polls the queue only while the head sample is older than the window end, so samples that arrive during the sweep keep their place. It assumes one rollup caller per metric, because two concurrent sweeps could both peek the same head sample.</li>
            <li><strong>Synchronized Buckets</strong>: <code>RollupBucket.recordValue</code> and <code>merge</code> are <code>synchronized</code> in Java and guarded by a per-bucket lock in Python, so concurrent updates cannot tear the count, sum and histogram.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating pyramidal aggregation windows, histogram bucketing, and linear percentile interpolation in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A metrics aggregator is a windowed rollup and approximation problem, so it connects to other counting and real-time designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/72-live-reactions" className="content-internal-link">Live Reactions</Link> shares windowed flush-and-aggregate mechanics.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/74-like-count-sharded" className="content-internal-link">Sharded Like Count</Link> shares periodic rollup into cached aggregates.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/76-realtime-dashboard" className="content-internal-link">Realtime Dashboard</Link> visualizes these aggregated series.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps percentile math and bucket statistics out of the aggregator.</li>
          </ul>
        </div>
      ),
    },
  ],
};
