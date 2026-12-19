import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Fraud Detection Rules Engine";
export const summary = "Design a real-time fraud detection rules engine that evaluates incoming transactions against a configurable rule set, computes a risk score, and triggers actions (block, challenge, allow).";
export const category = "Security";
export const difficulty = 4;
export const keyFocus = "Predicate Logic, Thresholds";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

enum FraudAction { ALLOW, CHALLENGE, BLOCK }

// Immutable transaction payload
class Transaction {
    private final String id;
    private final String userId;
    private final double amount;
    private final String location;
    private final String deviceId;
    private final long timestamp;

    public Transaction(String id, String userId, double amount, String location, String deviceId, long timestamp) {
        this.id = id;
        this.userId = userId;
        this.amount = amount;
        this.location = location;
        this.deviceId = deviceId;
        this.timestamp = timestamp;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public double getAmount() { return amount; }
    public String getLocation() { return location; }
    public String getDeviceId() { return deviceId; }
    public long getTimestamp() { return timestamp; }
}

// Interface for stateless rule evaluation
interface Rule {
    String getName();
    double evaluate(Transaction txn, Map<String, Object> context);
}

// Rule 1: High Transaction Amount Check
class HighAmountRule implements Rule {
    private final double limit;

    public HighAmountRule(double limit) {
        this.limit = limit;
    }

    @Override public String getName() { return "HIGH_AMOUNT_CHECK"; }

    @Override
    public double evaluate(Transaction txn, Map<String, Object> context) {
        if (txn.getAmount() > limit) {
            return 100.0; // Max risk score for this rule
        }
        return 0.0;
    }
}

// Rule 2: Geo-location Anomaly relative to last transaction
class LocationAnomalyRule implements Rule {
    @Override public String getName() { return "LOCATION_ANOMALY"; }

    @Override
    public double evaluate(Transaction txn, Map<String, Object> context) {
        String lastLocation = (String) context.get("last_location");
        if (lastLocation != null && !lastLocation.equalsIgnoreCase(txn.getLocation())) {
            return 80.0; // High risk contribution
        }
        return 0.0;
    }
}

// Rule 3: Velocity Check (too many transactions in a short window)
class VelocityAnomalyRule implements Rule {
    private final int maxCount;
    private final long timeWindowMs;

    public VelocityAnomalyRule(int maxCount, long timeWindowMs) {
        this.maxCount = maxCount;
        this.timeWindowMs = timeWindowMs;
    }

    @Override public String getName() { return "VELOCITY_CHECK"; }

    @Override
    public double evaluate(Transaction txn, Map<String, Object> context) {
        @SuppressWarnings("unchecked")
        List<Long> transactionHistory = (List<Long>) context.get("transaction_timestamps");
        if (transactionHistory == null) return 0.0;

        long thresholdTime = txn.getTimestamp() - timeWindowMs;
        long recentCount = transactionHistory.stream()
            .filter(t -> t >= thresholdTime)
            .count();

        if (recentCount >= maxCount) {
            return 90.0;
        }
        return 0.0;
    }
}

// Rule wrapper carrying a configurable weight
class RuleWeight {
    private final Rule rule;
    private final double weight;
    private final double hardBlockAt; // raw score that forces BLOCK regardless of the average

    public RuleWeight(Rule rule, double weight) {
        this(rule, weight, Double.POSITIVE_INFINITY);
    }

    public RuleWeight(Rule rule, double weight, double hardBlockAt) {
        this.rule = rule;
        this.weight = weight;
        this.hardBlockAt = hardBlockAt;
    }

    public Rule getRule() { return rule; }
    public double getWeight() { return weight; }
    public double getHardBlockAt() { return hardBlockAt; }
}

// Audit record containing individual rule contribution details
class RuleEvaluationResult {
    private final String ruleName;
    private final double rawScore;
    private final double weightedContribution;

    public RuleEvaluationResult(String ruleName, double rawScore, double weightedContribution) {
        this.ruleName = ruleName;
        this.rawScore = rawScore;
        this.weightedContribution = weightedContribution;
    }

    public String getRuleName() { return ruleName; }
    public double getRawScore() { return rawScore; }
    public double getWeightedContribution() { return weightedContribution; }
}

// Decision outcome wrapper
class Decision {
    private final String transactionId;
    private final double finalRiskScore;
    private final FraudAction action;
    private final List<RuleEvaluationResult> explanations;
    private final long evaluatedAt;

    public Decision(String transactionId, double finalRiskScore, FraudAction action, List<RuleEvaluationResult> explanations) {
        this.transactionId = transactionId;
        this.finalRiskScore = finalRiskScore;
        this.action = action;
        this.explanations = explanations;
        this.evaluatedAt = System.currentTimeMillis();
    }

    public String getTransactionId() { return transactionId; }
    public double getFinalRiskScore() { return finalRiskScore; }
    public FraudAction getAction() { return action; }
    public List<RuleEvaluationResult> getExplanations() { return explanations; }
    public long getEvaluatedAt() { return evaluatedAt; }
}

// Thread-safe rules engine utilizing copy-on-write hot-swappable arrays
class RulesEngine {
    private final AtomicReference<List<RuleWeight>> activeRules = new AtomicReference<>(new ArrayList<>());
    private volatile double challengeThreshold = 35.0;
    private volatile double blockThreshold = 75.0;

