import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "A/B Testing Library";
export const summary = "Design an A/B testing library supporting experiment creation with multiple variants, deterministic user bucketing, traffic allocation, feature flag integration, and experiment result tracking.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Hashing, User Bucketing";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.concurrent.*;

enum ExperimentStatus { DRAFT, RUNNING, STOPPED }

// Represents an experimental variant configuration
class Variant {
    private final String name;
    private final int weight; // Weight out of 100
    private final Map<String, Object> variables;

    public Variant(String name, int weight, Map<String, Object> variables) {
        this.name = name;
        this.weight = weight;
        this.variables = Collections.unmodifiableMap(variables);
    }

    public String getName() { return name; }
    public int getWeight() { return weight; }
    public Map<String, Object> getVariables() { return variables; }

    @Override
    public String toString() { return name + "(" + weight + "%)"; }
}

// Pluggable Hashing Strategy (Open-Closed Principle)
interface HashStrategy {
    int getHashValue(String key);
}

class MD5HashStrategy implements HashStrategy {
    @Override
    public int getHashValue(String key) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] bytes = md.digest(key.getBytes(StandardCharsets.UTF_8));
            // Read last 4 bytes as integer
            int val = ((bytes[12] & 0xFF) << 24) |
                      ((bytes[13] & 0xFF) << 16) |
                      ((bytes[14] & 0xFF) << 8)  |
                      (bytes[15] & 0xFF);
            return Math.abs(val);
        } catch (NoSuchAlgorithmException e) {
            return Math.abs(key.hashCode());
        }
    }
}

// Experiment definition holding metadata and configs
class Experiment {
    private final String id;
    private final String name;
    private final List<Variant> variants = new CopyOnWriteArrayList<>();
    private final Map<String, String> overrides = new ConcurrentHashMap<>();
    private ExperimentStatus status = ExperimentStatus.DRAFT;

    public Experiment(String id, String name) {
        this.id = id;
        this.name = name;
    }

    public void addVariant(Variant v) {
        variants.add(v);
    }

    public void start() {
        int totalWeight = variants.stream().mapToInt(Variant::getWeight).sum();
        if (totalWeight != 100) {
            throw new IllegalStateException("Experiment variant weights must sum to exactly 100%. Current sum: " + totalWeight);
        }
        this.status = ExperimentStatus.RUNNING;
    }

    public void stop() {
        this.status = ExperimentStatus.STOPPED;
    }

    public void addOverride(String userId, String variantName) {
        overrides.put(userId, variantName);
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public List<Variant> getVariants() { return variants; }
    public Map<String, String> getOverrides() { return overrides; }
    public ExperimentStatus getStatus() { return status; }
}

// Exposure logging to track metrics with in-memory deduplication
class ExposureLogger {
    private final Set<String> exposureLogs = ConcurrentHashMap.newKeySet();

    public void logExposure(String userId, String experimentId, String variantName) {
        String logKey = userId + ":" + experimentId;
        if (exposureLogs.add(logKey)) {
            // First time exposure
            System.out.println("[EXPOSURE LOG] User: " + userId + " -> Experiment: " + 
                experimentId + " -> Variant: " + variantName);
        }
    }
}

// High performance bucketing routing engine
class ABTestingEngine {
    private final HashStrategy hashStrategy;
    private final ExposureLogger logger;
    private final Map<String, Experiment> experiments = new ConcurrentHashMap<>();

    public ABTestingEngine(HashStrategy hashStrategy, ExposureLogger logger) {
        this.hashStrategy = hashStrategy;
        this.logger = logger;
    }

    public void registerExperiment(Experiment exp) {
        experiments.put(exp.getId(), exp);
    }

