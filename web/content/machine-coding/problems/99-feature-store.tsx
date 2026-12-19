"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Feature Store (ML)";
export const summary = "Design an ML feature store supporting online (low-latency) and offline (bulk) feature serving, point-in-time correct historical feature retrieval, and feature pipeline registration.";
export const category = "ML";
export const difficulty = 4;
export const keyFocus = "Point-in-time Correctness";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class FeatureDefinition {
    private final String name;
    private final String entityType;
    private final String description;

    public FeatureDefinition(String name, String entityType, String description) {
        this.name = name;
        this.entityType = entityType;
        this.description = description;
    }

    public String getName() { return name; }
    public String getEntityType() { return entityType; }
    public String getDescription() { return description; }
}

class FeatureValue {
    private final Object value;
    private final long timestamp;

    public FeatureValue(Object value, long timestamp) {
        this.value = value;
        this.timestamp = timestamp;
    }

    public Object getValue() { return value; }
    public long getTimestamp() { return timestamp; }
}

class FeatureStore {
    private final ConcurrentHashMap<String, FeatureDefinition> registry = new ConcurrentHashMap<>();
    
    // Online Store: entityId -> (featureName -> FeatureValue)
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, FeatureValue>> onlineStore = new ConcurrentHashMap<>();

    // Offline Store: entityId -> (featureName -> ConcurrentSkipListMap<Long, Object>) (Timestamps sorted naturally).
    // The skip list keeps floorEntry and stays safe when ingests and as-of reads overlap.
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, ConcurrentSkipListMap<Long, Object>>> offlineStore = new ConcurrentHashMap<>();

    public void registerFeature(FeatureDefinition definition) {
        registry.put(definition.getName(), definition);
    }

    public void ingestFeature(String entityId, String featureName, Object value, long timestamp) {
        if (!registry.containsKey(featureName)) {
            throw new IllegalArgumentException("Feature not registered: " + featureName);
        }
        if (value == null) {
            // ConcurrentSkipListMap cannot hold null, so reject it before either store is touched.
            throw new IllegalArgumentException("Feature value must not be null: " + featureName);
        }

        // 1. Ingest to Online Store (Always keep the latest timestamp)
        onlineStore.computeIfAbsent(entityId, k -> new ConcurrentHashMap<>())
                   .compute(featureName, (k, existing) -> {
                       if (existing == null || timestamp >= existing.getTimestamp()) {
                           return new FeatureValue(value, timestamp);
                       }
                       return existing;
                   });

        // 2. Ingest to Offline Store (Append to timeseries for bulk analysis & training joins)
        offlineStore.computeIfAbsent(entityId, k -> new ConcurrentHashMap<>())
                    .computeIfAbsent(featureName, k -> new ConcurrentSkipListMap<>())
                    .put(timestamp, value);
    }

    public Map<String, Object> getOnlineFeatures(String entityId, List<String> featureNames) {
        Map<String, Object> result = new HashMap<>();
        Map<String, FeatureValue> entityFeatures = onlineStore.get(entityId);
        if (entityFeatures == null) return result;

        for (String name : featureNames) {
            FeatureValue val = entityFeatures.get(name);
            if (val != null) {
                result.put(name, val.getValue());
            }
        }
        return result;
    }

