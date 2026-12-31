import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { LazySimulator } from "@/content/machine-coding/simulators";

export const title = "Surge Pricing Engine";
export const summary = "Design a surge pricing engine for a ride-hailing or delivery platform that computes real-time price multipliers per geo-zone based on supply/demand ratio, with caps and gradual ramp-down.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Dynamic Multiplier, Zone-based";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class GeoZone {
    private final String zoneId;
    private final String zoneName;
    private final String h3Index;

    public GeoZone(String zoneId, String zoneName, String h3Index) {
        this.zoneId = zoneId;
        this.zoneName = zoneName;
        this.h3Index = h3Index;
    }

    public String getZoneId() { return zoneId; }
    public String getZoneName() { return zoneName; }
    public String getH3Index() { return h3Index; }
}

class SupplyDemandSnapshot {
    private final int activeDrivers;
    private final int pendingRequests;
    private final long timestamp;

    public SupplyDemandSnapshot(int activeDrivers, int pendingRequests) {
        this.activeDrivers = activeDrivers;
        this.pendingRequests = pendingRequests;
        this.timestamp = System.currentTimeMillis();
    }

    public int getActiveDrivers() { return activeDrivers; }
    public int getPendingRequests() { return pendingRequests; }
    public long getTimestamp() { return timestamp; }
    
    public double getRatio() {
        if (activeDrivers == 0) {
            return pendingRequests > 0 ? 5.0 : 1.0; // Avoid division by zero
        }
        return (double) pendingRequests / activeDrivers;
    }
}

class SurgeRuleConfig {
    private final double baseMultiplier = 1.0;
    private final double maxMultiplier = 4.5;
    private final double surgeThreshold = 1.2; // Ratio at which surge starts
    private final double multiplierCoeff = 0.5; // Multiplier step size
    private final double maxRampDownStep = 0.2; // Max decrease in multiplier per interval

    public double getBaseMultiplier() { return baseMultiplier; }
    public double getMaxMultiplier() { return maxMultiplier; }
    public double getSurgeThreshold() { return surgeThreshold; }
    public double getMultiplierCoeff() { return multiplierCoeff; }
    public double getMaxRampDownStep() { return maxRampDownStep; }
}

class SurgeCalculator {
    private final SurgeRuleConfig config;

    public SurgeCalculator(SurgeRuleConfig config) {
        this.config = config;
    }

    public double calculateMultiplier(SupplyDemandSnapshot snapshot, double previousMultiplier) {
        double ratio = snapshot.getRatio();
        double targetMultiplier = config.getBaseMultiplier();

        if (ratio > config.getSurgeThreshold()) {
            double excess = ratio - config.getSurgeThreshold();
            targetMultiplier = config.getBaseMultiplier() + (excess * config.getMultiplierCoeff());
            targetMultiplier = Math.min(targetMultiplier, config.getMaxMultiplier());
        }

        // Apply gradual ramp-down policy to avoid sharp price drops
        if (targetMultiplier < previousMultiplier) {
            double maxDrop = config.getMaxRampDownStep();
            if (previousMultiplier - targetMultiplier > maxDrop) {
                targetMultiplier = previousMultiplier - maxDrop;
            }
        }

        return Math.max(1.0, targetMultiplier);
    }
}

class SurgeCache {
    private final Map<String, Double> zoneMultipliers = new ConcurrentHashMap<>();
    private final Map<String, SupplyDemandSnapshot> snapshots = new ConcurrentHashMap<>();
    private final SurgeCalculator calculator;

    public SurgeCache(SurgeCalculator calculator) {
        this.calculator = calculator;
    }

    public void updateSnapshot(String zoneId, int activeDrivers, int pendingRequests) {
        SupplyDemandSnapshot newSnapshot = new SupplyDemandSnapshot(activeDrivers, pendingRequests);
        snapshots.put(zoneId, newSnapshot);
        
        // Dynamic re-calculation
        double prev = zoneMultipliers.getOrDefault(zoneId, 1.0);
        double next = calculator.calculateMultiplier(newSnapshot, prev);
        zoneMultipliers.put(zoneId, next);
    }

    public double getMultiplier(String zoneId) {
        return zoneMultipliers.getOrDefault(zoneId, 1.0);
    }