    public Variant evaluate(String userId, String experimentId) {
        Experiment exp = experiments.get(experimentId);
        if (exp == null || exp.getStatus() != ExperimentStatus.RUNNING) {
            return null; // No active experiment
        }

        // 1. Force override (QA bypass)
        String overrideVariantName = exp.getOverrides().get(userId);
        if (overrideVariantName != null) {
            for (Variant v : exp.getVariants()) {
                if (v.getName().equals(overrideVariantName)) {
                    logger.logExposure(userId, experimentId, v.getName());
                    return v;
                }
            }
        }

        // 2. Hash-based bucketing
        String key = userId + ":" + experimentId;
        int bucket = hashStrategy.getHashValue(key) % 100;

        int cumulative = 0;
        for (Variant variant : exp.getVariants()) {
            cumulative += variant.getWeight();
            if (bucket < cumulative) {
                logger.logExposure(userId, experimentId, variant.getName());
                return variant;
            }
        }
        return null;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING A/B TESTING ENGINE ===");
        ExposureLogger logger = new ExposureLogger();
        ABTestingEngine engine = new ABTestingEngine(new MD5HashStrategy(), logger);

        // 1. Set up an experiment
        Experiment checkoutExp = new Experiment("exp_checkout_button", "New Checkout Button Colors");
        Map<String, Object> controlVars = new HashMap<>(); controlVars.put("color", "#CCCCCC");
        Map<String, Object> redVars = new HashMap<>(); redVars.put("color", "#FF0000");
        Map<String, Object> blueVars = new HashMap<>(); blueVars.put("color", "#0000FF");

        checkoutExp.addVariant(new Variant("Control", 50, controlVars));
        checkoutExp.addVariant(new Variant("Treatment_Red", 25, redVars));
        checkoutExp.addVariant(new Variant("Treatment_Blue", 25, blueVars));

        // Set QA forced overrides
        checkoutExp.addOverride("qa_user_1", "Treatment_Blue");
        checkoutExp.addOverride("qa_user_2", "Treatment_Red");

        engine.registerExperiment(checkoutExp);
        checkoutExp.start();

        System.out.println("\\n=== 2. QA OVERRIDE TESTS ===");
        Variant qa1 = engine.evaluate("qa_user_1", "exp_checkout_button");
        System.out.println("QA User 1 Variant: " + qa1.getName());

        System.out.println("\\n=== 3. DEDUPLICATION PROOF (Lookup again) ===");
        // The second lookup must NOT print [EXPOSURE LOG]
        Variant qa1SecondTime = engine.evaluate("qa_user_1", "exp_checkout_button");
        System.out.println("QA User 1 Second Lookup: " + qa1SecondTime.getName());

        System.out.println("\\n=== 4. MASS POPULATION WEIGHT BALANCING SIMULATION ===");
        Map<String, Integer> variantDistribution = new ConcurrentHashMap<>();
        int simulationCount = 10000;

        for (int i = 0; i < simulationCount; i++) {
            String userId = "user_" + i;
            Variant assigned = engine.evaluate(userId, "exp_checkout_button");
            if (assigned != null) {
                variantDistribution.merge(assigned.getName(), 1, Integer::sum);
            }
        }

        System.out.println("\\nSimulation completed for " + simulationCount + " users.");
        for (Map.Entry<String, Integer> entry : variantDistribution.entrySet()) {
            double percent = ((double) entry.getValue() / simulationCount) * 100;
            System.out.printf("  - Variant: %-15s | Assigned: %-4d | Ratio: %.2f%%\\n", 
                entry.getKey(), entry.getValue(), percent);
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
import * as crypto from "crypto";

export enum ExperimentStatus { DRAFT = "DRAFT", RUNNING = "RUNNING", STOPPED = "STOPPED" }

export class Variant {
  constructor(
    public readonly name: string,
    public readonly weight: number, // out of 100
    public readonly variables: Record<string, any>
  ) {}
}

export interface HashStrategy {
  getHashValue(key: string): number;
}

export class MD5HashStrategy implements HashStrategy {
  getHashValue(key: string): number {
    const hash = crypto.createHash("md5").update(key).digest("hex");
    return parseInt(hash.substring(hash.length - 8), 16);
  }
}

export class Experiment {
  public readonly variants: Variant[] = [];
  public readonly overrides = new Map<string, string>();
  public status = ExperimentStatus.DRAFT;

  constructor(
    public readonly id: string,
    public readonly name: string
  ) {}

  public addVariant(v: Variant): void {
    this.variants.push(v);
  }

  public start(): void {
    const totalWeight = this.variants.reduce((sum, v) => sum + v.weight, 0);
    if (totalWeight !== 100) {
      throw new Error(\`Weights must sum to 100%. Current sum: \${totalWeight}\`);
    }
    this.status = ExperimentStatus.RUNNING;
  }

  public stop(): void {
    this.status = ExperimentStatus.STOPPED;
  }

  public addOverride(userId: string, variantName: string): void {
    this.overrides.set(userId, variantName);
  }
}

export class ExposureLogger {
  private readonly exposureLogs = new Set<string>();

  public logExposure(userId: string, experimentId: string, variantName: string): void {
    const logKey = \`\${userId}:\${experimentId}\`;
    if (!this.exposureLogs.has(logKey)) {
      this.exposureLogs.add(logKey);
      console.log(\`[EXPOSURE LOG] User: \${userId} -> Experiment: \${experimentId} -> Variant: \${variantName}\`);
    }
  }
}

export class ABTestingEngine {
  private readonly experiments = new Map<string, Experiment>();

  constructor(
    private readonly hashStrategy: HashStrategy,
    private readonly logger: ExposureLogger
  ) {}

  public registerExperiment(exp: Experiment): void {
    this.experiments.set(exp.id, exp);
  }

  public evaluate(userId: string, experimentId: string): Variant | null {
    const exp = this.experiments.get(experimentId);
    if (!exp || exp.status !== ExperimentStatus.RUNNING) {
      return null;
    }

    // 1. Force Override Check
    const override = exp.overrides.get(userId);
    if (override) {
      const match = exp.variants.find(v => v.name === override);
      if (match) {
        this.logger.logExposure(userId, experimentId, match.name);
        return match;
      }
    }

    // 2. Hash assignment
    const key = \`\${userId}:\${experimentId}\`;
    const bucket = this.hashStrategy.getHashValue(key) % 100;

    let cumulative = 0;
    for (const variant of exp.variants) {
      cumulative += variant.weight;
      if (bucket < cumulative) {
        this.logger.logExposure(userId, experimentId, variant.name);
        return variant;
      }
    }

    return null;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== INITIALIZING A/B TESTING ENGINE ===");
  const logger = new ExposureLogger();
  const engine = new ABTestingEngine(new MD5HashStrategy(), logger);

  const checkoutExp = new Experiment("exp_checkout_button", "New Checkout Button Colors");
  checkoutExp.addVariant(new Variant("Control", 50, { color: "#CCCCCC" }));
  checkoutExp.addVariant(new Variant("Treatment_Red", 25, { color: "#FF0000" }));
  checkoutExp.addVariant(new Variant("Treatment_Blue", 25, { color: "#0000FF" }));

  checkoutExp.addOverride("qa_user_1", "Treatment_Blue");
  checkoutExp.addOverride("qa_user_2", "Treatment_Red");

  engine.registerExperiment(checkoutExp);
  checkoutExp.start();

  console.log("\\n=== 2. QA OVERRIDE TESTS ===");
  const qa1 = engine.evaluate("qa_user_1", "exp_checkout_button");
  console.log("QA User 1 Variant: " + (qa1 ? qa1.name : "none"));

  console.log("\\n=== 3. DEDUPLICATION PROOF (Lookup again) ===");
  const qa1Again = engine.evaluate("qa_user_1", "exp_checkout_button");
  console.log("QA User 1 Second Lookup: " + (qa1Again ? qa1Again.name : "none"));

  console.log("\\n=== 4. MASS POPULATION WEIGHT BALANCING SIMULATION ===");
  const distribution = new Map<string, number>();
  const simulationCount = 10000;
  for (let i = 0; i < simulationCount; i++) {
    const assigned = engine.evaluate("user_" + i, "exp_checkout_button");
    if (assigned) {
      distribution.set(assigned.name, (distribution.get(assigned.name) || 0) + 1);
    }
  }

  console.log("\\nSimulation completed for " + simulationCount + " users.");
  distribution.forEach((count, name) => {
    const percent = (count / simulationCount) * 100;
    console.log("  - Variant: " + name + " | Assigned: " + count + " | Ratio: " + percent.toFixed(2) + "%");
  });
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import hashlib
from typing import Dict, List, Set, Any
from threading import RLock

class ExperimentStatus:
    DRAFT = "DRAFT"
    RUNNING = "RUNNING"
    STOPPED = "STOPPED"

class Variant:
    def __init__(self, name: str, weight: int, variables: Dict[str, Any]):
        self.name = name
        self.weight = weight
        self.variables = variables

class HashStrategy:
    def get_hash_value(self, key: str) -> int:
        pass

class MD5HashStrategy(HashStrategy):
    def get_hash_value(self, key: str) -> int:
        hash_val = hashlib.md5(key.encode()).hexdigest()
        return int(hash_val[-8:], 16)

class Experiment:
    def __init__(self, exp_id: str, name: str):
        self.id = exp_id
        self.name = name
        self.variants: List[Variant] = []
        self.overrides: Dict[str, str] = {}
        self.status = ExperimentStatus.DRAFT

    def add_variant(self, v: Variant):
        self.variants.append(v)

    def start(self):
        total_weight = sum(v.weight for v in self.variants)
        if total_weight != 100:
            raise ValueError(f"Weights must sum to 100%, current total: {total_weight}")
        self.status = ExperimentStatus.RUNNING

    def stop(self):
        self.status = ExperimentStatus.STOPPED

    def add_override(self, user_id: str, variant_name: str):
        self.overrides[user_id] = variant_name

class ExposureLogger:
    def __init__(self):
        self.exposure_logs: Set[str] = set()
        self.lock = RLock()

    def log_exposure(self, user_id: str, experiment_id: str, variant_name: str):
        log_key = f"{user_id}:{experiment_id}"
        with self.lock:
            if log_key not in self.exposure_logs:
                self.exposure_logs.add(log_key)
                print(f"[EXPOSURE LOG] User: {user_id} -> Experiment: {experiment_id} -> Variant: {variant_name}")

class ABTestingEngine:
    def __init__(self, hash_strategy: HashStrategy, logger: ExposureLogger):
        self.hash_strategy = hash_strategy
        self.logger = logger
        self.experiments: Dict[str, Experiment] = {}
        self.lock = RLock()

    def register_experiment(self, exp: Experiment):
        with self.lock:
            self.experiments[exp.id] = exp

    def evaluate(self, user_id: str, experiment_id: str) -> Variant:
        with self.lock:
            exp = self.experiments.get(experiment_id)
            if not exp or exp.status != ExperimentStatus.RUNNING:
                return None

            # 1. QA Force Override check
            override_name = exp.overrides.get(user_id)
            if override_name:
                for v in exp.variants:
                    if v.name == override_name:
                        self.logger.log_exposure(user_id, experiment_id, v.name)
                        return v

            # 2. Hash allocation
            key = f"{user_id}:{experiment_id}"
            bucket = self.hash_strategy.get_hash_value(key) % 100

            cumulative = 0
            for variant in exp.variants:
                cumulative += variant.weight
                if bucket < cumulative:
                    self.logger.log_exposure(user_id, experiment_id, variant.name)
                    return variant
            return None
if __name__ == "__main__":
    print("=== INITIALIZING A/B TESTING ENGINE ===")
    logger = ExposureLogger()
    engine = ABTestingEngine(MD5HashStrategy(), logger)

    # 1. Set up an experiment
    checkout_exp = Experiment("exp_checkout_button", "New Checkout Button Colors")
    checkout_exp.add_variant(Variant("Control", 50, {"color": "#CCCCCC"}))
    checkout_exp.add_variant(Variant("Treatment_Red", 25, {"color": "#FF0000"}))
    checkout_exp.add_variant(Variant("Treatment_Blue", 25, {"color": "#0000FF"}))

    # Set QA forced overrides
    checkout_exp.add_override("qa_user_1", "Treatment_Blue")
    checkout_exp.add_override("qa_user_2", "Treatment_Red")

    engine.register_experiment(checkout_exp)
    checkout_exp.start()

    print("\\n=== 2. QA OVERRIDE TESTS ===")
    qa1 = engine.evaluate("qa_user_1", "exp_checkout_button")
    print(f"QA User 1 Variant: {qa1.name}")

    print("\\n=== 3. DEDUPLICATION PROOF (Lookup again) ===")
    qa1_second_time = engine.evaluate("qa_user_1", "exp_checkout_button")
    print(f"QA User 1 Second Lookup: {qa1_second_time.name}")

    print("\\n=== 4. MASS POPULATION WEIGHT BALANCING SIMULATION ===")
    variant_distribution = {}
    simulation_count = 10000

    for i in range(simulation_count):
        user_id = f"user_{i}"
        assigned = engine.evaluate(user_id, "exp_checkout_button")
        if assigned:
            variant_distribution[assigned.name] = variant_distribution.get(assigned.name, 0) + 1

    print(f"\\nSimulation completed for {simulation_count} users.")
    for name, count in variant_distribution.items():
        percent = (count / simulation_count) * 100
        print(f"  - Variant: {name:<15} | Assigned: {count:<4} | Ratio: {percent:.2f}%")
`;

export const content: ProblemContent = {
  slug: "48-ab-testing-library",
  quickCard: {
    kind: "lld",
    entities: [
      "ABTestingEngine",
      "Experiment",
      "Variant",
      "HashStrategy",
      "MD5HashStrategy",
      "ExposureLogger",
      "ExperimentStatus",
    ],
    patterns: [
      { pattern: "Strategy", where: "`HashStrategy` hides the hash function, so `MD5HashStrategy` can give way to SHA-256 without touching allocation logic." },
      { pattern: "Single Responsibility", where: "`Experiment` stores config, `ExposureLogger` drops duplicate hits and `ABTestingEngine` does the matching." },
    ],
    keyIdea: "Store nothing per user. Hash `userId:experimentId` modulo 100 for a bucket, then walk variant weights (which sum to 100) and take the first whose cumulative weight exceeds it. Same user, same variant, on any server.",
    hazard: "Repeat or racing evaluations inflate exposure counts. `ExposureLogger` logs only when `add()` on a `ConcurrentHashMap.newKeySet()` returns true. `Experiment.start()` rejects weights that do not total 100.",
    extensions: [
      "Mutually exclusive experiments: add a layer id to the hash key so each layer carves its own bucket ranges.",
      "Gradual rollout: only buckets below a configurable percentage enter the experiment, widened over time.",
      "Attribute targeting such as country or plan, checked before hashing so only eligible users get bucketed.",
    ],
  },
  title: "A/B Testing Library",
  order: 48,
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
              <li><strong>Deterministic User Bucketing</strong>: Map a <code>userId</code> to a consistent bucket (0–99) using cryptographic hashing.</li>
              <li><strong>Weight-Based Variant Allocation</strong>: Route buckets to experimental variants (e.g., A/B/C) based on defined traffic weights.</li>
              <li><strong>Forced User Overrides</strong>: Allow force-assigning specific test accounts to specific variants for internal QA.</li>
              <li><strong>Deduplicated Exposure Logging</strong>: Record when a user is exposed to a variant, ensuring each exposure is logged only once per user.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-time Database Persistence Sync</strong>: Bypasses live, low-latency database sync protocols for tracking.</li>
              <li><strong>No Statistical Significance Testing</strong>: Excludes running offline t-tests or p-value statistical pipelines in real time.</li>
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
          <p>The engine resolves assignments using a pluggable hash strategy, a registry of experiments, and a deduplicating exposure logger. Each experiment holds weighted variants, QA overrides, and a status. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
A/B Testing Library  ·  UML Class Diagram
================================================================================================================

                               ┌───────────────────────────────────────────────────────┐
                               │                    ABTestingEngine                    │
                               ├───────────────────────────────────────────────────────┤
                               │ - hashStrategy: HashStrategy                          │
                               │ - logger: ExposureLogger                              │
                               │ - experiments: Map<String, Experiment>                │
                               ├───────────────────────────────────────────────────────┤
                               │ + registerExperiment(exp)                             │
                               │ + evaluate(userId, expId): Variant  «AHA hash % 100»  │
                               └───────────────────────────┬───────────────────────────┘
                                                           │
                    ┌──────────────────────────────────────┼──────────────────────────────────────┐
                    │ resolves                             │ uses                                 │ reports-to
                    ▼                                      ▼                                      ▼
  ┌───────────────────────────────────┐      ┌───────────────────────────┐      ┌──────────────────────────────────┐
  │            Experiment             │      │        «interface»        │      │          ExposureLogger          │
  ├───────────────────────────────────┤      │       HashStrategy        │      ├──────────────────────────────────┤
  │ - id, name: String                │      ├───────────────────────────┤      │ - exposureLogs: Set<String>      │
  │ - variants: List<Variant>         │      │ + getHashValue(key): int  │      ├──────────────────────────────────┤
  │ - overrides: Map<String, String>  │      └─────────────△─────────────┘      │ + logExposure(..)  «dedup once»  │
  │ - status: ExperimentStatus        │                    ┊                    └──────────────────────────────────┘
  ├───────────────────────────────────┤                    ┊
  │ + addVariant(v)                   │                    ┊
  │ + start()  «weights sum = 100»    │                    ┊
  └─────────────────┬─────────────────┘         implements ┊
                    │                                      ┊
                    │ holds                                ┊
                    ▼                                      ┊
  ┌───────────────────────────────────┐     ┌──────────────┴──────────────┐
  │              Variant              │     │       MD5HashStrategy       │
  ├───────────────────────────────────┤     ├─────────────────────────────┤
  │ - name: String                    │     │ + getHashValue(key)  «MD5»  │
  │ - weight: int                     │     └─────────────────────────────┘
  │ - variables: Map<String, Object>  │
  └───────────────────────────────────┘

  AHA: bucket = hash('userId:experimentId') % 100 -> deterministic, zero storage, same variant every time.
  Variant weights (summing to 100) carve 0..99 into ranges; first variant whose cumulative weight > bucket wins.
  Overrides short-circuit the hash (QA pinning); exposure logged once per user+experiment.

  Legend:   ◆── owns    ──▶ resolves/uses/reports    △── implements    ▼── holds
`} />
          <ul>
            <li><strong>Deterministic bucketing</strong>: Hashing <code>userId:experimentId</code> gives the same bucket on every call, so a user sees a stable variant without any stored assignment.</li>
            <li><strong>Pluggable hashing</strong>: <code>HashStrategy</code> isolates the hash so MD5 can be swapped for another function without touching allocation logic.</li>
            <li><strong>Deduped exposure</strong>: <code>ExposureLogger</code> records each user-experiment pair once, keeping metrics clean under repeated evaluations.</li>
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
            <li><strong>Strategy Pattern (Hashing)</strong>:
              Decoupling hashing algorithms (MD5, SHA-256) into discrete strategies allows upgrading hash mechanisms cleanly, following the Open-Closed Principle.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Experiment</code> stores configurations; <code>ExposureLogger</code> filters duplicate hits; <code>ABTestingEngine</code> performs matching.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Deterministic Hashing & Weighted Bucketing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An A/B framework must give every user a stable variant, split traffic by exact percentages, and do it all without storing a row per user. The trick is turning a user id into a number and treating that number as a position on a weighted number line.</p>
          <h3>Hashing Replaces Stored Assignments</h3>
          <p>Instead of recording which variant each user got, the engine hashes the string <code>userId:experimentId</code> and takes it modulo 100 to produce a bucket from 0 to 99. The aha moment is that this is deterministic: the same user and experiment always hash to the same bucket, so assignment is reproducible across servers and over time with zero storage. Including the experiment id in the key also means a user is bucketed independently per experiment, avoiding correlated assignments across tests.</p>
          <h3>Weighted Ranges Map Buckets To Variants</h3>
          <p>Variant weights must sum to 100, and they carve the 0 to 99 line into contiguous ranges. Walking the variants and accumulating their weights, the first variant whose running total exceeds the bucket wins. A fifty-twenty-five-twenty-five split simply means buckets 0 to 49, 50 to 74, and 75 to 99, so over a large population the observed distribution converges to the configured weights.</p>
          <ol>
            <li>Return nothing if the experiment is not running.</li>
            <li>Honor any QA override before hashing.</li>
            <li>Compute bucket as hash(userId:experimentId) mod 100.</li>
            <li>Accumulate variant weights and return the first whose cumulative weight exceeds the bucket.</li>
          </ol>
          <p>Overrides short-circuit the hash so test accounts can be pinned to a variant, and exposure logging is deduplicated so repeated evaluations of the same user do not inflate metrics.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Deterministic Variant Selection</h3>
          <ol>
            <li>Client requests variant assignment: <code>assignVariant(userId, experimentId)</code>.</li>
            <li>Verify the experiment status is RUNNING:
              <ol type="a">
                <li>If the experiment is in DRAFT or STOPPED status, return the default control variant.</li>
              </ol>
            </li>
            <li>Check for force-assignment overrides (e.g., internal QA overrides).</li>
            <li>Compute the user's bucket: <code>bucket = hash(userId + experimentId) % 100</code>.</li>
            <li>Iterate through variants, accumulating their weights, to match the calculated bucket range.</li>
            <li>Log the exposure event with the logger, ensuring duplicate logs for the same user are ignored.</li>
            <li>Return the assigned variant configurations to the client.</li>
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
            When millions of parallel API requests invoke variant assignments:
          </p>
          <ul>
            <li><strong>Stateless Hashing Logic</strong>: Keep hashing generation completely stateless to avoid any threading bottlenecks.</li>
            <li><strong>Thread-Safe Deduplication Store</strong>: Manage exposure tracking using high-performance concurrent tables (e.g. <code>ConcurrentHashMap.newKeySet()</code>) to prevent race conditions during heavy concurrent testing.</li>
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
          <p>Clean reference designs demonstrating deterministic bucketing in Java, TypeScript, and Python.</p>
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
          <p>An A/B library relies on deterministic hashing, pluggable strategies, and weighted distribution, so it connects to other hashing and routing designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/30-distributed-id-gen" className="content-internal-link">Distributed ID Generator</Link> shares deterministic, collision-aware number generation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares per-key bucketing under high concurrency.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules</Link> shares a pluggable, rule-driven evaluation engine.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the hashing algorithm.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates configuration, allocation, and exposure logging.</li>
          </ul>
        </div>
      ),
    },
  ],
};
