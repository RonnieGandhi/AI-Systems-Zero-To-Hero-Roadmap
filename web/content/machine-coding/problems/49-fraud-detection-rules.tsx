import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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

    public RuleWeight(Rule rule, double weight) {
        this.rule = rule;
        this.weight = weight;
    }

    public Rule getRule() { return rule; }
    public double getWeight() { return weight; }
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
    private double challengeThreshold = 35.0;
    private double blockThreshold = 75.0;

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

        for (RuleWeight rw : rules) {
            double rawScore = rw.getRule().evaluate(txn, context);
            double contribution = rawScore * rw.getWeight();
            totalWeightedScore += contribution;
            sumWeights += rw.getWeight();
            
            explanations.add(new RuleEvaluationResult(rw.getRule().getName(), rawScore, contribution));
        }

        double finalScore = sumWeights > 0 ? (totalWeightedScore / sumWeights) : 0.0;
        finalScore = Math.min(100.0, Math.max(0.0, finalScore));

        FraudAction action = FraudAction.ALLOW;
        if (finalScore >= blockThreshold) {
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

    for (const { rule, weight } of this.activeRules) {
      const rawScore = rule.evaluate(txn, context);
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
    if (boundedScore >= this.blockThreshold) {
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
    def __init__(self, rule: Rule, weight: float):
        self.rule = rule
        self.weight = weight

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

        for rw in rules:
            raw_score = rw.rule.evaluate(txn, context)
            contribution = raw_score * rw.weight
            total_weighted_score += contribution
            sum_weights += rw.weight
            explanations.append(RuleEvaluationResult(rw.rule.name, raw_score, contribution))

        final_score = total_weighted_score / sum_weights if sum_weights > 0 else 0.0
        bounded_score = min(100.0, max(0.0, final_score))

        action = FraudAction.ALLOW
        if bounded_score >= self.block_threshold:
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
`;

export const content: ProblemContent = {
  slug: "49-fraud-detection-rules",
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
              <li><strong>Aggregated Risk Score</strong>: Composing individual rule outcomes into a singular, normalized risk score (0–100) using a weighted average.</li>
              <li><strong>Configurable Action Thresholds</strong>: Mapping transaction risk scores dynamically to ALLOW (score &lt; 35), CHALLENGE (35–75), or BLOCK (score &gt;= 75).</li>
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
          <p>Entity structure delineating the composition of rules inside the active RulesEngine:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                     RulesEngine                      │
  ├──────────────────────────────────────────────────────┤
  │ - activeRules: AtomicReference<List<RuleWeight>>     │
  │ - challengeThreshold: double                         │
  │ - blockThreshold: double                             │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── references ──► (1) AtomicReference
   └──► [has-a] 1 ── yields ──► (1) Decision

  ┌──────────────────────────────────────────────────────┐
  │                       Decision                       │
  ├──────────────────────────────────────────────────────┤
  │ - transactionId: String                              │
  │ - finalRiskScore: double                             │
  │ - action: FraudAction                                │
  │ - explanations: List<RuleEvaluationResult>           │
  │ - evaluatedAt: long                                  │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── owns ──► (Many) RuleEvaluationResults

  ┌──────────────────────────────────────────────────────┐
  │                      RuleWeight                      │
  ├──────────────────────────────────────────────────────┤
  │ - rule: Rule                                         │
  │ - weight: double                                     │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── holds ──► (1) Rule

  ┌──────────────────────────────────────────────────────┐
  │                     Transaction                      │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - userId: String                                     │
  │ - amount: double                                     │
  │ - location: String                                   │
  │ - deviceId: String                                   │
  │ - timestamp: long                                    │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                 RuleEvaluationResult                 │
  ├──────────────────────────────────────────────────────┤
  │ - ruleName: String                                   │
  │ - rawScore: double                                   │
  │ - weightedContribution: double                       │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                 VelocityAnomalyRule                  │
  ├──────────────────────────────────────────────────────┤
  │ - maxCount: int                                      │
  │ - timeWindowMs: long                                 │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Rule

  ┌──────────────────────────────────────────────────────┐
  │                    HighAmountRule                    │
  ├──────────────────────────────────────────────────────┤
  │ - limit: double                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Rule

  ┌──────────────────────────────────────────────────────┐
  │                         Rule                         │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: HighAmountRule, LocationAnomalyRule, VelocityAnomalyRule

`
          } />
          <ul>
            <li><strong>Atomic rule references</strong>: Allows hot-swapping active rules rulesets without stopping current evaluations.</li>
            <li><strong>Contextual variables</strong>: Auxiliary historical datasets (velocity checks, location histories) are fed from high-speed cached stores.</li>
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
            <li><strong>Strategy Pattern (Stateless Checks)</strong>: Each `Rule` encapsulates a unique rule algorithm, enabling the engine to execute any arbitrary check uniformly, keeping code highly extensible.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: The scoring math, policy action assignment, and transaction structures are partitioned to support focused testing.</li>
            <li><strong>Dependency Inversion Principle (DIP)</strong>: The `RulesEngine` depends on the `Rule` interface abstractions rather than concrete rule implementations.</li>
          </ul>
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
            <li>The system populates `Transaction` fields and fetches precomputed features from the cache context.</li>
            <li>The `RulesEngine` fetches the atomic reference copy of currently active rules.</li>
            <li>The engine iterates through all active rules in parallel or sequence, evaluating the transaction context.</li>
            <li>Weighted scores are aggregated: <code>Score = Sum(RawScore * Weight) / Sum(Weights)</code>.</li>
            <li>Resulting scores are mapped against the set thresholds to generate a final `Decision`.</li>
            <li>Explanations are appended, the decision is returned, and exposure is logged.</li>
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
            Operating safely under ultra-low-latency high-concurrency rules evaluation:
          </p>
          <ul>
            <li><strong>Atomic Reference Hot-Reloading</strong>: We utilize atomic reference updates (or copy-on-write pointers) to allow hot-reloading configurations seamlessly without any downtime or locks.</li>
            <li><strong>Stateless Evaluation Flow</strong>: Transactions and rule contexts are passed strictly as immutable parameters to avoid thread synchronization overhead.</li>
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
          <p>Clean reference designs demonstrating deterministic rules engine in java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