    public void updateRules(List<RuleWeight> newRules) {
        activeRules.set(Collections.unmodifiableList(new ArrayList<>(newRules)));
        System.out.println("[ENGINE] Rule set hot-swapped successfully.");
    }

    public void setThresholds(double challengeThreshold, double blockThreshold) {
        this.challengeThreshold = challengeThreshold;
        this.blockThreshold = blockThreshold;
    }

    public Decision evaluateTransaction(Transaction txn, Map<String, Object> context) {
        List<RuleWeight> rules = activeRules.get();
        List<RuleEvaluationResult> explanations = new ArrayList<>();
        
        double totalWeightedScore = 0.0;
        double sumWeights = 0.0;
        boolean hardBlocked = false;

        for (RuleWeight rw : rules) {
            double rawScore = rw.getRule().evaluate(txn, context);
            if (rawScore >= rw.getHardBlockAt()) {
                hardBlocked = true;
                System.out.println("[ENGINE] Hard block rule fired: " + rw.getRule().getName());
            }
            double contribution = rawScore * rw.getWeight();
            totalWeightedScore += contribution;
            sumWeights += rw.getWeight();
            
            explanations.add(new RuleEvaluationResult(rw.getRule().getName(), rawScore, contribution));
        }

        double finalScore = sumWeights > 0 ? (totalWeightedScore / sumWeights) : 0.0;
        finalScore = Math.min(100.0, Math.max(0.0, finalScore));

        FraudAction action = FraudAction.ALLOW;
        if (hardBlocked || finalScore >= blockThreshold) {
            action = FraudAction.BLOCK;
        } else if (finalScore >= challengeThreshold) {
            action = FraudAction.CHALLENGE;
        }

        return new Decision(txn.getId(), finalScore, action, explanations);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING FRAUD ENGINE ===");
        RulesEngine engine = new RulesEngine();

        // Standard setup rules
        List<RuleWeight> initialRules = Arrays.asList(
            new RuleWeight(new HighAmountRule(5000.0), 3.0),
            new RuleWeight(new LocationAnomalyRule(), 2.0),
            new RuleWeight(new VelocityAnomalyRule(3, 10000), 4.0) // max 3 tx in 10s
        );
        engine.updateRules(initialRules);

        // Seed customer context
        Map<String, Object> customerContext = new ConcurrentHashMap<>();
        customerContext.put("last_location", "US");
        customerContext.put("transaction_timestamps", new CopyOnWriteArrayList<>(Arrays.asList(
            System.currentTimeMillis() - 8000,
            System.currentTimeMillis() - 5000,
            System.currentTimeMillis() - 2000
        )));

        System.out.println("\\n=== 1. EVALUATING SUSPICIOUS HIGH-VELOCITY TRANSACTION ===");
        Transaction txn1 = new Transaction("tx-101", "u-99", 250.0, "US", "d-88", System.currentTimeMillis());
        Decision d1 = engine.evaluateTransaction(txn1, customerContext);
        
        System.out.println("Decision Result: " + d1.getAction() + " | Final Risk Score: " + d1.getFinalRiskScore());
        for (RuleEvaluationResult explanation : d1.getExplanations()) {
            System.out.println("  - Rule: " + explanation.getRuleName() + 
                               " | Raw Score: " + explanation.getRawScore() + 
                               " | Contribution: " + explanation.getWeightedContribution());
        }

        System.out.println("\\n=== 2. EVALUATING MASSIVE AMOUNT & LOCATION ANOMALY TRANSACTION ===");
        // Add location check failure
        customerContext.put("last_location", "FR");
        Transaction txn2 = new Transaction("tx-102", "u-99", 7500.0, "US", "d-88", System.currentTimeMillis());
        Decision d2 = engine.evaluateTransaction(txn2, customerContext);
        System.out.println("Decision Result: " + d2.getAction() + " | Final Risk Score: " + d2.getFinalRiskScore());

        System.out.println("\\n=== 3. HOT-SWAP TO LOOSER RISK TOLERANCE AND RE-EVALUATE ===");
        // Disable high amount check
        List<RuleWeight> looserRules = Arrays.asList(
            new RuleWeight(new LocationAnomalyRule(), 2.0)
        );
        engine.updateRules(looserRules);

        // Same tx-102 evaluated again
        Decision d2Swapped = engine.evaluateTransaction(txn2, customerContext);
        System.out.println("Post hot-swap Decision Result: " + d2Swapped.getAction() + 
                           " | Final Risk: " + d2Swapped.getFinalRiskScore());

        System.out.println("\\n=== 4. HARD BLOCK RULE OVERRIDES THE WEIGHTED AVERAGE ===");
        Map<String, Object> cleanContext = new ConcurrentHashMap<>();
        Transaction txn3 = new Transaction("tx-103", "u-99", 9000.0, "US", "d-88", System.currentTimeMillis());
        engine.updateRules(Arrays.asList(
            new RuleWeight(new HighAmountRule(5000.0), 3.0),
            new RuleWeight(new LocationAnomalyRule(), 2.0),
            new RuleWeight(new VelocityAnomalyRule(3, 10000), 4.0)
        ));
        Decision plain = engine.evaluateTransaction(txn3, cleanContext);
        System.out.println("Without override: " + plain.getAction() + " | Final Risk: " + String.format("%.2f", plain.getFinalRiskScore()));
        engine.updateRules(Arrays.asList(
            new RuleWeight(new HighAmountRule(5000.0), 3.0, 100.0),
            new RuleWeight(new LocationAnomalyRule(), 2.0),
            new RuleWeight(new VelocityAnomalyRule(3, 10000), 4.0)
        ));
        Decision forced = engine.evaluateTransaction(txn3, cleanContext);
        System.out.println("With hard block: " + forced.getAction() + " | Final Risk: " + String.format("%.2f", forced.getFinalRiskScore()));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum FraudAction { ALLOW = "ALLOW", CHALLENGE = "CHALLENGE", BLOCK = "BLOCK" }

export class Transaction {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly amount: number,
    public readonly location: string,
    public readonly deviceId: string,
    public readonly timestamp: number
  ) {}
}

export interface Rule {
  readonly name: string;
  evaluate(txn: Transaction, context: Record<string, any>): number;
}

export class HighAmountRule implements Rule {
  readonly name = "HIGH_AMOUNT_CHECK";
  constructor(private readonly limit: number) {}