    public Map<String, Object> getHistoricalFeatures(String entityId, List<String> featureNames, long asOfTimestamp) {
        Map<String, Object> result = new HashMap<>();
        ConcurrentHashMap<String, ConcurrentSkipListMap<Long, Object>> entityFeatures = offlineStore.get(entityId);
        if (entityFeatures == null) return result;

        for (String name : featureNames) {
            ConcurrentSkipListMap<Long, Object> history = entityFeatures.get(name);
            if (history != null) {
                // floorEntry returns the greatest timestamp <= asOfTimestamp (Point-in-time Correct)
                Map.Entry<Long, Object> entry = history.floorEntry(asOfTimestamp);
                if (entry != null) {
                    result.put(name, entry.getValue());
                }
            }
        }
        return result;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== ML FEATURE STORE SIMULATION RUNNER ===");
        FeatureStore store = new FeatureStore();

        // Register features
        store.registerFeature(new FeatureDefinition("session_count", "user", "Total sessions of the user"));
        store.registerFeature(new FeatureDefinition("fraud_risk", "user", "ML model calculated fraud probability"));
        System.out.println("Registered features: session_count, fraud_risk");

        // Ingest features over time
        System.out.println("\\nIngesting historical feature data...");
        // User 1 updates
        store.ingestFeature("user_123", "session_count", 5, 1000L);
        store.ingestFeature("user_123", "fraud_risk", 0.02, 1000L);

        store.ingestFeature("user_123", "session_count", 6, 2000L);
        store.ingestFeature("user_123", "fraud_risk", 0.15, 2000L);

        store.ingestFeature("user_123", "session_count", 8, 3000L);
        store.ingestFeature("user_123", "fraud_risk", 0.82, 3000L);

        System.out.println("Ingestion complete.");

        // Query Online Features (should be latest values)
        System.out.println("\\n--- ONLINE FEATURE SERVING (Low latency) ---");
        List<String> queryFeatures = Arrays.asList("session_count", "fraud_risk");
        Map<String, Object> onlineVals = store.getOnlineFeatures("user_123", queryFeatures);
        System.out.println("Online Features for user_123: " + onlineVals);

        // Query Historical Features (Point-in-Time Correctness / AS-OF Joins)
        System.out.println("\\n--- HISTORICAL POINT-IN-TIME RETRIEVAL (AS-OF JOINS) ---");
        
        long[] asOfTimes = { 500L, 1000L, 1500L, 2000L, 2500L, 3500L };
        for (long time : asOfTimes) {
            Map<String, Object> histVals = store.getHistoricalFeatures("user_123", queryFeatures, time);
            System.out.println("AS-OF Timestamp " + time + " -> " + histVals);
        }
        
        System.out.println("\\nSimulation completed successfully.");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface FeatureValue {
  value: any;
  timestamp: number;
}

export class FeatureDefinition {
  constructor(
    public name: string,
    public entityType: string,
    public description: string
  ) {}
}

export class FeatureStoreService {
  private registry = new Map<string, FeatureDefinition>();
  private onlineStore = new Map<string, Map<string, FeatureValue>>();
  private offlineStore = new Map<string, Map<string, { timestamp: number; value: any }[]>>();

  public registerFeature(definition: FeatureDefinition): void {
    this.registry.set(definition.name, definition);
  }

  public ingestFeature(entityId: string, featureName: string, value: any, timestamp: number): void {
    if (!this.registry.has(featureName)) {
      throw new Error("Feature " + featureName + " not registered.");
    }

    // 1. Write to Online Cache (keeps latest value)
    if (!this.onlineStore.has(entityId)) {
      this.onlineStore.set(entityId, new Map());
    }
    const onlineMap = this.onlineStore.get(entityId)!;
    const existing = onlineMap.get(featureName);
    if (!existing || timestamp >= existing.timestamp) {
      onlineMap.set(featureName, { value, timestamp });
    }

    // 2. Write to Offline Ledger (historical tracking)
    if (!this.offlineStore.has(entityId)) {
      this.offlineStore.set(entityId, new Map());
    }
    const offlineMap = this.offlineStore.get(entityId)!;
    if (!offlineMap.has(featureName)) {
      offlineMap.set(featureName, []);
    }
    const history = offlineMap.get(featureName)!;
    history.push({ timestamp, value });
    history.sort((a, b) => a.timestamp - b.timestamp);
  }

  public getOnlineFeatures(entityId: string, featureNames: string[]): Map<string, any> {
    const result = new Map<string, any>();
    const onlineMap = this.onlineStore.get(entityId);
    if (!onlineMap) return result;

    for (const name of featureNames) {
      const val = onlineMap.get(name);
      if (val !== undefined) {
        result.set(name, val.value);
      }
    }
    return result;
  }

  public getHistoricalFeatures(entityId: string, featureNames: string[], asOfTimestamp: number): Map<string, any> {
    const result = new Map<string, any>();
    const offlineMap = this.offlineStore.get(entityId);
    if (!offlineMap) return result;

    for (const name of featureNames) {
      const history = offlineMap.get(name);
      if (history && history.length > 0) {
        // Binary search for greatest timestamp <= asOfTimestamp
        let low = 0;
        let high = history.length - 1;
        let index = -1;

        while (low <= high) {
          const mid = (low + high) >> 1;
          if (history[mid].timestamp <= asOfTimestamp) {
            index = mid;
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        }

        if (index !== -1) {
          result.set(name, history[index].value);
        }
      }
    }
    return result;
  }
}

export function runDemo(): void {
  console.log("=== ML FEATURE STORE SIMULATION RUNNER (TS) ===");
  const store = new FeatureStoreService();

  store.registerFeature(new FeatureDefinition("session_count", "user", "Total sessions"));
  store.registerFeature(new FeatureDefinition("fraud_risk", "user", "Fraud probability"));

  console.log("Ingesting timeline updates...");
  store.ingestFeature("user_123", "session_count", 5, 1000);
  store.ingestFeature("user_123", "fraud_risk", 0.02, 1000);
  store.ingestFeature("user_123", "session_count", 6, 2000);
  store.ingestFeature("user_123", "fraud_risk", 0.15, 2000);
  store.ingestFeature("user_123", "session_count", 8, 3000);
  store.ingestFeature("user_123", "fraud_risk", 0.82, 3000);

  console.log("Ingestion finished.");

  // Serve online features
  const queryList = ["session_count", "fraud_risk"];
  const onlineFeatures = store.getOnlineFeatures("user_123", queryList);
  console.log("Online Features (latest):", Object.fromEntries(onlineFeatures));

  // AS-OF Joins
  console.log("Executing Point-in-Time joins at multiple ticks:");
  const asOfTimes = [500, 1000, 1500, 2000, 2500, 3500];
  asOfTimes.forEach(time => {
    const historicalFeatures = store.getHistoricalFeatures("user_123", queryList, time);
    console.log("AS-OF " + time + " ->", Object.fromEntries(historicalFeatures));
  });
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import bisect
from typing import Any, Dict, List, Optional

class FeatureDefinition:
    def __init__(self, name: str, entity_type: str, description: str):
        self.name = name
        self.entity_type = entity_type
        self.description = description

class FeatureValue:
    def __init__(self, value: Any, timestamp: int):
        self.value = value
        self.timestamp = timestamp

class FeatureStore:
    def __init__(self):
        self.registry: Dict[str, FeatureDefinition] = {}
        self.online_store: Dict[str, Dict[str, FeatureValue]] = {}
        self.offline_store: Dict[str, Dict[str, List[Dict[str, Any]]]] = {}

    def register_feature(self, definition: FeatureDefinition):
        self.registry[definition.name] = definition

    def ingest_feature(self, entity_id: str, feature_name: str, value: Any, timestamp: int):
        if feature_name not in self.registry:
            raise ValueError("Feature " + feature_name + " not registered.")

        # 1. Online Ingest (Preserve latest)
        if entity_id not in self.online_store:
            self.online_store[entity_id] = {}
        online_map = self.online_store[entity_id]
        if feature_name not in online_map or timestamp >= online_map[feature_name].timestamp:
            online_map[feature_name] = FeatureValue(value, timestamp)

        # 2. Offline Ingest
        if entity_id not in self.offline_store:
            self.offline_store[entity_id] = {}
        offline_map = self.offline_store[entity_id]
        if feature_name not in offline_map:
            offline_map[feature_name] = []
        
        history = offline_map[feature_name]
        history.append({"timestamp": timestamp, "value": value})
        history.sort(key=lambda x: x["timestamp"])

    def get_online_features(self, entity_id: str, feature_names: List[str]) -> Dict[str, Any]:
        result = {}
        entity_map = self.online_store.get(entity_id, {})
        for name in feature_names:
            if name in entity_map:
                result[name] = entity_map[name].value
        return result

    def get_historical_features(self, entity_id: str, feature_names: List[str], as_of_timestamp: int) -> Dict[str, Any]:
        result = {}
        entity_map = self.offline_store.get(entity_id, {})
        for name in feature_names:
            history = entity_map.get(name, [])
            if history:
                # Binary search for greatest timestamp <= as_of_timestamp
                timestamps = [item["timestamp"] for item in history]
                idx = bisect.bisect_right(timestamps, as_of_timestamp) - 1
                if idx >= 0:
                    result[name] = history[idx]["value"]
        return result

if __name__ == '__main__':
    print("=== ML FEATURE STORE SIMULATION RUNNER (PYTHON) ===")
    store = FeatureStore()
    
    store.register_feature(FeatureDefinition("session_count", "user", "Total sessions"))
    store.register_feature(FeatureDefinition("fraud_risk", "user", "Fraud probability"))
    
    print("Ingesting events...")
    store.ingest_feature("user_123", "session_count", 5, 1000)
    store.ingest_feature("user_123", "fraud_risk", 0.02, 1000)
    store.ingest_feature("user_123", "session_count", 6, 2000)
    store.ingest_feature("user_123", "fraud_risk", 0.15, 2000)
    store.ingest_feature("user_123", "session_count", 8, 3000)
    store.ingest_feature("user_123", "fraud_risk", 0.82, 3000)
    print("Ingestion completed.")
    
    query_feats = ["session_count", "fraud_risk"]
    online = store.get_online_features("user_123", query_feats)
    print("Online Features (latest):", online)
    
    print("Executing historical AS-OF joins at multiple timestamps:")
    for t in [500, 1000, 1500, 2000, 2500, 3500]:
        hist = store.get_historical_features("user_123", query_feats, t)
        print("AS-OF timestamp {}: {}".format(t, hist))
`;

export const content: ProblemContent = {
  slug: "99-feature-store",
  quickCard: {
    kind: "lld",
    entities: [
      "FeatureStore",
      "FeatureDefinition",
      "FeatureValue",
    ],
    patterns: [
      { pattern: "CQRS", where: "The online store is the low-latency read side and the offline timestamp-sorted history serves bulk training reads." },
      { pattern: "Point-in-time lookup", where: "`floorEntry(asOf)` returns the greatest timestamp at or before the cutoff, so a training join never sees a later value." },
    ],
    keyIdea: "One `ingestFeature()` call dual-writes. The online store keeps only the newest value per entity and feature for constant-time serving, while the offline store appends into a sorted `ConcurrentSkipListMap` so training can ask for the value as of any instant.",
    hazard: "Label leakage from future values. `getHistoricalFeatures()` uses `floorEntry(asOf)`, the greatest timestamp at or before the cutoff. The online write also skips any value older than the one stored.",
    extensions: [
      "Expire online entries with a TTL so stale features stop being served.",
      "Run the as-of join over many entity and label-time rows in one batch call.",
      "Add a version to `FeatureDefinition` so schema changes do not break existing training sets.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add a TTL so stale online features stop being served. Where does it go?",
        answer: "FeatureValue already carries a timestamp, so getOnlineFeatures can compare it with an injected clock and skip a value older than the feature's TTL. The TTL itself belongs on FeatureDefinition, which registry already holds per feature name. The offline history is untouched, so training joins stay complete. The cost is that expired entries stay in onlineStore until something removes them, so I would add a sweep that calls compute to drop them. A missing feature and an expired one then look the same to the caller, which should be a documented choice.",
        level: "senior",
      },
      {
        question: "Two ingests for one feature arrive out of order. How does the online store stay correct?",
        answer: "ingestFeature calls compute on the inner ConcurrentHashMap, and the remapping function keeps the existing FeatureValue unless timestamp is at least as new. The compare and replace is one atomic step per key, so the larger timestamp wins whatever the arrival order. The offline write is a separate put into the ConcurrentSkipListMap, which is also safe, but the two writes are not atomic together, so a reader between them sees a new online value that is not yet in the history. Replaying from a durable log repairs a crash in that gap.",
        level: "senior",
      },
      {
        question: "A late event arrives with a timestamp below a cutoff that training already used. What happens?",
        answer: "The history in offlineStore is keyed by event time only, so the late put changes what floorEntry returns for every as-of time at or above it. The same training query now gives a different answer, and the model cannot be reproduced. The blueprint has no ingestion time or watermark. I would store an ingestion time next to the event time, serve training reads only below a watermark, and snapshot each training set. The cost is a bigger entry than the bare value held in the skip list today.",
        level: "staff",
      },
      {
        question: "Training needs a batch join over millions of entity and label time rows. What changes?",
        answer: "getHistoricalFeatures takes one entity and one as-of time, so a naive loop pays a map lookup chain and a floorEntry per feature per row. I would add a batch method that takes rows sorted by entity and walks each skip list once, calling floorEntry in order. The inner ConcurrentSkipListMap already gives a logarithmic search. The cost is memory, because offlineStore keeps every version in the heap, so at that size the history moves to columnar files and the skip list becomes a recent tail cache.",
        level: "staff",
      },
      {
        question: "How do you test point in time correctness without leakage?",
        answer: "Ingest session_count at 1000, 2000 and 3000, then assert getHistoricalFeatures returns nothing at 500, the 1000 value at 1500, the 2000 value exactly at 2000, and the 3000 value at 3500. The timestamps are passed in by the caller, so no clock is needed. Add a case where the latest ingest is the oldest timestamp, and assert getOnlineFeatures still serves the newest one while the history stays sorted. A null value must throw before either store is touched.",
        level: "senior",
      },
      {
        question: "Two ingests carry the same timestamp but different values. What does each store do?",
        answer: "The online compute accepts a tie, so the later arrival wins there. The offline ConcurrentSkipListMap put overwrites the same key, so the later put wins there too. Under concurrency the two stores can pick different winners, because the online and offline writes of two threads can interleave in opposite orders. A retry with an equal timestamp is harmless only if the value is equal. I would add a sequence number to FeatureValue and use it as the tie break in both stores, so they always agree.",
        level: "staff",
      },
      {
        question: "getOnlineFeatures returns several features. Can the vector be inconsistent?",
        answer: "Yes. It loops over feature names and calls get on the inner map for each one, so a concurrent ingest can land between two reads and the result mixes an old session_count with a new fraud_risk. Each read is safe but the vector is not a snapshot. I would store the whole row for an entity as one immutable object and replace it atomically in onlineStore, or return a row version. The cost is copying the row on every single feature ingest, which is expensive for wide entities.",
        level: "senior",
      },
      {
        question: "Why dual write from ingestFeature and not store history only and derive the latest?",
        answer: "Deriving the latest would be one lastEntry call on the skip list, which is simple and keeps a single source of truth. The reason for onlineStore is serving cost and isolation. The online read is a hash lookup chain with no sorted structure, and a huge history for one hot entity cannot slow it down. The offline side can also be trimmed or moved without touching serving. The cost is the non atomic pair of writes, so at larger scale both stores should be fed from one ordered log.",
        level: "senior",
      },
    ],
  },
  title: "Feature Store (ML)",
  order: 99,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Low-Latency Online serving</strong>: Quick features query interface backed by in-memory stores with under 10ms serving limits.</li>
              <li><strong>Point-in-Time Correctness (AS-OF Joins)</strong>: Assemble historical training arrays matched exactly at specific timestamps. Eliminates data leakage traps.</li>
              <li><strong>Offline Ledger Storage</strong>: Maintain deep columnar logs tracking all feature adjustments sequentially.</li>
              <li><strong>Dynamic Pipeline Registration</strong>: Connect processing algorithms with schemas, intervals, and fresh SLA configurations.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Feature Store Schema Layout",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The store keeps a registry of feature definitions plus two serving paths: an online store holding only the latest value per entity for low-latency reads, and an offline store keeping a sorted time series per feature for point-in-time correct training joins. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Feature Store (ML)  ·  UML Class Diagram
========================================================================================================================

  ┌──────────────────────────────────────────────────────────────────────┐
  │                             FeatureStore                             │
  ├──────────────────────────────────────────────────────────────────────┤
  │ - registry: Map<String, FeatureDefinition>                           │
  │ - onlineStore: Map<String, Map<String, FeatureValue>>                │
  │ - offlineStore: Map<String, Map<String, NavigableMap<Long, Object>>> │
  ├──────────────────────────────────────────────────────────────────────┤
  │ + registerFeature(def)                                               │
  │ + ingestFeature(entityId, name, value, ts)  «AHA dual-write»         │
  │ + getOnlineFeatures(entityId, names)  «latest»                       │
  │ + getHistoricalFeatures(entityId, names, asOf)  «floor»              │
  └──────────────────────────────┬───────────────────────────────────────┘
                                 │
               ┌─────────────────┴─────────────────┐
               │ registers                         │ stores value+ts
               ▼                                   ▼
  ┌────────────────────────┐            ┌────────────────────┐
  │   FeatureDefinition    │            │    FeatureValue    │
  ├────────────────────────┤            ├────────────────────┤
  │ - name: String         │            │ - value: Object    │
  │ - entityType: String   │            │ - timestamp: long  │
  │ - description: String  │            └────────────────────┘
  └────────────────────────┘

  AHA: ONE ingest dual-writes - online keeps only the newest value (O(1) serving), offline appends into a sorted time series.
  Historical join uses floorEntry(asOf): greatest timestamp <= cutoff, so training NEVER sees a value recorded after the label time.
  Online = low-latency point lookups; Offline = bulk point-in-time correct training joins. Same feature, two read shapes.

  Legend:   ──▶ association    online = latest-only cache    offline = sorted-map history    floor = as-of lookup (no leakage)
`} />
          <ul>
            <li><strong>FeatureStore</strong>: Registers features and dual-writes each ingest to the online store (latest only) and the offline store (full history).</li>
            <li><strong>FeatureDefinition</strong>: Declares a feature's name, entity type, and description; ingestion is rejected for unregistered features.</li>
            <li><strong>FeatureValue</strong>: A value paired with its event timestamp, letting the online store keep only the freshest and the offline store order history.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Dual-Write Serving & Point-in-Time Correct Historical Joins",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A feature store exists to solve one subtle problem: training and serving must see the same features, and training must never peek into the future. Two mechanisms make that work.</p>
          <h3>Dual-Write Serving Paths</h3>
          <p>Every ingest writes to two stores with different shapes. The online store keeps a single value per entity and feature, overwriting only when the new timestamp is at least as recent, so a serving read is a constant-time lookup. The offline store appends the value into a timestamp-sorted map per feature, preserving the full history. The aha moment is that one write feeds two read patterns, low-latency point lookups and bulk historical scans, without either side compromising the other.</p>
          <h3>Point-in-Time Correct Historical Joins</h3>
          <p>When building a training set as of some label time, you must use the feature value that was known at that instant, not a later one. The offline store answers this with a floor lookup: the greatest timestamp less than or equal to the as-of time. Because the history is kept in a sorted structure, this is a logarithmic search rather than a scan, and it structurally blocks label leakage by refusing any value recorded after the cutoff.</p>
          <ol>
            <li>On ingest, reject unregistered features, then write to both stores.</li>
            <li>Online write keeps only the value with the newest timestamp.</li>
            <li>Offline write appends into a per-feature timestamp-sorted map.</li>
            <li>Historical reads use a floor lookup at the as-of time to avoid leakage.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Command Query Separation (CQRS)</strong>: Separates online read stores optimized for low-latency from offline histories optimized for bulk analytics.</li>
            <li><strong>Point-in-Time Lookup (As-Of Join)</strong>: Each entity and feature keeps a timestamp-sorted history, and <code>getHistoricalFeatures()</code> asks it for <code>floorEntry(asOf)</code>, the greatest timestamp at or before the cutoff. A batch or stream backfill is not a separate class in the blueprint, because every pipeline calls the same <code>ingestFeature()</code>.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Point-in-Time Correct historical retrieval</h3>
          <ol>
            <li><strong>Capture Query Parameters</strong>: Receive targeted entity identifiers, feature list arrays, and the as-of training timestamp.</li>
            <li><strong>Offline Query Scan</strong>: Query timeseries histories for target features.</li>
            <li><strong>As-Of floor filtering</strong>: Locate the nearest entry with a timestamp equal to or prior to the training timestamp.</li>
            <li><strong>Block Leakage</strong>: Safely discard feature records modified after the target timestamp. Prevents future data leaking into past ML models.</li>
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
            A feature store is written by several pipelines at once while model servers read from it. Every ingest touches two stores, so the questions are what happens when two ingests for the same entity and feature overlap, and what a read sees while a write is in flight.
          </p>
          <h3>Shared Mutable State</h3>
          <p>
            Three structures are shared. The <code>registry</code> is written by <code>registerFeature()</code> and read by every ingest. The <code>onlineStore</code> keeps one <code>FeatureValue</code> per entity and feature and is touched by <code>ingestFeature()</code> and <code>getOnlineFeatures()</code>. The <code>offlineStore</code> keeps one timestamp-ordered history per entity and feature and is touched by <code>ingestFeature()</code> and <code>getHistoricalFeatures()</code>. The stored values are never edited in place, because each ingest builds a fresh <code>FeatureValue</code> or history entry, so only the containers need protection.
          </p>
          <h3>The Races</h3>
          <p>
            The first race is an out-of-order online write. A streaming job delivers fraud_risk 0.82 at timestamp 3000 while a slow backfill delivers 0.02 at timestamp 1000 for the same user. If the backfill checks that its value is newer before the stream write lands and then stores after it, the online store serves the stale 0.02 even though 0.82 was already ingested. The second race is a lost or corrupted history entry. Two ingests for the same entity and feature insert into the same sorted history at the same time, and one entry disappears or the structure breaks, so a later as-of lookup returns the wrong value. The third race is a lost first write. Two ingests for a brand new entity both create its inner map, the second map replaces the first, and the first write is dropped.
          </p>
          <p>
            Label leakage is not a concurrency race here. It is prevented by the data, not by a lock, because <code>floorEntry(asOf)</code> ignores every timestamp above the cutoff. A write that lands during a training read with a later event time can never be returned for an earlier as-of time.
          </p>
          <h3>The Guard in Each Language</h3>
          <p>
            In Java the registry, the entity level and the feature level are all <code>ConcurrentHashMap</code> instances, so <code>computeIfAbsent()</code> creates each inner map exactly once. The online write goes through <code>compute(featureName, ...)</code>, and the remapping function runs atomically for that key. Comparing the timestamp and replacing the value is therefore one step, so the larger timestamp wins whatever the arrival order, and a tie goes to the later arrival because the check is at-least-as-new. That closes the out-of-order race on the online path.
          </p>
          <p>
            The Java offline path is also safe. Each history is a <code>ConcurrentSkipListMap&lt;Long, Object&gt;</code>, which stays sorted and supports <code>floorEntry()</code> while allowing <code>put()</code> and lookups from many threads at once. <code>computeIfAbsent()</code> protects the creation of the map and the skip list protects what happens to it afterwards, so concurrent ingests for one entity and feature cannot lose an entry or corrupt the structure, and a lookup sees a valid map from before or after any overlapping write. A plain <code>TreeMap</code> would not be safe here, and would need a lock such as a <code>ReentrantReadWriteLock</code> around each history. The skip list cannot hold a null value, so <code>ingestFeature()</code> rejects one before it touches either store. Each history operation is atomic on its own, but the online write and the offline write are still two separate steps, as described next.
          </p>
          <p>
            The TypeScript blueprint relies on the single-threaded event loop. <code>ingestFeature()</code> contains no <code>await</code>, so the online check and write, the map creation, and the append plus sort all finish before any other call starts, and a reader never sees a half-sorted array. That guarantee lasts only while those methods stay synchronous. Adding an <code>await</code> inside, for example to call a remote store between the two writes, would let other calls interleave at that point, and worker threads would each get their own copy of the store rather than sharing one.
          </p>
          <p>
            The Python blueprint has no lock. The GIL makes a single dict or list operation atomic, but <code>ingest_feature()</code> is a sequence of them. A thread can pass the newer-than check, lose the CPU to a thread storing a later timestamp, and then overwrite it with the older value. Two threads can both see a missing entity and each install a fresh dict, losing one write. The <code>append()</code> followed by <code>sort()</code> is also unsafe, because CPython makes a list appear empty while it is being sorted, so a concurrent lookup that tests <code>if history:</code> can skip a feature that exists. One <code>threading.Lock</code> held for the whole of <code>ingest_feature()</code> and the two read methods fixes all three, and a lock per entity reduces contention.
          </p>
          <h3>What the Blueprint Does Not Guard</h3>
          <p>
            The two writes of one ingest are not atomic together. The online write finishes before the offline write starts, so a reader in between sees a new online value that is not yet in the history, and a crash in between leaves serving ahead of training data. Production systems append every event to a durable log first and let one consumer per store apply it, so both stores are derived from the same ordered record and a replay repairs any gap.
          </p>
          <p>
            A multi-feature online read is not a snapshot. <code>getOnlineFeatures()</code> reads each feature name separately, so under concurrent ingests in Java or Python the returned vector can mix an old <code>session_count</code> with a new <code>fraud_risk</code>. Production stores keep the whole feature row for an entity as one immutable object and replace it atomically, or attach a row version to the read.
          </p>
          <p>
            Two different values with the same timestamp are also unresolved. A retried ingest with an equal timestamp replaces the entry in the Java history and appends a duplicate entry in the TypeScript and Python histories, and in every language the lookup still returns the last one written. Under concurrency, though, the online and offline orders can differ, so the two stores can disagree on which same-timestamp value is the latest. A sequence number or a source priority used as a tiebreaker removes the ambiguity.
          </p>
          <p>
            The as-of join is only repeatable once every event up to the cutoff has arrived. History is keyed by event time alone, so a late event with a timestamp at or below an earlier cutoff changes what the same query returns the next time it runs. Production systems record an ingestion time next to the event time, serve as-of reads only below a watermark, and snapshot each training set so it can be reproduced. Finally, all of this holds for one process. Several service instances would each hold their own maps, so the online store becomes a shared system such as Redis, and the keep-the-newer-timestamp check moves into a server-side script or conditional write.
          </p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>
            Start two threads from a barrier, one ingesting timestamp 2 and one ingesting timestamp 1 for the same entity and feature, and repeat thousands of times in random order. Every round must end with timestamp 2 online and with as-of lookups at 1 and 2 returning their own values. Then run eight threads that each ingest ten thousand distinct timestamps for one entity and feature, and assert that every timestamp is retrievable. The Java skip list should pass both tests, while swapping it back to a plain <code>TreeMap</code> can fail the second test by losing entries or throwing, which shows the guard is doing the work. The Python blueprint can fail both tests, especially once the thread switch interval is lowered with <code>sys.setswitchinterval()</code>.
          </p>

        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating online caches, offline time-series records, binary floor searches, and training join checks in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A feature store is a versioned, time-indexed read store split into hot and cold paths, so it connects to time-series retrieval, caching, and search ranking.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/98-backup-manager" className="content-internal-link">Backup Manager</Link> shares point-in-time versioned state resolution.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares timestamp-ordered series storage and queries.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/100-search-ranking" className="content-internal-link">Search Ranking</Link> shares feature-driven scoring for ML models.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the natural extension if batch and stream backfills ever need different ingestion rules, since the blueprint has one ingest path.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing &amp; Query Optimization</Link> explains the sorted-structure floor lookup behind point-in-time joins.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator Types
interface SimFeatureRow {
  entityId: string;
  name: string;
  value: number;
  timestampUtc: string; // ISO string
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  const [offlineLedger, setOfflineLedger] = useState<SimFeatureRow[]>([
    { entityId: "User_9021", name: "fraud_score", value: 0.12, timestampUtc: "2026-05-20T10:00:00.000Z" },
    { entityId: "User_9021", name: "fraud_score", value: 0.45, timestampUtc: "2026-05-20T12:00:00.000Z" },
    { entityId: "User_9021", name: "fraud_score", value: 0.89, timestampUtc: "2026-05-20T14:00:00.000Z" },
    { entityId: "User_9021", name: "avg_transaction_val", value: 45.50, timestampUtc: "2026-05-20T09:00:00.000Z" },
    { entityId: "User_9021", name: "avg_transaction_val", value: 120.00, timestampUtc: "2026-05-20T11:00:00.000Z" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "CQRS ML Feature Store registry initialized.", type: "info" },
    { time: "13:50:02", message: "Point-in-time Joiner daemon running.", type: "info" }
  ]);

  // Online Store calculated from offline ledger (keeps newest timestamp)
  const onlineStore = useMemo(() => {
    const store: Record<string, Record<string, { value: number; timestamp: string }>> = {};
    offlineLedger.forEach(row => {
      if (!store[row.entityId]) {
        store[row.entityId] = {};
      }
      const existing = store[row.entityId][row.name];
      if (!existing || new Date(row.timestampUtc) >= new Date(existing.timestamp)) {
        store[row.entityId][row.name] = { value: row.value, timestamp: row.timestampUtc };
      }
    });
    return store;
  }, [offlineLedger]);

  // Form states
  const [inputEntity, setInputEntity] = useState("User_9021");
  const [inputName, setInputName] = useState("fraud_score");
  const [inputValue, setInputValue] = useState<number>(0.99);
  const [inputTimeStr, setInputTimeStr] = useState("13:00"); // HH:MM on 2026-05-20

  // Point-in-time Query parameters
  const [asOfTimeStr, setAsOfTimeStr] = useState("13:30"); // HH:MM on 2026-05-20
  const [searchedEntityId, setSearchedEntityId] = useState("User_9021");
  const [searchedAsOfResult, setSearchedAsOfResult] = useState<Record<string, { val: number; leaked: boolean; matchedTime: string } | null> | null>(null);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const handleIngest = () => {
    const isoStr = `2026-05-20T${inputTimeStr}:00.000Z`;
    const newRow: SimFeatureRow = {
      entityId: inputEntity.trim(),
      name: inputName,
      value: inputValue,
      timestampUtc: isoStr
    };

    setOfflineLedger(prev => [...prev, newRow]);
    addLog(`Ingested feature: ${inputName}=${inputValue} for ${inputEntity} at ${inputTimeStr} UTC.`, "success");
  };

  const handleBackfill = () => {
    const batch: SimFeatureRow[] = [
      { entityId: "User_9021", name: "active_logins", value: 1, timestampUtc: "2026-05-20T08:00:00.000Z" },
      { entityId: "User_9021", name: "active_logins", value: 3, timestampUtc: "2026-05-20T10:30:00.000Z" },
      { entityId: "User_9021", name: "active_logins", value: 2, timestampUtc: "2026-05-20T13:15:00.000Z" }
    ];
    setOfflineLedger(prev => [...prev, ...batch]);
    addLog("✓ Historical Backfill Pipeline executed: populated 3 backfill records.", "success");
  };

  const handlePointInTimeJoin = () => {
    const asOfIsoStr = `2026-05-20T${asOfTimeStr}:00.000Z`;
    const asOfTime = new Date(asOfIsoStr).getTime();

    addLog(`Initiating Point-in-Time Join. Target: ${searchedEntityId} AS-OF ${asOfTimeStr} UTC.`, "info");

    const result: Record<string, { val: number; leaked: boolean; matchedTime: string } | null> = {};
    const features = ["fraud_score", "avg_transaction_val", "active_logins"];

    features.forEach(featName => {
      // Find history for this feature & entity
      const history = offlineLedger
        .filter(r => r.entityId === searchedEntityId && r.name === featName)
        .sort((a, b) => new Date(a.timestampUtc).getTime() - new Date(b.timestampUtc).getTime());

      // floor value check
      let matchedRow: SimFeatureRow | null = null;
      for (let i = history.length - 1; i >= 0; i--) {
        if (new Date(history[i].timestampUtc).getTime() <= asOfTime) {
          matchedRow = history[i];
          break;
        }
      }

      if (matchedRow) {
        // Also check if latest offline value is after this asOfTime (indicates potential leakage avoided)
        const latestRow = history[history.length - 1];
        const isLeakedPrevented = new Date(latestRow.timestampUtc).getTime() > asOfTime;

        result[featName] = {
          val: matchedRow.value,
          leaked: isLeakedPrevented,
          matchedTime: matchedRow.timestampUtc.substring(11, 16)
        };
      } else {
        result[featName] = null;
      }
    });

    setSearchedAsOfResult(result);
    addLog(`✓ Historical AS-OF Join completed. Anti-leakage checks executed successfully.`, "success");
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Top Banner Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>❖</span> Point-in-Time Correct ML Feature Store
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            CQRS store splitting: ultra low-latency online servings &amp; point-in-time training feature joins.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleBackfill} style={{
            background: "linear-gradient(135deg, #6366f1, #4f46e5)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>⚙️ Run Pipeline Backfill</button>
        </div>
      </div>

      {/* Online low-latency serving cache grid */}
      <div style={{
        background: "rgba(16, 185, 129, 0.02)",
        border: "1px solid rgba(16, 185, 129, 0.15)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ fontSize: "0.95rem", color: "#34d399", margin: 0, fontWeight: 650 }}>⚡ Online serving Store Cache (Redis serving: &lt;3ms latency)</h3>
          <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Target Entity: User_9021</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
          {["fraud_score", "avg_transaction_val", "active_logins"].map(feat => {
            const cached = onlineStore["User_9021"]?.[feat];
            return (
              <div key={feat} style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.04)", borderRadius: "8px", padding: "10px" }}>
                <div style={{ fontSize: "0.7rem", color: "#64748b", textTransform: "uppercase" }}>{feat}</div>
                <div style={{ fontSize: "1.2rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>
                  {cached ? cached.value : "N/A"}
                </div>
                <div style={{ fontSize: "0.65rem", color: "#64748b", marginTop: "2px" }}>
                  Last updated: {cached ? cached.timestamp.substring(11, 16) : "Never"} UTC
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main interaction grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Offline Ledger Timeline & Ingestion */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Feature event ingestion */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>📥 Ingest Dynamic Feature Update</h3>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "100px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Entity:</span>
                <input type="text" value={inputEntity} onChange={(e) => setInputEntity(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ flex: 1.2, display: "flex", flexDirection: "column", gap: "4px", minWidth: "120px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Feature:</span>
                <select value={inputName} onChange={(e) => setInputName(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }}>
                  <option value="fraud_score">fraud_score</option>
                  <option value="avg_transaction_val">avg_transaction_val</option>
                  <option value="active_logins">active_logins</option>
                </select>
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "80px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Value:</span>
                <input type="number" step="0.01" value={inputValue} onChange={(e) => setInputValue(parseFloat(e.target.value) || 0)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "80px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Time (HH:MM):</span>
                <input type="text" value={inputTimeStr} onChange={(e) => setInputTimeStr(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button onClick={handleIngest} style={{
                  background: "#10b981", border: "none", color: "#000", padding: "7px 14px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
                }}>Commit Update</button>
              </div>
            </div>
          </div>

          {/* Offline columnar timeline */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📋 Offline Storage Ledger (Historical time-series Parquet registry)</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "250px", overflowY: "auto" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.5fr 1fr 1fr", paddingBottom: "4px", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "0.7rem", color: "#64748b" }}>
                <span>Entity ID</span>
                <span>Feature Key</span>
                <span>Value</span>
                <span>Timestamp</span>
              </div>
              {offlineLedger.sort((a, b) => a.timestampUtc.localeCompare(b.timestampUtc)).map((row, idx) => (
                <div key={idx} style={{
                  display: "grid",
                  gridTemplateColumns: "1.2fr 1.5fr 1fr 1fr",
                  background: "rgba(0,0,0,0.15)",
                  border: "1px solid rgba(255,255,255,0.02)",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  fontSize: "0.75rem",
                  alignItems: "center"
                }}>
                  <span>{row.entityId}</span>
                  <span style={{ fontWeight: 600, color: "#a5b4fc" }}>{row.name}</span>
                  <span style={{ fontWeight: "bold" }}>{row.value}</span>
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>{row.timestampUtc.substring(11, 16)} UTC</span>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Side: Point-in-Time Joiner & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Historical Join tool */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 12px 0", fontWeight: 650 }}>🎯 Point-in-Time Historical Joiner</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px" }}>
                <div style={{ flex: 1.2, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Target Entity:</span>
                  <input type="text" value={searchedEntityId} onChange={(e) => setSearchedEntityId(e.target.value)} style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }} />
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>AS-OF Time (HH:MM):</span>
                  <input type="text" value={asOfTimeStr} onChange={(e) => setAsOfTimeStr(e.target.value)} style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }} />
                </div>
              </div>

              <button onClick={handlePointInTimeJoin} style={{
                background: "#6366f1", border: "none", color: "#fff", padding: "8px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
              }}>Execute Point-in-Time Join</button>

              {/* Resolved Join Array Output */}
              {searchedAsOfResult && (
                <div style={{
                  background: "rgba(99,102,241,0.04)",
                  border: "1px solid rgba(99,102,241,0.2)",
                  borderRadius: "8px",
                  padding: "10px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
                }}>
                  <div style={{ fontSize: "0.7rem", color: "#a5b4fc", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
                    Joined Training Features Array (As Of {asOfTimeStr} UTC):
                  </div>
                  {Object.entries(searchedAsOfResult).map(([featName, data]) => (
                    <div key={featName} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
                      <span style={{ fontWeight: 600 }}>{featName}</span>
                      {data ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontWeight: "bold", color: "#fff" }}>{data.val}</span>
                          <span style={{ fontSize: "0.65rem", color: "#64748b" }}>({data.matchedTime} UTC)</span>
                          {data.leaked && (
                            <span style={{
                              background: "rgba(16, 185, 129, 0.15)", color: "#34d399", fontSize: "0.6rem", padding: "1px 4px", borderRadius: "3px"
                            }}>
                              Anti-Leakage Checked
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "#64748b" }}>Null</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "140px",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Feature Store Join Audits</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#6366f1" }}></span>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              fontFamily: "monospace",
              fontSize: "0.7rem"
            }}>
              {logs.map((log, i) => (
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