    public SupplyDemandSnapshot getSnapshot(String zoneId) {
        return snapshots.get(zoneId);
    }
}

class PriceEstimator {
    private final SurgeCache surgeCache;

    public PriceEstimator(SurgeCache surgeCache) {
        this.surgeCache = surgeCache;
    }

    public double estimateFare(String zoneId, double baseFare) {
        double multiplier = surgeCache.getMultiplier(zoneId);
        return baseFare * multiplier;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA SURGE PRICING SIMULATION ===");
        SurgeRuleConfig config = new SurgeRuleConfig();
        SurgeCalculator calculator = new SurgeCalculator(config);
        SurgeCache cache = new SurgeCache(calculator);
        PriceEstimator estimator = new PriceEstimator(cache);

        String zoneId = "ZONE_1";
        
        System.out.println("Initial state: 10 drivers, 5 requests (low demand)...");
        cache.updateSnapshot(zoneId, 10, 5);
        System.out.println("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x");
        System.out.println("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

        System.out.println("\\nSpike demand: 2 drivers, 20 requests (severe mismatch)...");
        cache.updateSnapshot(zoneId, 2, 20);
        System.out.println("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x");
        System.out.println("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

        System.out.println("\\nDemand resolves instantly: 20 drivers, 0 requests...");
        cache.updateSnapshot(zoneId, 20, 0);
        System.out.println("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x (smooth gradual ramp-down)");
        System.out.println("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface GeoZone {
  zoneId: string;
  zoneName: string;
  h3Index: string;
}

export interface SupplyDemandSnapshot {
  activeDrivers: number;
  pendingRequests: number;
  timestamp: number;
}

export class SurgeRuleConfig {
  public baseMultiplier = 1.0;
  public maxMultiplier = 4.5;
  public surgeThreshold = 1.2;
  public multiplierCoeff = 0.5;
  public maxRampDownStep = 0.2;
}

export class SurgeCalculator {
  constructor(private config: SurgeRuleConfig) {}

  public calculateMultiplier(snapshot: SupplyDemandSnapshot, previousMultiplier: number): number {
    const ratio = snapshot.activeDrivers === 0 
      ? (snapshot.pendingRequests > 0 ? 5.0 : 1.0)
      : snapshot.pendingRequests / snapshot.activeDrivers;

    let target = this.config.baseMultiplier;

    if (ratio > this.config.surgeThreshold) {
      const excess = ratio - this.config.surgeThreshold;
      target = this.config.baseMultiplier + excess * this.config.multiplierCoeff;
      target = Math.min(target, this.config.maxMultiplier);
    }

    // Gradual ramp-down check
    if (target < previousMultiplier) {
      const drop = previousMultiplier - target;
      if (drop > this.config.maxRampDownStep) {
        target = previousMultiplier - this.config.maxRampDownStep;
      }
    }

    return Math.max(1.0, target);
  }
}

export class SurgeCache {
  private zoneMultipliers = new Map<string, number>();
  private snapshots = new Map<string, SupplyDemandSnapshot>();

  constructor(private calculator: SurgeCalculator) {}

  public updateSnapshot(zoneId: string, activeDrivers: number, pendingRequests: number): void {
    const snapshot: SupplyDemandSnapshot = {
      activeDrivers,
      pendingRequests,
      timestamp: Date.now()
    };
    this.snapshots.set(zoneId, snapshot);

    const prev = this.zoneMultipliers.get(zoneId) ?? 1.0;
    const next = this.calculator.calculateMultiplier(snapshot, prev);
    this.zoneMultipliers.set(zoneId, next);
  }

  public getMultiplier(zoneId: string): number {
    return this.zoneMultipliers.get(zoneId) ?? 1.0;
  }
}

export class PriceEstimator {
  constructor(private surgeCache: SurgeCache) {}

  public estimateFare(zoneId: string, baseFare: number): number {
    const multiplier = this.surgeCache.getMultiplier(zoneId);
    return baseFare * multiplier;
  }
}

export function runDemo(): void {
  console.log("=== TYPESCRIPT SURGE PRICING SIMULATION ===");
  const config = new SurgeRuleConfig();
  const calculator = new SurgeCalculator(config);
  const cache = new SurgeCache(calculator);
  const estimator = new PriceEstimator(cache);

  const zoneId = "ZONE_1";
  
  console.log("Initial state: 10 drivers, 5 requests (low demand)...");
  cache.updateSnapshot(zoneId, 10, 5);
  console.log("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x");
  console.log("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

  console.log("\\nSpike demand: 2 drivers, 20 requests (severe mismatch)...");
  cache.updateSnapshot(zoneId, 2, 20);
  console.log("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x");
  console.log("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

  console.log("\\nDemand resolves instantly: 20 drivers, 0 requests...");
  cache.updateSnapshot(zoneId, 20, 0);
  console.log("Zone 1 Multiplier: " + cache.getMultiplier(zoneId) + "x (smooth gradual ramp-down)");
  console.log("Fare for $15 base: $" + estimator.estimateFare(zoneId, 15.0));

  console.log("=== END OF TYPESCRIPT SIMULATION ===");
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
from typing import Dict

class SupplyDemandSnapshot:
    def __init__(self, active_drivers: int, pending_requests: int):
        self.active_drivers = active_drivers
        self.pending_requests = pending_requests
        self.timestamp = int(time.time() * 1000)

    @property
    def ratio(self) -> float:
        if self.active_drivers == 0:
            return 5.0 if self.pending_requests > 0 else 1.0
        return self.pending_requests / self.active_drivers

class SurgeRuleConfig:
    def __init__(self):
        self.base_multiplier = 1.0
        self.max_multiplier = 4.5
        self.surge_threshold = 1.2
        self.multiplier_coeff = 0.5
        self.max_ramp_down_step = 0.2

class SurgeCalculator:
    def __init__(self, config: SurgeRuleConfig):
        self.config = config

    def calculate_multiplier(self, snapshot: SupplyDemandSnapshot, previous_multiplier: float) -> float:
        ratio = snapshot.ratio
        target = self.config.base_multiplier

        if ratio > self.config.surge_threshold:
            excess = ratio - self.config.surge_threshold
            target = self.config.base_multiplier + (excess * self.config.multiplier_coeff)
            target = min(target, self.config.max_multiplier)

        # Gradual ramp-down check
        if target < previous_multiplier:
            diff = previous_multiplier - target
            if diff > self.config.max_ramp_down_step:
                target = previous_multiplier - self.config.max_ramp_down_step

        return max(1.0, target)

class SurgeCache:
    def __init__(self, calculator: SurgeCalculator):
        self.calculator = calculator
        self.zone_multipliers: Dict[str, float] = {}
        self.snapshots: Dict[str, SupplyDemandSnapshot] = {}

    def update_snapshot(self, zone_id: str, active_drivers: int, pending_requests: int) -> None:
        snapshot = SupplyDemandSnapshot(active_drivers, pending_requests)
        self.snapshots[zone_id] = snapshot
        
        prev = self.zone_multipliers.get(zone_id, 1.0)
        next_val = self.calculator.calculate_multiplier(snapshot, prev)
        self.zone_multipliers[zone_id] = next_val

    def get_multiplier(self, zone_id: str) -> float:
        return self.zone_multipliers.get(zone_id, 1.0)

class PriceEstimator:
    def __init__(self, surge_cache: SurgeCache):
        self.surge_cache = surge_cache

    def estimate_fare(self, zone_id: str, base_fare: float) -> float:
        multiplier = self.surge_cache.get_multiplier(zone_id)
        return base_fare * multiplier

if __name__ == "__main__":
    print("=== PYTHON SURGE PRICING SIMULATION ===")
    config = SurgeRuleConfig()
    calculator = SurgeCalculator(config)
    cache = SurgeCache(calculator)
    estimator = PriceEstimator(cache)

    zone_id = "ZONE_1"
    
    print("Initial state: 10 drivers, 5 requests (low demand)...")
    cache.update_snapshot(zone_id, 10, 5)
    print("Zone 1 Multiplier: " + str(cache.get_multiplier(zone_id)) + "x")
    print("Fare for $15 base: $" + str(estimator.estimate_fare(zone_id, 15.0)))

    print("\\\nSpike demand: 2 drivers, 20 requests (severe mismatch)...")
    cache.update_snapshot(zone_id, 2, 20)
    print("Zone 1 Multiplier: " + str(cache.get_multiplier(zone_id)) + "x")
    print("Fare for $15 base: $" + str(estimator.estimate_fare(zone_id, 15.0)))

    print("\\nDemand resolves instantly: 20 drivers, 0 requests...")
    cache.update_snapshot(zone_id, 20, 0)
    print("Zone 1 Multiplier: " + str(cache.get_multiplier(zone_id)) + "x (smooth gradual ramp-down)")
    print("Fare for $15 base: $" + str(estimator.estimate_fare(zone_id, 15.0)))

    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "91-surge-pricing",
  quickCard: {
    kind: "lld",
    entities: [
      "PriceEstimator",
      "SurgeCache",
      "SurgeCalculator",
      "SurgeRuleConfig",
      "SupplyDemandSnapshot",
      "GeoZone",
    ],
    patterns: [
      { pattern: "Precomputed cache", where: "`SurgeCache.updateSnapshot()` calculates the multiplier when data changes so reads are direct lookups." },
      { pattern: "Single responsibility", where: "`SurgeCalculator` calculates, `SurgeCache` stores, and `PriceEstimator` quotes fares." },
      { pattern: "Constructor injection", where: "The calculator, cache, and estimator receive their collaborators through constructors." },
    ],
    keyIdea: "The multiplier increases when requests exceed available drivers and is capped by configuration. It rises immediately but falls by at most `maxRampDownStep` per interval. Zones cache their multipliers.",
    hazard: "A zone with no drivers would divide by zero. `SupplyDemandSnapshot.getRatio()` returns a fixed high ratio when requests are waiting, and the maximum multiplier caps the result.",
    extensions: [
      "Average snapshots over a time window to reduce surge from a short burst.",
      "Include nearby H3 cells to smooth price changes at zone borders.",
      "Load different `SurgeRuleConfig` values by city or time of day.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants different caps and thresholds per city. What do you touch?",
        answer: "SurgeRuleConfig is built once with final fields, and SurgeCalculator holds exactly one of them. I would keep the config class as it is and give SurgeCache a lookup from zone to calculator, or pass the config into calculateMultiplier. SurgeCalculator stays stateless, so one instance per city is cheap. The cost is that SurgeCache now needs a zone to city mapping, and a missing mapping must fall back to a default config instead of throwing during updateSnapshot.",
        level: "senior",
      },
      {
        question: "How would you let a city choose a step, log or exponential curve?",
        answer: "Extract an interface for the ratio to target step inside SurgeCalculator.calculateMultiplier and make the linear formula one implementation. The asymmetric ramp-down block and the final Math.max with 1.0 stay in the calculator, so every curve inherits the same price stability rule. The max clamp must also stay outside the curve, otherwise an exponential curve could forget it. The cost is one more constructor argument, and the risk is a curve that returns a value below base, which the final floor still absorbs.",
        level: "senior",
      },
      {
        question: "Two threads call updateSnapshot for the same zone at once. What goes wrong in the current code?",
        answer: "updateSnapshot does getOrDefault, then calculateMultiplier, then put as three separate steps. ConcurrentHashMap makes each step safe but not the sequence. A surge update and a zero demand update can both read 1.0 and the later put erases a real 4.5x surge. Two ramp-down updates can both read 4.5 and both write 4.3, losing a step. I would run the whole recompute inside zoneMultipliers.compute for that key, and fold the snapshot into the same entry so a reader never sees a torn pair.",
        level: "staff",
      },
      {
        question: "A zone stops sending snapshots because its feed died. What does the rider see?",
        answer: "The last multiplier stays in SurgeCache forever, because it only changes inside updateSnapshot. A zone frozen at 4.5x keeps quoting 4.5x long after demand ended. SupplyDemandSnapshot already stores a timestamp but nothing reads it. I would add a periodic sweep that finds zones whose snapshot is older than a staleness limit and feeds them a zero demand reading, so the normal ramp-down brings them back to 1.0 in steps. The cost is one more scheduled thread and a tuned limit.",
        level: "senior",
      },
      {
        question: "How do you test the ramp-down rule deterministically?",
        answer: "SurgeCalculator is pure, so the test calls calculateMultiplier directly with a SupplyDemandSnapshot and a chosen previous multiplier. Feed 4.5 and a zero demand snapshot, and expect 4.3 then 4.1, with the floor holding at 1.0. No sleeping is needed. For the concurrency path, subclass the calculator to pause between the read and the write inside updateSnapshot, then release eight threads and assert the zone ends at 2.9. The weak spot is the snapshot timestamp, which comes from System.currentTimeMillis, so any time based test needs an injected clock first.",
        level: "senior",
      },
      {
        question: "The ramp-down limit is 0.2 per interval, but a burst of snapshots arrives in one second. What breaks?",
        answer: "The limit is applied once per call to updateSnapshot, not once per unit of time. Ten zero demand snapshots in a second drop the price by 2.0, which defeats the smoothing. To fix it, store the last update time beside the multiplier and scale the allowed drop by elapsed time over the interval, using the event time from the feed and not the arrival time. SurgeCalculator would then receive the elapsed time as an argument. The cost is that the stored value becomes a small immutable pair, and out of order events must be dropped.",
        level: "staff",
      },
      {
        question: "Traffic grows tenfold and the service runs on many nodes. What breaks first?",
        answer: "Each node owns a private SurgeCache, so two nodes can quote different prices for the same zone, and the compute atomicity only holds inside one process. I would partition the snapshot stream by zoneId so exactly one consumer owns each zone and applies its updates in order, and publish the resulting multiplier to a shared store that every PriceEstimator reads. Reads stay a single lookup. The cost is a network hop on the quote path or a short lived local copy, which means quotes can lag by that copy lifetime.",
        level: "staff",
      },
      {
        question: "Why precompute the multiplier on write instead of calculating it inside estimateFare?",
        answer: "Reads far outnumber writes, so computing in updateSnapshot keeps estimateFare to one map lookup and a multiply. There is also a correctness reason. The ramp-down rule needs the previous multiplier, so a lazy compute on read would make the price depend on how often riders happen to ask. The cost of precomputing is that a zone with no traffic never recomputes, which is the stale feed problem, and a changed config does not apply until the next snapshot arrives.",
        level: "senior",
      },
    ],
  },
  title: "Surge Pricing Engine",
  order: 91,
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
              <li><strong>Dynamic Geofenced Pricing</strong>: Adjusts fares dynamically per coordinate zone depending on realtime supply/demand dynamics.</li>
              <li><strong>Gradual Price Smoothness (Ramp-Down)</strong>: Multipliers decrement smoothly over multiple update cycles rather than sharp sudden drops.</li>
              <li><strong>Driver Attraction Signal</strong>: The cached multiplier is the incentive that drivers and matchers read through <code>getMultiplier()</code> to relocate supply into high-value cells. The blueprint does not push change events, so a notification channel is an extension.</li>
            </ul>
          </section>
          <section>
            <h3>Out of Scope</h3>
            <ul>
              <li><strong>Complex Route Math</strong>: Complex traffic routing is delegated to external maps microservices.</li>
              <li><strong>Customer Credit Check</strong>: Driver payout or card pre-auth states are decoupled.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Architecture & System Entities",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A price estimator reads a surge cache that is kept current by a calculator; every supply and demand snapshot for a geo-zone flows through the calculator, driven by a shared rule config.</p>
          <AsciiDiagram diagram={`
Surge Pricing Engine  ·  UML Class Diagram
========================================================================================================================

                                         ┌────────────────────────────────────────────────────────┐
                                         │                     PriceEstimator                     │
                                         ├────────────────────────────────────────────────────────┤
                                         │ - surgeCache: SurgeCache                               │
                                         ├────────────────────────────────────────────────────────┤
                                         │ + estimateFare(zoneId, baseFare)  «base × multiplier»  │
                                         └────────────────────────────┬───────────────────────────┘
                                                                      │
                                  ┌───────────────────────────────────┴───────────────────────────────────┐
                                  │ reads cache                                                           │ delegates calc
                                  ▼                                                                       ▼
  ┌───────────────────────────────────────────────────────────────┐          ┌─────────────────────────────────────────────────────────┐
  │                          SurgeCache                           │          │                     SurgeCalculator                     │
  ├───────────────────────────────────────────────────────────────┤          ├─────────────────────────────────────────────────────────┤
  │ - zoneMultipliers: Map<String, Double>                        │          │ - config: SurgeRuleConfig                               │
  │ - snapshots: Map<String, SupplyDemandSnapshot>                │          ├─────────────────────────────────────────────────────────┤
  │ - calculator: SurgeCalculator                                 │          │ + calculateMultiplier(snapshot, prev)  «asym ramp»      │
  ├───────────────────────────────────────────────────────────────┤          └─────────────────────────────────────────────────────────┘
  │ + updateSnapshot(zoneId, drivers, requests)  «recompute»      │
  │ + getMultiplier(zoneId)                                       │
  └───────────────────────────────────────────────────────────────┘
                                                                      snapshot + config -> multiplier; zone = spatial key
                         ┌────────────────────────────────────────────┴───────┬───────────────────────────────────────────┐
                         │                                                    │                                           │
                         ▼                                                    ▼                                           ▼
  ┌─────────────────────────────────────────────┐      ┌────────────────────────────────────────────┐      ┌─────────────────────────────┐
  │            SupplyDemandSnapshot             │      │              SurgeRuleConfig               │      │           GeoZone           │
  ├─────────────────────────────────────────────┤      ├────────────────────────────────────────────┤      ├─────────────────────────────┤
  │ - activeDrivers: int  pendingRequests: int  │      │ - baseMultiplier, maxMultiplier: double    │      │ - zoneId, zoneName: String  │
  │ - timestamp: long                           │      │ - surgeThreshold, multiplierCoeff: double  │      │ - h3Index: String           │
  ├─────────────────────────────────────────────┤      │ - maxRampDownStep: double                  │      └─────────────────────────────┘
  │ + getRatio()  «demand / supply»             │      └────────────────────────────────────────────┘
  └─────────────────────────────────────────────┘

  Key idea: ratio = pendingRequests / activeDrivers, but ZERO drivers is handled explicitly (undefined -> fixed high ratio).
  Below threshold = base 1.0x; above it climb by coeff then CLAMP to max. Prices can never run away.
  ASYMMETRIC ramp: jump UP instantly (scarcity is real), step DOWN by <= maxRampDownStep per tick (no whipsaw).

  Legend:   ──▶ association    threshold = surge trigger ratio    clamp = max cap    ramp-down = bounded decay
`} />
          <ul>
            <li><strong>SurgeCalculator and SurgeRuleConfig</strong>: Turn a demand over supply ratio into a multiplier using tunable threshold, coefficient, and ramp-down caps.</li>
            <li><strong>SurgeCache and SupplyDemandSnapshot</strong>: Store the latest snapshot and resolved multiplier per zone for microsecond lookups during booking.</li>
            <li><strong>PriceEstimator and GeoZone</strong>: Multiply a base fare by the cached zone multiplier to quote the rider.</li>
          </ul>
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
            <li><strong>Precomputed Cache</strong>: <code>SurgeCache.updateSnapshot()</code> recomputes a zone's multiplier whenever a snapshot arrives, so fare estimation is one map lookup and never runs the calculator.</li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle (SRP)</Link> (Calculate, Store, Quote)</strong>: <code>SurgeCalculator</code> holds the curve and keeps no state, <code>SurgeCache</code> owns the per zone state, and <code>PriceEstimator</code> only multiplies a base fare.</li>
            <li><strong>Constructor Injection</strong>: <code>SurgeCalculator</code> takes its <code>SurgeRuleConfig</code>, <code>SurgeCache</code> takes its calculator and <code>PriceEstimator</code> takes its cache, so each layer can be built by hand in a test.</li>
          </ul>
          <p>The blueprint does not implement the <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link> or the <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer Pattern</Link>. <code>SurgeCalculator</code> is one concrete class with a single linear curve, and nothing notifies drivers when a multiplier changes. Both are natural extensions. A curve interface behind the calculator would let a city choose a step, logarithmic or exponential curve, and a listener list on <code>SurgeCache</code> would broadcast changes to drivers and matchers.</p>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Ratio-Driven Multiplier With Asymmetric Ramp-Down",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Surge pricing has to react fast when a zone starves of drivers, yet it must not whipsaw riders with prices that spike and crash every few seconds. The core idea is a simple demand-over-supply ratio shaped by a threshold, a slope, a cap, and a deliberately asymmetric decay.</p>
          <h3>From Ratio To Multiplier</h3>
          <p>The engine divides pending requests by active drivers to get a pressure ratio. Below a configured threshold the multiplier stays at the base of one, so normal conditions never surge. Above the threshold the excess is scaled by a coefficient to produce a linear climb, then clamped to a maximum so prices never run away. The aha moment is handling zero supply explicitly: dividing by zero drivers would be undefined, so a positive request count with no drivers maps to a strong fixed ratio instead.</p>
          <h3>Asymmetric Ramp-Down</h3>
          <p>Prices rise instantly but fall slowly. When the new target is above the current multiplier the engine jumps straight to it, because scarcity is real and immediate. When the target is below the current multiplier the engine only steps down by a bounded amount per interval, so a brief dip in demand cannot crash the price and then re-spike. This asymmetry is what makes the curve feel stable to riders while still protecting driver incentives.</p>
          <h3>Cache And Serve</h3>
          <p>Each recomputed multiplier is written to a per-zone cache so the fare path is a single map lookup times the base fare. Writes happen on snapshot updates, and reads during booking never recompute, which keeps quoting fast under load.</p>
          <ol>
            <li>Compute the demand over supply ratio, handling zero supply explicitly.</li>
            <li>Below the threshold the price stays at base. Above it, the price climbs by the coefficient and clamps to the cap.</li>
            <li>Jump up instantly, but step down by at most the ramp-down limit per interval.</li>
            <li>Cache the multiplier per zone so fare estimation is one lookup.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Calculation Flow",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Surge Pricing Workflow</h3>
          <ol>
            <li><strong>Read Supply &amp; Demand</strong>: Count free driver beacons and booking attempts in matching zone within past window.</li>
            <li><strong>Calculate Ratio</strong>: <code>Ratio = Demand / Supply</code>.</li>
            <li><strong>Evaluate Surge</strong>: If <code>Ratio &gt; Threshold</code>, compute surge.</li>
            <li><strong>Apply Gradual Smoothness</strong>: Clamp the output to prevent drops exceeding <code>maxRampDownStep</code> per interval.</li>
            <li><strong>Store The Multiplier</strong>: Write the new snapshot and multiplier to the zone cache, where fare estimates and any matcher that polls the cache read it.</li>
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
          <h3>Shared State And The Races It Invites</h3>
          <p>All of the mutable state lives in <code>SurgeCache</code>, in two per-zone maps. <code>zoneMultipliers</code> holds the latest multiplier and <code>snapshots</code> holds the latest <code>SupplyDemandSnapshot</code>. The writer is <code>updateSnapshot()</code>, fed by a supply and demand stream for many zones at once. The readers are <code>getMultiplier()</code> calls from every fare estimate, which vastly outnumber the writes. <code>SurgeCalculator</code> keeps no state between calls, and the snapshot is never modified after it is built, so the whole exposure is the read, compute, write sequence inside <code>updateSnapshot()</code>. That sequence matters more here than in a plain cache because the ramp-down rule makes each new multiplier depend on the previous one.</p>
          <ul>
            <li>A lost update. A calm zone sits at 1.0x. One thread applies a surge snapshot while another applies a zero-demand snapshot, and both read the previous multiplier as 1.0 before either writes. The surge thread computes 4.5 and the zero-demand thread computes 1.0, and if the second one writes last the zone ends at 1.0x. Applying the two updates one after the other would have produced 4.3x or 4.5x, so the result matches no sequential order and a real surge is erased.</li>
            <li>A lost ramp-down step. Two zero-demand snapshots arrive together while the zone is at 4.5x. Both read 4.5 and both write 4.3, where two sequential updates would have reached 4.1. The price falls more slowly than the policy intends.</li>
            <li>A torn pair. The snapshot and the multiplier are written by two separate puts, so a reader that consults both maps for the same zone can see the newer snapshot together with the older multiplier.</li>
          </ul>
          <h3>The Guard In Each Language</h3>
          <p>Java stores both maps as <code>ConcurrentHashMap</code>. Every individual <code>put</code>, <code>get</code> and <code>getOrDefault</code> is thread safe, readers never block, and a reader never sees a half-built value because <code>SupplyDemandSnapshot</code> has only final fields. Updates to different zones touch different entries, so zones proceed in parallel. That protects the structure of the maps and nothing more. <code>updateSnapshot()</code> calls <code>getOrDefault</code>, then <code>calculateMultiplier</code>, then <code>put</code> as three separate operations, so all three races above are possible in the Java blueprint. The smallest fix is <code>zoneMultipliers.compute(zoneId, ...)</code>, which runs the whole recomputation atomically for one key, and keeping the snapshot and multiplier together in one immutable object under a single map entry removes the torn pair.</p>
          <p>TypeScript relies on the single-threaded event loop. <code>updateSnapshot()</code> is synchronous, so each update runs from its first line to its last before any other callback starts, and the lost update, the lost step and the torn pair cannot occur as written. That holds only while no <code>await</code> sits between reading the previous multiplier and writing the new one. If the calculator ever fetched its rules from a remote service, two interleaved updates would lose a write exactly as the Java version does. It also does not extend across Worker threads or several Node processes, which would each own a separate cache.</p>
          <p>Python uses two plain dictionaries and no lock. A single dictionary read or assignment is atomic under the global interpreter lock, so the maps never become corrupt, but the get, compute and assign sequence in <code>update_snapshot()</code> can be interrupted, because the compute step in the middle is itself a Python function call. All three races are therefore possible when several threads feed updates, and the lost ramp-down step shows up readily in a multithreaded test. Wrapping the method body in a <code>threading.Lock</code>, or holding one lock per zone, fixes the writers, and <code>get_multiplier()</code> can stay lock free because reading one key is atomic. Under <code>asyncio</code> the same code is safe for the reason given for TypeScript.</p>
          <h3>What The Blueprint Does Not Guard</h3>
          <p>Even a perfectly atomic update would leave several gaps, and each one has a standard production answer.</p>
          <ul>
            <li>Ordering. The snapshot timestamp is stamped when the cache builds the object and is never compared, so a delayed older measurement applied after a newer one overwrites it. Production carries the event time or a sequence number from the source and drops anything older than what was applied, or partitions the stream by zone so one consumer applies each zone in order.</li>
            <li>Quote vs charge. <code>estimateFare()</code> is a pure read of a moving value, so a rider can be shown one multiplier and be charged under another if it changes in between. Production returns a quote id that records the multiplier with a short expiry and charges what was quoted.</li>
            <li>Update cadence. The ramp-down limit is applied once per call to <code>updateSnapshot()</code> and not once per unit of time, so a burst of snapshots descends several steps at once. Production enforces the interval with the event timestamp or a scheduled recompute.</li>
            <li>Several servers. Each process holds its own cache, so two nodes can quote different prices for one zone. Production keeps the multiplier in a shared store with a version number updated by compare-and-set, or gives each zone a single writer.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>Drive a zone to 4.5x with one spike snapshot, then release eight threads together that each call <code>updateSnapshot(zone, 20, 0)</code>. Each application lowers the multiplier by exactly 0.2, so a correct guard ends at 2.9 within a floating point tolerance, while any lost update leaves it higher. Repeat the run many times, or put a short sleep inside a test calculator between the read and the write, to widen the window enough that an unguarded cache fails reliably.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating ratio curves, cached indexes, and ramp down smoothing checks in Java, TypeScript, and Python.</p>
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
      content: <LazySimulator slug="91-surge-pricing" />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A surge engine turns a live supply and demand signal into a smoothed per-zone price, so it connects to pricing, geo-indexing, and streaming aggregation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/90-discount-engine" className="content-internal-link">Discount Engine</Link> shares dynamic price adjustment over a base fare.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/80-eta-calculator" className="content-internal-link">ETA Calculator</Link> shares live per-zone signals from a ride network.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares windowed aggregation of streaming counts.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates the calculator, the cache and the estimator.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the natural extension for swapping the surge curve, since the blueprint hard codes one linear curve.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> is the natural extension for broadcasting multiplier changes, since the blueprint only exposes a lookup.</li>
          </ul>
        </div>
      ),
    }
  ],
};