  evaluate(txn: Transaction): number {
    return txn.amount > this.limit ? 100 : 0;
  }
}

export class LocationAnomalyRule implements Rule {
  readonly name = "LOCATION_ANOMALY";

  evaluate(txn: Transaction, context: Record<string, any>): number {
    const lastLocation = context.last_location;
    if (lastLocation && lastLocation.toLowerCase() !== txn.location.toLowerCase()) {
      return 80;
    }
    return 0;
  }
}

export class VelocityAnomalyRule implements Rule {
  readonly name = "VELOCITY_CHECK";
  constructor(
    private readonly maxCount: number,
    private readonly timeWindowMs: number
  ) {}

  evaluate(txn: Transaction, context: Record<string, any>): number {
    const history: number[] = context.transaction_timestamps || [];
    const threshold = txn.timestamp - this.timeWindowMs;
    const recent = history.filter(t => t >= threshold).length;

    return recent >= this.maxCount ? 90 : 0;
  }
}

export interface RuleWeight {
  readonly rule: Rule;
  readonly weight: number;
  readonly hardBlockAt?: number; // raw score that forces BLOCK regardless of the average
}

export interface RuleEvaluationResult {
  readonly ruleName: string;
  readonly rawScore: number;
  readonly weightedContribution: number;
}

export interface Decision {
  readonly transactionId: string;
  readonly finalRiskScore: number;
  readonly action: FraudAction;
  readonly explanations: RuleEvaluationResult[];
  readonly evaluatedAt: number;
}

export class RulesEngine {
  private activeRules: RuleWeight[] = [];
  private challengeThreshold = 35;
  private blockThreshold = 75;

  public updateRules(newRules: RuleWeight[]): void {
    this.activeRules = [...newRules];
    console.log("[ENGINE] Rules configuration successfully updated.");
  }

  public setThresholds(challengeThreshold: number, blockThreshold: number): void {
    this.challengeThreshold = challengeThreshold;
    this.blockThreshold = blockThreshold;
  }

  public evaluateTransaction(txn: Transaction, context: Record<string, any>): Decision {
    const explanations: RuleEvaluationResult[] = [];
    let totalWeightedScore = 0;
    let sumWeights = 0;
    let hardBlocked = false;

    for (const { rule, weight, hardBlockAt } of this.activeRules) {
      const rawScore = rule.evaluate(txn, context);
      if (hardBlockAt !== undefined && rawScore >= hardBlockAt) {
        hardBlocked = true;
        console.log("[ENGINE] Hard block rule fired: " + rule.name);
      }
      const contribution = rawScore * weight;
      totalWeightedScore += contribution;
      sumWeights += weight;

      explanations.push({
        ruleName: rule.name,
        rawScore,
        weightedContribution: contribution,
      });
    }

    const finalScore = sumWeights > 0 ? totalWeightedScore / sumWeights : 0;
    const boundedScore = Math.min(100, Math.max(0, finalScore));

    let action = FraudAction.ALLOW;
    if (hardBlocked || boundedScore >= this.blockThreshold) {
      action = FraudAction.BLOCK;
    } else if (boundedScore >= this.challengeThreshold) {
      action = FraudAction.CHALLENGE;
    }

    return {
      transactionId: txn.id,
      finalRiskScore: boundedScore,
      action,
      explanations,
      evaluatedAt: Date.now(),
    };
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== INITIALIZING FRAUD ENGINE ===");
  const engine = new RulesEngine();

  const initialRules: RuleWeight[] = [
    { rule: new HighAmountRule(5000.0), weight: 3.0 },
    { rule: new LocationAnomalyRule(), weight: 2.0 },
    { rule: new VelocityAnomalyRule(3, 10000), weight: 4.0 },
  ];
  engine.updateRules(initialRules);

  const nowMs = Date.now();
  const customerContext: Record<string, any> = {
    last_location: "US",
    transaction_timestamps: [nowMs - 8000, nowMs - 5000, nowMs - 2000],
  };

  console.log("\\n=== 1. EVALUATING SUSPICIOUS HIGH-VELOCITY TRANSACTION ===");
  const txn1 = new Transaction("tx-101", "u-99", 250.0, "US", "d-88", nowMs);
  const d1 = engine.evaluateTransaction(txn1, customerContext);
  console.log("Decision Result: " + d1.action + " | Final Risk Score: " + d1.finalRiskScore.toFixed(2));
  d1.explanations.forEach((exp) =>
    console.log("  - Rule: " + exp.ruleName + " | Raw Score: " + exp.rawScore + " | Contribution: " + exp.weightedContribution)
  );

  console.log("\\n=== 2. EVALUATING MASSIVE AMOUNT & LOCATION ANOMALY TRANSACTION ===");
  customerContext.last_location = "FR";
  const txn2 = new Transaction("tx-102", "u-99", 7500.0, "US", "d-88", nowMs);
  const d2 = engine.evaluateTransaction(txn2, customerContext);
  console.log("Decision Result: " + d2.action + " | Final Risk Score: " + d2.finalRiskScore.toFixed(2));

  console.log("\\n=== 3. HOT-SWAP TO LOOSER RISK TOLERANCE AND RE-EVALUATE ===");
  engine.updateRules([{ rule: new LocationAnomalyRule(), weight: 2.0 }]);
  const d2Swapped = engine.evaluateTransaction(txn2, customerContext);
  console.log("Post hot-swap Decision Result: " + d2Swapped.action + " | Final Risk: " + d2Swapped.finalRiskScore.toFixed(2));

  console.log("\\n=== 4. HARD BLOCK RULE OVERRIDES THE WEIGHTED AVERAGE ===");
  const txn3 = new Transaction("tx-103", "u-99", 9000.0, "US", "d-88", nowMs);
  engine.updateRules([
    { rule: new HighAmountRule(5000.0), weight: 3.0 },
    { rule: new LocationAnomalyRule(), weight: 2.0 },
    { rule: new VelocityAnomalyRule(3, 10000), weight: 4.0 },
  ]);
  const plain = engine.evaluateTransaction(txn3, {});
  console.log("Without override: " + plain.action + " | Final Risk: " + plain.finalRiskScore.toFixed(2));
  engine.updateRules([
    { rule: new HighAmountRule(5000.0), weight: 3.0, hardBlockAt: 100 },
    { rule: new LocationAnomalyRule(), weight: 2.0 },
    { rule: new VelocityAnomalyRule(3, 10000), weight: 4.0 },
  ]);
  const forced = engine.evaluateTransaction(txn3, {});
  console.log("With hard block: " + forced.action + " | Final Risk: " + forced.finalRiskScore.toFixed(2));
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
from enum import Enum
from threading import RLock
from typing import List, Dict, Any

class FraudAction(Enum):
    ALLOW = 1
    CHALLENGE = 2
    BLOCK = 3

class Transaction:
    def __init__(self, txn_id: str, user_id: str, amount: float, location: str, device_id: str, timestamp: int):
        self.id = txn_id
        self.user_id = user_id
        self.amount = amount
        self.location = location
        self.device_id = device_id
        self.timestamp = timestamp

class Rule:
    @property
    def name(self) -> str:
        raise NotImplementedError

    def evaluate(self, txn: Transaction, context: Dict[str, Any]) -> float:
        raise NotImplementedError

class HighAmountRule(Rule):
    def __init__(self, limit: float):
        self.limit = limit

    @property
    def name(self) -> str:
        return "HIGH_AMOUNT_CHECK"

    def evaluate(self, txn: Transaction, context: Dict[str, Any]) -> float:
        return 100.0 if txn.amount > self.limit else 0.0

class LocationAnomalyRule(Rule):
    @property
    def name(self) -> str:
        return "LOCATION_ANOMALY"

    def evaluate(self, txn: Transaction, context: Dict[str, Any]) -> float:
        last_loc = context.get("last_location")
        if last_loc and last_loc.lower() != txn.location.lower():
            return 80.0
        return 0.0

class VelocityAnomalyRule(Rule):
    def __init__(self, max_count: int, window_ms: int):
        self.max_count = max_count
        self.window_ms = window_ms

    @property
    def name(self) -> str:
        return "VELOCITY_CHECK"

    def evaluate(self, txn: Transaction, context: Dict[str, Any]) -> float:
        history: List[int] = context.get("transaction_timestamps", [])
        threshold = txn.timestamp - self.window_ms
        recent = [t for t in history if t >= threshold]
        return 90.0 if len(recent) >= self.max_count else 0.0

class RuleWeight:
    def __init__(self, rule: Rule, weight: float, hard_block_at: float = float("inf")):
        self.rule = rule
        self.weight = weight
        self.hard_block_at = hard_block_at  # raw score that forces BLOCK regardless of the average

class RuleEvaluationResult:
    def __init__(self, rule_name: str, raw_score: float, weighted_contribution: float):
        self.rule_name = rule_name
        self.raw_score = raw_score
        self.weighted_contribution = weighted_contribution

class Decision:
    def __init__(self, txn_id: str, risk_score: float, action: FraudAction, explanations: List[RuleEvaluationResult]):
        self.transaction_id = txn_id
        self.final_risk_score = risk_score
        self.action = action
        self.explanations = explanations
        self.evaluated_at = int(time.time() * 1000)

class RulesEngine:
    def __init__(self):
        self.active_rules: List[RuleWeight] = []
        self.challenge_threshold = 35.0
        self.block_threshold = 75.0
        self.lock = RLock()

    def update_rules(self, new_rules: List[RuleWeight]):
        with self.lock:
            self.active_rules = list(new_rules)
            print("[ENGINE] Active rules set successfully hot-swapped.")

    def set_thresholds(self, challenge_threshold: float, block_threshold: float):
        with self.lock:
            self.challenge_threshold = challenge_threshold
            self.block_threshold = block_threshold

    def evaluate_transaction(self, txn: Transaction, context: Dict[str, Any]) -> Decision:
        with self.lock:
            rules = list(self.active_rules)

        explanations = []
        total_weighted_score = 0.0
        sum_weights = 0.0
        hard_blocked = False

        for rw in rules:
            raw_score = rw.rule.evaluate(txn, context)
            if raw_score >= rw.hard_block_at:
                hard_blocked = True
                print(f"[ENGINE] Hard block rule fired: {rw.rule.name}")
            contribution = raw_score * rw.weight
            total_weighted_score += contribution
            sum_weights += rw.weight
            explanations.append(RuleEvaluationResult(rw.rule.name, raw_score, contribution))

        final_score = total_weighted_score / sum_weights if sum_weights > 0 else 0.0
        bounded_score = min(100.0, max(0.0, final_score))

        action = FraudAction.ALLOW
        if hard_blocked or bounded_score >= self.block_threshold:
            action = FraudAction.BLOCK
        elif bounded_score >= self.challenge_threshold:
            action = FraudAction.CHALLENGE

        return Decision(txn.id, bounded_score, action, explanations)
if __name__ == "__main__":
    print("=== INITIALIZING FRAUD ENGINE ===")
    engine = RulesEngine()

    initial_rules = [
        RuleWeight(HighAmountRule(5000.0), 3.0),
        RuleWeight(LocationAnomalyRule(), 2.0),
        RuleWeight(VelocityAnomalyRule(3, 10000), 4.0)
    ]
    engine.update_rules(initial_rules)

    now_ms = int(time.time() * 1000)
    customer_context = {
        "last_location": "US",
        "transaction_timestamps": [now_ms - 8000, now_ms - 5000, now_ms - 2000]
    }

    print("\\n=== 1. EVALUATING SUSPICIOUS HIGH-VELOCITY TRANSACTION ===")
    txn1 = Transaction("tx-101", "u-99", 250.0, "US", "d-88", now_ms)
    d1 = engine.evaluate_transaction(txn1, customer_context)
    
    print(f"Decision Result: {d1.action.name} | Final Risk Score: {d1.final_risk_score:.2f}")
    for exp in d1.explanations:
        print(f"  - Rule: {exp.rule_name} | Raw Score: {exp.raw_score} | Contribution: {exp.weighted_contribution}")

    print("\\n=== 2. EVALUATING MASSIVE AMOUNT & LOCATION ANOMALY TRANSACTION ===")
    customer_context["last_location"] = "FR"
    txn2 = Transaction("tx-102", "u-99", 7500.0, "US", "d-88", now_ms)
    d2 = engine.evaluate_transaction(txn2, customer_context)
    print(f"Decision Result: {d2.action.name} | Final Risk Score: {d2.final_risk_score:.2f}")

    print("\\n=== 3. HOT-SWAP TO LOOSER RISK TOLERANCE AND RE-EVALUATE ===")
    looser_rules = [
        RuleWeight(LocationAnomalyRule(), 2.0)
    ]
    engine.update_rules(looser_rules)

    d2_swapped = engine.evaluate_transaction(txn2, customer_context)
    print(f"Post hot-swap Decision Result: {d2_swapped.action.name} | Final Risk: {d2_swapped.final_risk_score:.2f}")

    print("\\n=== 4. HARD BLOCK RULE OVERRIDES THE WEIGHTED AVERAGE ===")
    txn3 = Transaction("tx-103", "u-99", 9000.0, "US", "d-88", now_ms)
    engine.update_rules([
        RuleWeight(HighAmountRule(5000.0), 3.0),
        RuleWeight(LocationAnomalyRule(), 2.0),
        RuleWeight(VelocityAnomalyRule(3, 10000), 4.0)
    ])
    plain = engine.evaluate_transaction(txn3, {})
    print(f"Without override: {plain.action.name} | Final Risk: {plain.final_risk_score:.2f}")
    engine.update_rules([
        RuleWeight(HighAmountRule(5000.0), 3.0, 100.0),
        RuleWeight(LocationAnomalyRule(), 2.0),
        RuleWeight(VelocityAnomalyRule(3, 10000), 4.0)
    ])
    forced = engine.evaluate_transaction(txn3, {})
    print(f"With hard block: {forced.action.name} | Final Risk: {forced.final_risk_score:.2f}")
`;

export const content: ProblemContent = {
  slug: "49-fraud-detection-rules",
  quickCard: {
    kind: "lld",
    entities: [
      "RulesEngine",
      "Rule",
      "RuleWeight",
      "Decision",
      "RuleEvaluationResult",
      "FraudAction",
    ],
    patterns: [
      { pattern: "Strategy", where: "`HighAmountRule`, `LocationAnomalyRule` and `VelocityAnomalyRule` are interchangeable `Rule` checks that the engine runs uniformly." },
      { pattern: "Dependency Inversion", where: "`RulesEngine` depends only on the `Rule` interface, so a new signal is one new class and no engine edit." },
    ],
    keyIdea: "Treat rules as data. Each `Rule` returns a raw score, the engine takes the weighted average bounded to 0 to 100, and two thresholds map it to action: below 35 allows, 35 up to 75 challenges, 75 and above blocks. Analysts retune by changing weights.",
    hazard: "A rule reload landing mid-evaluation. `updateRules()` swaps in a fresh unmodifiable list through an `AtomicReference`, and `evaluateTransaction()` reads it once, so every `Decision` is computed from one coherent rule snapshot.",
    extensions: [
      "Add a device-reuse `Rule` on the `deviceId` already carried by `Transaction`, with its own weight and no engine change.",
      "Give each customer segment its own `RulesEngine` with different `setThresholds()` values.",
      "Shadow mode: score a candidate rule set beside the live one and log its `Decision` before promoting it with `updateRules()`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A single huge transaction should always be blocked. How does the scoring guarantee that?",
        answer: "The weighted average alone does not. With the demo weights of 3, 2 and 4, a HighAmountRule score of 100 gives about 33, which would be ALLOW. So RuleWeight carries a hardBlockAt value, and evaluateTransaction forces BLOCK when any rule raw score reaches it, whatever the average says. The cost is that analysts now tune two knobs, and a hard block score is not smooth, so it should be used only for rules that are certain.",
        level: "senior",
      },
      {
        question: "How do you add a device reuse rule and what do you not touch?",
        answer: "Write a new class that implements Rule, read the deviceId from Transaction and shared device data from the context map, and return a raw score. Register it with a RuleWeight in updateRules. RulesEngine and the other rules stay untouched, so it follows the open closed principle. The cost is that the context map is untyped, so a wrong key or cast only fails at runtime, which a typed context object would fix.",
        level: "senior",
      },
      {
        question: "What happens if one rule throws an exception?",
        answer: "evaluateTransaction has no try and catch around rw.getRule().evaluate. A bad cast in VelocityAnomalyRule would abort the whole call, and the caller gets no Decision at all. Decide a failure policy and implement it in the loop, for example score that rule as zero and add a RuleEvaluationResult with an error note, or fail closed to CHALLENGE. Failing open risks fraud, and failing closed risks angry customers, so make it configurable.",
        level: "senior",
      },
      {
        question: "How do you test the hot swap race deterministically?",
        answer: "Rules are stateless, so build two RuleWeight lists with known scores, say one that gives 100 and one that gives 0. Run reader threads that call evaluateTransaction in a loop while another thread calls updateRules, and assert that every Decision matches exactly one list, never a mix. Because evaluateTransaction reads activeRules.get once, a mix is impossible. The thresholds are separate volatile fields, so test them separately.",
        level: "staff",
      },
      {
        question: "Velocity needs counts per user over the last ten seconds at high volume. Who owns that state?",
        answer: "Today the caller puts a list of timestamps into the context map, and VelocityAnomalyRule streams over the whole list per transaction. That is linear in history and the engine never records the current transaction. Move this into a store that keeps a sliding window per userId, evicting old entries on each write, and expose the count through the context. The failure mode is a stale or double counted window, so write it atomically.",
        level: "staff",
      },
      {
        question: "You want to ship a new rule set safely. How do you use the current design?",
        answer: "Run a second RulesEngine in shadow mode. Each live transaction is evaluated by the active engine for the real Decision, and also by the candidate engine, whose Decision is only logged and compared. When the disagreement is acceptable, call updateRules with the new list on the live engine, which is one atomic AtomicReference set, so rollback is another set. The cost is double evaluation work per transaction.",
        level: "staff",
      },
      {
        question: "Thresholds and rules change together in a release. What can a transaction see?",
        answer: "updateRules and setThresholds are two separate writes, a reference set and two volatile fields. A transaction evaluated between them can score with the new rules but the old cutoffs, or the reverse. Fix it by putting rules and thresholds into one immutable Config object held in the single AtomicReference, and read it once per evaluation. The cost is a small allocation per update, which is rare.",
        level: "staff",
      },
    ],
  },
  title: "Fraud Detection Rules Engine",
  order: 49,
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
              <li><strong>Stateless Predicate Logic Rules</strong>: Decoupled and independent stateless rules evaluating specific components of transactional context.</li>
              <li><strong>Aggregated Risk Score</strong>: Composing individual rule outcomes into a singular, normalized risk score (0 to 100) using a weighted average.</li>
              <li><strong>Configurable Action Thresholds</strong>: Mapping transaction risk scores to ALLOW (score &lt; 35), CHALLENGE (35 up to but excluding 75), or BLOCK (score &gt;= 75). Both cutoffs can be changed with <code>setThresholds()</code>.</li>
              <li><strong>Transparent Auditing Logs</strong>: Attaching explanations to decisions highlighting exactly which rules triggered and their relative contributions.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Statistical Model Pipelines</strong>: Real-time statistical offline ML updates are decoupled and processed asynchronously.</li>
              <li><strong>Persistent Storage Layer</strong>: Focuses purely on low-latency rules evaluation in-memory, bypassing deep DB transaction writes.</li>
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
          <p>The engine holds an atomic reference to the active weighted rules plus two thresholds. Each evaluation runs every rule against the transaction and context, combines weighted scores into one risk number, and emits a decision with per-rule explanations. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Fraud Detection Rules Engine  ·  UML Class Diagram
================================================================================================================

            ┌────────────────────────────────────────────────────────────────┐
            │                          RulesEngine                           │
            ├────────────────────────────────────────────────────────────────┤
            │ - activeRules: AtomicReference<List<RuleWeight>>               │
            │ - challengeThreshold: double                                   │
            │ - blockThreshold: double                                       │
            ├────────────────────────────────────────────────────────────────┤
            │ + updateRules(newRules)  «hot-swap»                            │
            │ + evaluateTransaction(txn, ctx): Decision  «AHA weighted avg»  │
            └────────────────────────────────┬───────────────────────────────┘
                                             │
            ┌────────────────────────────────┼─────────────────────────────────────────────┐
            │ weights                        │ runs                                        │ yields
            ▼                                ▼                                             ▼
  ┌───────────────────┐      ┌───────────────────────────────┐      ┌─────────────────────────────────────────────┐
  │    RuleWeight     │      │          «interface»          │      │                  Decision                   │
  ├───────────────────┤      │             Rule              │      ├─────────────────────────────────────────────┤
  │ - rule: Rule      │      ├───────────────────────────────┤      │ - transactionId: String                     │
  │ - weight: double  │      │ + getName(): String           │      │ - finalRiskScore: double                    │
  │ - hardAt: double  │      │ + evaluate(txn, ctx): double  │      │ - action: FraudAction                       │
  └───────────────────┘      └───────────────△───────────────┘      │ - explanations: List<RuleEvaluationResult>  │
                                             ┊                      └─────────────────────────────────────────────┘
                                             ┊
                                  implements ┊
                                             ┊
                         ┌───────────────────┴───────────────────┐
                         │                «rules»                │
                         │ HighAmount / Location / Velocity Rule │
                         ├───────────────────────────────────────┤
                         │ + evaluate(txn, ctx): double          │
                         └───────────────────────────────────────┘

  ┌─────────────────────────────────┐        ┌─────────────────────────────────┐
  │           Transaction           │        │      RuleEvaluationResult       │
  ├─────────────────────────────────┤        ├─────────────────────────────────┤
  │ - id, userId, location: String  │        │ - ruleName: String              │
  │ - amount: double                │        │ - rawScore: double              │
  │ - deviceId: String              │        │ - weightedContribution: double  │
  │ - timestamp: long               │        └─────────────────────────────────┘
  └─────────────────────────────────┘

                   evaluates                                  explains via

  AHA: finalScore = Σ(rawScore × weight) / Σ(weight), bounded 0..100 -> tune signals by weight, add a
  rule = one new class. Thresholds map score -> ALLOW / CHALLENGE / BLOCK. activeRules behind an
  AtomicReference = lock-free hot-swap: in-flight evals keep their snapshot, new requests get new rules.

  Legend:   ◆── owns    ──▶ weights/runs/yields    △── implements Rule
`} />
          <ul>
            <li><strong>Pluggable rules</strong>: Every check implements the same <code>Rule</code> interface, so new signals are added by writing one class, never editing the engine.</li>
            <li><strong>Hot-swappable config</strong>: Rules live behind an <code>AtomicReference</code>, so the rule set reloads with no locks and no dropped evaluations.</li>
            <li><strong>Explainable decisions</strong>: Each <code>Decision</code> carries a list of <code>RuleEvaluationResult</code> entries, making every block or challenge auditable.</li>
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
            <li><strong>Strategy Pattern (Stateless Checks)</strong>: Each <code>Rule</code> encapsulates a unique rule algorithm, enabling the engine to execute any arbitrary check uniformly, keeping code highly extensible.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: The scoring math, policy action assignment, and transaction structures are partitioned to support focused testing.</li>
            <li><strong>Dependency Inversion Principle (DIP)</strong>: The <code>RulesEngine</code> depends on the <code>Rule</code> interface abstractions rather than concrete rule implementations.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Weighted Risk Scoring & Threshold Policy",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A fraud engine must turn many independent, noisy signals into one confident decision, stay explainable enough to satisfy auditors, and let analysts retune it in production without redeploying. It does all three by treating rules as data.</p>
          <h3>Rules Are Independent, Scoring Is Compositional</h3>
          <p>Each rule looks at one facet of the transaction, amount, location, velocity, and returns a raw risk score. The engine multiplies each score by that rule&rsquo;s weight, sums the contributions, and divides by the total weight to get a normalized 0 to 100 risk number. The aha moment is that this weighted average decouples detection from decision: analysts tune how much each signal matters just by changing weights, and adding a brand-new signal is a one-class change because the engine never hard-codes which rules exist.</p>
          <h3>Thresholds Turn A Number Into An Action</h3>
          <p>The final score is compared against two cutoffs to pick allow, challenge, or block. A low score passes silently, a middling score triggers a step-up challenge like OTP, and a high score blocks outright. Because the policy is just two numbers, the business can trade off friction against fraud loss without any code change.</p>
          <ol>
            <li>Run every active rule to get raw scores.</li>
            <li>Combine them as a weighted average into a bounded 0 to 100 score.</li>
            <li>Map the score to allow, challenge, or block via thresholds. A rule whose raw score reaches its <code>hardBlockAt</code> value forces block whatever the average is.</li>
            <li>Attach per-rule contributions so the decision is fully explainable.</li>
          </ol>
          <h3>Hot-Swapping Without Stopping Traffic</h3>
          <p>The active rule set sits behind an atomic reference. Updating it swaps a pointer to a new immutable list, so in-flight evaluations keep using the snapshot they read while new requests pick up the new rules. This gives zero-downtime, lock-free config reloads, which matters when fraud patterns shift by the hour.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Transaction Evaluation Sequence</h3>
          <ol>
            <li>An incoming transaction hits the checkout API pipeline.</li>
            <li>The system populates <code>Transaction</code> fields and fetches precomputed features from the cache context.</li>
            <li>The <code>RulesEngine</code> fetches the atomic reference copy of currently active rules.</li>
            <li>The engine iterates through all active rules one after another on the calling thread, evaluating the transaction context.</li>
            <li>Weighted scores are aggregated: <code>Score = Sum(RawScore * Weight) / Sum(Weights)</code>.</li>
            <li>Resulting scores are mapped against the set thresholds to generate a final <code>Decision</code>.</li>
            <li>Explanations are appended, and the decision is returned to the caller, who can log it.</li>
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
            The engine is built for many threads evaluating transactions while an operator occasionally reloads rules. The guarantees are narrow and are listed here with their limits.
          </p>
          <ul>
            <li><strong>Hot-reloading the rule set</strong>: The Java engine keeps its rules in an <code>AtomicReference</code> holding an unmodifiable copy. <code>evaluateTransaction()</code> reads the reference once, so each decision uses a single consistent rule list. The Python version copies the list under an <code>RLock</code>, and the TypeScript version replaces an array on a single thread.</li>
            <li><strong>Thresholds</strong>: In Java they are <code>volatile</code> fields, so updates become visible to other threads. They are read separately from the rules, so a decision racing a <code>setThresholds()</code> call may see old or new cutoffs, and a rules swap and a threshold change are not one atomic step.</li>
            <li><strong>Rules are stateless, the context is not</strong>: Rule objects hold only configuration. The customer context map is owned by the caller and is read during evaluation. The demo uses a <code>ConcurrentHashMap</code> and a <code>CopyOnWriteArrayList</code>, but the engine never writes history itself, and a caller who mutates it mid-evaluation can change what a rule sees. In the Python blueprint, the thresholds are read without the lock and the context is a plain dict, so it relies on the interpreter and a single-writer caller.</li>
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
          <p>Clean reference designs demonstrating deterministic rules engine in Java, TypeScript, and Python.</p>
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
          <p>A fraud engine is a pluggable, weighted rule evaluator with hot-swappable config, so it connects to other rule-engine and policy-driven designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/48-ab-testing-library" className="content-internal-link">A/B Testing Library</Link> shares a pluggable, config-driven evaluation engine.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management</Link> shares specification-based rule composition.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares velocity and threshold checks over recent events.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> encapsulates each rule as an interchangeable check.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/dependencyinversion" className="content-internal-link">Dependency Inversion</Link> binds the engine to the rule abstraction, not concretes.</li>
          </ul>
        </div>
      ),
    },
  ],
};
