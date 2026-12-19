import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Expense Tracker";
export const summary = "Design a personal expense tracker supporting transaction entry, category tagging, monthly budget limits, spending summaries, and trend visualization data.";
export const category = "Fintech";
export const difficulty = 2;
export const keyFocus = "Aggregation, Category Strategy";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum Category { FOOD, TRAVEL, SHOPPING, UTILITIES, OTHERS }

class Transaction {
    private final String id;
    private final double amount;
    private final Date date;
    private final String merchant;
    private Category category;

    public Transaction(String id, double amount, Date date, String merchant) {
        this.id = id;
        this.amount = amount;
        this.date = date;
        this.merchant = merchant;
        this.category = Category.OTHERS;
    }

    public String getId() { return id; }
    public double getAmount() { return amount; }
    public Date getDate() { return date; }
    public String getMerchant() { return merchant; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
}

// Strategy Pattern for Auto-Categorization
interface CategorizationStrategy {
    Category categorize(String merchant);
}

class MerchantKeywordStrategy implements CategorizationStrategy {
    private final Map<String, Category> keywords = new ConcurrentHashMap<>();

    public MerchantKeywordStrategy() {
        keywords.put("uber", Category.TRAVEL);
        keywords.put("lyft", Category.TRAVEL);
        keywords.put("starbucks", Category.FOOD);
        keywords.put("mcdonalds", Category.FOOD);
        keywords.put("walmart", Category.SHOPPING);
        keywords.put("amazon", Category.SHOPPING);
        keywords.put("power", Category.UTILITIES);
        keywords.put("water", Category.UTILITIES);
    }

    @Override
    public Category categorize(String merchant) {
        String query = merchant.toLowerCase();
        for (Map.Entry<String, Category> entry : keywords.entrySet()) {
            if (query.contains(entry.getKey())) {
                return entry.getValue();
            }
        }
        return Category.OTHERS;
    }
}

// Observer Pattern for Budget Notifications
interface BudgetObserver {
    void onThresholdBreached(Category category, double spent, double limit, double percentage);
}

class UserAlertNotificationService implements BudgetObserver {
    @Override
    public void onThresholdBreached(Category category, double spent, double limit, double percentage) {
        if (percentage >= 100.0) {
            System.out.println("[ALERT CRITICAL] Budget for " + category + " EXCEEDED! Spent: $" 
                               + String.format("%.2f", spent) + " / Limit: $" + limit);
        } else {
            System.out.println("[ALERT WARNING] Budget for " + category + " is approaching limit (" 
                               + String.format("%.1f", percentage) + "% spent). Spent: $" 
                               + String.format("%.2f", spent) + " / Limit: $" + limit);
        }
    }
}

class Budget {
    private final Category category;
    private double limit;
    private double spent = 0.0;
    private int alertedBand = 0; // 0 none, 1 warning from 85 percent, 2 critical from 100 percent
    private final ReentrantLock lock = new ReentrantLock();

    public Budget(Category category, double limit) {
        this.category = category;
        this.limit = limit;
    }

    public Category getCategory() { return category; }
    public double getLimit() { return limit; }
    public double getSpent() { return spent; }

    private static int bandFor(double percentage) {
        return percentage >= 100.0 ? 2 : (percentage >= 85.0 ? 1 : 0);
    }

    // Keeps the spent total and re-bases the alert band, so a limit change never wipes spending
    public void setLimit(double newLimit) {
        lock.lock();
        try {
            this.limit = newLimit;
            this.alertedBand = bandFor(spent * 100.0 / newLimit);
        } finally {
            lock.unlock();
        }
    }

    // True only for the caller that moves the budget into a higher band than any alerted before
    public boolean crossedNewBand(double percentage) {
        lock.lock();
        try {
            int band = bandFor(percentage);
            if (band > alertedBand) {
                alertedBand = band;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public double addExpense(double amount) {
        lock.lock();
        try {
            this.spent += amount;
            return this.spent;
        } finally {
            lock.unlock();
        }
    }
}

class ExpenseService {
    private final List<Transaction> transactions = new CopyOnWriteArrayList<>();
    private final Map<Category, Budget> budgets = new ConcurrentHashMap<>();
    private final List<BudgetObserver> observers = new CopyOnWriteArrayList<>();
    private CategorizationStrategy categorizationStrategy = new MerchantKeywordStrategy();

    public void registerObserver(BudgetObserver obs) {
        observers.add(obs);
    }

    public void setCategorizationStrategy(CategorizationStrategy strategy) {
        this.categorizationStrategy = strategy;
    }

    public void setBudget(Category category, double limit) {
        Budget existing = budgets.putIfAbsent(category, new Budget(category, limit));
        if (existing != null) existing.setLimit(limit);
    }

    public double getSpent(Category category) {
        Budget budget = budgets.get(category);
        return budget == null ? 0.0 : budget.getSpent();
    }

    public void addTransaction(double amount, String merchant) {
        String txId = UUID.randomUUID().toString().substring(0, 8);
        Transaction tx = new Transaction(txId, amount, new Date(), merchant);
        
        // Auto-categorize
        Category cat = categorizationStrategy.categorize(merchant);
        tx.setCategory(cat);
        transactions.add(tx);

        Budget budget = budgets.get(cat);
        if (budget != null) {
            double currentSpent = budget.addExpense(amount);
            double percentage = (currentSpent * 100.0) / budget.getLimit();
            
            // Warn once per band: 85% warning, then 100% critical
            if (budget.crossedNewBand(percentage)) {
                notifyObservers(cat, currentSpent, budget.getLimit(), percentage);
            }
        }
    }

    private void notifyObservers(Category cat, double spent, double limit, double percentage) {
        for (BudgetObserver observer : observers) {
            observer.onThresholdBreached(cat, spent, limit, percentage);
        }
    }

    public List<Transaction> getTransactions() { return new ArrayList<>(transactions); }

    public Map<Category, Double> getCategorySummaries() {
        Map<Category, Double> summaries = new EnumMap<>(Category.class); // enum order keeps the printed breakdown deterministic
        for (Transaction tx : transactions) {
            summaries.put(tx.getCategory(), summaries.getOrDefault(tx.getCategory(), 0.0) + tx.getAmount());
        }
        return summaries;
    }
}

// Complete Simulation
public class Main {
    public static void main(String[] args) {
        ExpenseService service = new ExpenseService();
        service.registerObserver(new UserAlertNotificationService());

        // Set monthly budgets
        service.setBudget(Category.FOOD, 100.0);
        service.setBudget(Category.TRAVEL, 150.0);

        System.out.println("--- Registering Transactions ---");
        service.addTransaction(12.50, "Starbucks Coffee");
        service.addTransaction(45.00, "Uber Premium");
        service.addTransaction(75.00, "Mcdonalds Family Meal"); // Total food = 87.50 (warning expected)
        service.addTransaction(20.00, "Starbucks Snack");       // Total food = 107.50 (critical expected)

        service.addTransaction(5.00, "Starbucks Latte");        // Total food = 112.50 (already critical, no repeat alert)
        service.setBudget(Category.FOOD, 200.0);
        System.out.println("FOOD spent after limit change: " + String.format("%.2f", service.getSpent(Category.FOOD)));

        System.out.println("\\n--- Expense Summary breakdown ---");
        Map<Category, Double> summary = service.getCategorySummaries();
        for (Map.Entry<Category, Double> entry : summary.entrySet()) {
            System.out.println(entry.getKey() + ": $" + String.format("%.2f", entry.getValue()));
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum Category {
  FOOD = "FOOD",
  TRAVEL = "TRAVEL",
  SHOPPING = "SHOPPING",
  UTILITIES = "UTILITIES",
  OTHERS = "OTHERS"
}

export class Transaction {
  public category: Category = Category.OTHERS;
  constructor(
    public readonly id: string,
    public readonly amount: number,
    public readonly date: Date,
    public readonly merchant: string
  ) {}
}

export interface CategorizationStrategy {
  categorize(merchant: string): Category;
}

export class MerchantKeywordStrategy implements CategorizationStrategy {
  private readonly keywords = new Map<string, Category>([
    ["uber", Category.TRAVEL],
    ["lyft", Category.TRAVEL],
    ["starbucks", Category.FOOD],
    ["mcdonalds", Category.FOOD],
    ["walmart", Category.SHOPPING],
    ["amazon", Category.SHOPPING],
    ["power", Category.UTILITIES],
    ["water", Category.UTILITIES]
  ]);

  public categorize(merchant: string): Category {
    const query = merchant.toLowerCase();
    for (const [key, value] of this.keywords.entries()) {
      if (query.includes(key)) return value;
    }
    return Category.OTHERS;
  }
}

export interface BudgetObserver {
  onThresholdBreached(category: Category, spent: number, limit: number, percentage: number): void;
}

export class UserAlertNotificationService implements BudgetObserver {
  public onThresholdBreached(category: Category, spent: number, limit: number, percentage: number): void {
    if (percentage >= 100) {
      console.warn(\`[ALERT CRITICAL] Budget for \${category} EXCEEDED! Spent: \$\${spent.toFixed(2)} / Limit: \$\${limit}\`);
    } else {
      console.log(\`[ALERT WARNING] Budget for \${category} is approaching limit (\${percentage.toFixed(1)}% spent). Spent: \$\${spent.toFixed(2)} / Limit: \$\${limit}\`);
    }
  }
}

export class Budget {
  public spent = 0;
  private alertedBand = 0; // 0 none, 1 warning from 85 percent, 2 critical from 100 percent

  constructor(
    public readonly category: Category,
    public limit: number
  ) {}

  private static bandFor(percentage: number): number {
    return percentage >= 100 ? 2 : percentage >= 85 ? 1 : 0;
  }

  // Keeps the spent total and re-bases the alert band, so a limit change never wipes spending
  public setLimit(newLimit: number): void {
    this.limit = newLimit;
    this.alertedBand = Budget.bandFor((this.spent * 100) / newLimit);
  }

  // True only when the budget moves into a higher band than any alerted before
  public crossedNewBand(percentage: number): boolean {
    const band = Budget.bandFor(percentage);
    if (band > this.alertedBand) {
      this.alertedBand = band;
      return true;
    }
    return false;
  }

  public addExpense(amount: number): number {
    this.spent += amount;
    return this.spent;
  }
}

export class ExpenseService {
  private readonly transactions: Transaction[] = [];
  private readonly budgets = new Map<Category, Budget>();
  private readonly observers: BudgetObserver[] = [];
  private categorizationStrategy: CategorizationStrategy = new MerchantKeywordStrategy();

  public registerObserver(obs: BudgetObserver): void {
    this.observers.push(obs);
  }

  public setCategorizationStrategy(strategy: CategorizationStrategy): void {
    this.categorizationStrategy = strategy;
  }

  public setBudget(category: Category, limit: number): void {
    const existing = this.budgets.get(category);
    if (existing) {
      existing.setLimit(limit);
    } else {
      this.budgets.set(category, new Budget(category, limit));
    }
  }

  public getSpent(category: Category): number {
    return this.budgets.get(category)?.spent ?? 0;
  }

  public addTransaction(amount: number, merchant: string): void {
    const txId = Math.random().toString(36).substring(2, 10);
    const tx = new Transaction(txId, amount, new Date(), merchant);

    const cat = this.categorizationStrategy.categorize(merchant);
    tx.category = cat;
    this.transactions.push(tx);

    const budget = this.budgets.get(cat);
    if (budget) {
      const currentSpent = budget.addExpense(amount);
      const percentage = (currentSpent * 100) / budget.limit;

      if (budget.crossedNewBand(percentage)) {
        this.notifyObservers(cat, currentSpent, budget.limit, percentage);
      }
    }
  }

  private notifyObservers(cat: Category, spent: number, limit: number, percentage: number): void {
    this.observers.forEach(obs => obs.onThresholdBreached(cat, spent, limit, percentage));
  }

  public getTransactions(): Transaction[] {
    return [...this.transactions];
  }

  public getCategorySummaries(): Map<Category, number> {
    const summaries = new Map<Category, number>();
    this.transactions.forEach(tx => {
      summaries.set(tx.category, (summaries.get(tx.category) || 0) + tx.amount);
    });
    return summaries;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const service = new ExpenseService();
  service.registerObserver(new UserAlertNotificationService());

  service.setBudget(Category.FOOD, 100.0);
  service.setBudget(Category.TRAVEL, 150.0);

  console.log("--- Registering Transactions ---");
  service.addTransaction(12.5, "Starbucks Coffee");
  service.addTransaction(45.0, "Uber Premium");
  service.addTransaction(75.0, "Mcdonalds Family Meal"); // food total 87.50 -> warning
  service.addTransaction(20.0, "Starbucks Snack");       // food total 107.50 -> critical

  service.addTransaction(5.0, "Starbucks Latte");        // food total 112.50 -> already critical, no repeat alert
  service.setBudget(Category.FOOD, 200.0);
  console.log("FOOD spent after limit change: " + service.getSpent(Category.FOOD).toFixed(2));

  console.log("\\n--- Expense Summary breakdown ---");
  service.getCategorySummaries().forEach((total, cat) => {
    console.log(cat + ": $" + total.toFixed(2));
  });
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
import uuid
import datetime
from enum import Enum
from typing import List, Dict

class Category(Enum):
    FOOD = 1
    TRAVEL = 2
    SHOPPING = 3
    UTILITIES = 4
    OTHERS = 5

class Transaction:
    def __init__(self, tx_id: str, amount: float, date: datetime.date, merchant: str):
        self.id = tx_id
        self.amount = amount
        self.date = date
        self.merchant = merchant
        self.category = Category.OTHERS

class CategorizationStrategy:
    def categorize(self, merchant: str) -> Category:
        pass

class MerchantKeywordStrategy(CategorizationStrategy):
    def __init__(self):
        self.keywords = {
            "uber": Category.TRAVEL,
            "lyft": Category.TRAVEL,
            "starbucks": Category.FOOD,
            "mcdonalds": Category.FOOD,
            "walmart": Category.SHOPPING,
            "amazon": Category.SHOPPING,
            "power": Category.UTILITIES,
            "water": Category.UTILITIES
        }

    def categorize(self, merchant: str) -> Category:
        query = merchant.lower()
        for key, val in self.keywords.items():
            if key in query:
                return val
        return Category.OTHERS

class BudgetObserver:
    def on_threshold_breached(self, category: Category, spent: float, limit: float, percentage: float):
        pass

class UserAlertNotificationService(BudgetObserver):
    def on_threshold_breached(self, category: Category, spent: float, limit: float, percentage: float):
        if percentage >= 100.0:
            print(f"[ALERT CRITICAL] Budget for {category.name} EXCEEDED! Spent: \${spent:.2f} / Limit: \${limit}")
        else:
            print(f"[ALERT WARNING] Budget for {category.name} approaching limit ({percentage:.1f}% spent). Spent: \${spent:.2f} / Limit: \${limit}")

class Budget:
    def __init__(self, category: Category, limit: float):
        self.category = category
        self.limit = limit
        self.spent = 0.0
        self.alerted_band = 0  # 0 none, 1 warning from 85 percent, 2 critical from 100 percent
        self._lock = threading.Lock()

    @staticmethod
    def _band_for(percentage: float) -> int:
        return 2 if percentage >= 100.0 else (1 if percentage >= 85.0 else 0)

    # Keeps the spent total and re-bases the alert band, so a limit change never wipes spending
    def set_limit(self, new_limit: float):
        with self._lock:
            self.limit = new_limit
            self.alerted_band = self._band_for(self.spent * 100.0 / new_limit)

    # True only when the budget moves into a higher band than any alerted before
    def crossed_new_band(self, percentage: float) -> bool:
        with self._lock:
            band = self._band_for(percentage)
            if band > self.alerted_band:
                self.alerted_band = band
                return True
            return False

    def add_expense(self, amount: float) -> float:
        with self._lock:
            self.spent += amount
            return self.spent

class ExpenseService:
    def __init__(self):
        self.transactions: List[Transaction] = []
        self.budgets: Dict[Category, Budget] = {}
        self.observers: List[BudgetObserver] = []
        self.categorization_strategy = MerchantKeywordStrategy()
        self._lock = threading.Lock()

    def register_observer(self, obs: BudgetObserver):
        with self._lock:
            self.observers.append(obs)

    def set_budget(self, category: Category, limit: float):
        with self._lock:
            existing = self.budgets.get(category)
            if existing:
                existing.set_limit(limit)
            else:
                self.budgets[category] = Budget(category, limit)

    def get_spent(self, category: Category) -> float:
        budget = self.budgets.get(category)
        return budget.spent if budget else 0.0

    def add_transaction(self, amount: float, merchant: str):
        tx_id = str(uuid.uuid4())[:8]
        tx = Transaction(tx_id, amount, datetime.date.today(), merchant)

        cat = self.categorization_strategy.categorize(merchant)
        tx.category = cat

        with self._lock:
            self.transactions.append(tx)

        budget = self.budgets.get(cat)
        if budget:
            current_spent = budget.add_expense(amount)
            percentage = (current_spent * 100.0) / budget.limit

            if budget.crossed_new_band(percentage):
                self._notify_observers(cat, current_spent, budget.limit, percentage)

    def _notify_observers(self, cat: Category, spent: float, limit: float, percentage: float):
        with self._lock:
            for obs in self.observers:
                obs.on_threshold_breached(cat, spent, limit, percentage)

    def get_category_summaries(self) -> Dict[Category, float]:
        summaries = {}
        with self._lock:
            for tx in self.transactions:
                summaries[tx.category] = summaries.get(tx.category, 0.0) + tx.amount
        return summaries
if __name__ == "__main__":
    service = ExpenseService()
    service.register_observer(UserAlertNotificationService())

    # Set monthly budgets
    service.set_budget(Category.FOOD, 100.0)
    service.set_budget(Category.TRAVEL, 150.0)

    print("--- Registering Transactions ---")
    service.add_transaction(12.50, "Starbucks Coffee")
    service.add_transaction(45.00, "Uber Premium")
    service.add_transaction(75.00, "Mcdonalds Family Meal") # Total food = 87.50 (warning expected)
    service.add_transaction(20.00, "Starbucks Snack")       # Total food = 107.50 (critical expected)

    service.add_transaction(5.00, "Starbucks Latte")        # Total food = 112.50 (already critical, no repeat alert)
    service.set_budget(Category.FOOD, 200.0)
    print(f"FOOD spent after limit change: {service.get_spent(Category.FOOD):.2f}")

    print("\\n--- Expense Summary breakdown ---")
    summary = service.get_category_summaries()
    for cat, total in summary.items():
        print(f"{cat.name}: \${total:.2f}")
`;

export const content: ProblemContent = {
  slug: "40-expense-tracker",
  quickCard: {
    kind: "lld",
    entities: [
      "ExpenseService",
      "Transaction",
      "Budget",
      "Category",
      "CategorizationStrategy",
      "MerchantKeywordStrategy",
      "BudgetObserver",
    ],
    patterns: [
      { pattern: "Strategy", where: "`CategorizationStrategy` lets a regex or model classifier replace `MerchantKeywordStrategy` without touching `ExpenseService`." },
      { pattern: "Observer", where: "`BudgetObserver` hears warnings at 85% and critical alerts at 100%, keeping alerting off the posting path." },
    ],
    keyIdea: "Each `Budget` keeps a running `spent` total that grows with every expense, so the budget check is O(1) instead of re-summing all transactions. Full aggregation runs only in `getCategorySummaries()` on demand.",
    hazard: "Parallel expenses in one category losing updates to `spent`. `Budget.addExpense()` adds under a `ReentrantLock` and returns the new total, and the percentage is computed from that returned value.",
    extensions: [
      "Chain regex and keyword strategies, falling back to `Category.OTHERS` when none match.",
      "Persist `alertedBand` so alerts do not repeat after a restart.",
      "Monthly rollover: key budgets by month so `spent` restarts when the month changes.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Users want budgets that reset every month. What do you change in this design?",
        answer: "Today Budget keeps one cumulative spent field and ExpenseService.budgets is keyed only by Category, so spending never restarts. I would key the map by Category plus a month value, and create the Budget lazily inside addTransaction from the transaction date. Old months stay readable for reports. The cost is more Budget objects and a decision about which month limit applies when no limit was set for the new month.",
        level: "senior",
      },
      {
        question: "Two threads push FOOD over 85 percent together. Who alerts, and how is it guarded?",
        answer: "Budget.crossedNewBand compares the new band with alertedBand under the same ReentrantLock and stores the higher value, so only the first thread to cross sees true and notifies. The other gets false even though its own percentage is also above 85. Later expenses in the same band stay quiet. The cost is that the percentage is computed outside the lock from the returned total, so a stale lower band is simply ignored rather than lowering alertedBand.",
        level: "senior",
      },
      {
        question: "Two threads post expenses for FOOD at the same moment. What is guarded and what is not?",
        answer: "Budget.addExpense adds under a ReentrantLock and returns the new total, so no update is lost and each caller computes its percentage from its own returned value. What is not guarded is the pair of steps in addTransaction. The transaction is appended to the CopyOnWriteArrayList before the budget changes, so getCategorySummaries can briefly disagree with the budget. Also getSpent reads the double without the lock, so it can be stale.",
        level: "senior",
      },
      {
        question: "setBudget lowers the FOOD limit below what is already spent. What alerts?",
        answer: "setBudget now calls putIfAbsent and, when a Budget exists, Budget.setLimit, so spent is kept and past FOOD transactions still count. setLimit also recomputes alertedBand from the new percentage under the lock, so the change itself fires nothing and the next expense only alerts if it reaches a higher band. If you want an immediate alert on a lowered limit, setLimit has to return whether the band rose, and the service notifies from that.",
        level: "staff",
      },
      {
        question: "How would this behave with 10 million transactions per user or many app servers?",
        answer: "getCategorySummaries scans the whole in-memory list on each call and the list is lost on restart. Many servers also each hold their own Budget, so the lock no longer protects the total. I would move transactions to a store with an index on category and month, and make the budget update an atomic increment in the database. Observers then run from an event after commit. Cost is network latency and eventual alert delivery.",
        level: "staff",
      },
      {
        question: "How do you test the 85 and 100 percent alerts deterministically?",
        answer: "Register a fake BudgetObserver that records calls, set FOOD to 100, and post fixed amounts through addTransaction so totals are exactly 87.5 then 107.5. Assert one warning then one critical call with the expected percentages. Use amounts that are binary friendly, because Budget uses double and values like 0.1 can drift. For the race, run two threads with a latch and assert the final spent equals the sum of all amounts.",
        level: "senior",
      },
      {
        question: "Why is categorization a Strategy and not a switch on merchant inside addTransaction?",
        answer: "A switch would hard code the rules into ExpenseService, so every new rule means editing the posting path and its tests. With CategorizationStrategy and setCategorizationStrategy, a regex or learned classifier replaces MerchantKeywordStrategy without touching the service. One caveat is that MerchantKeywordStrategy returns the first keyword hit from a map, so overlap such as a merchant containing two keywords depends on map order. A chained strategy with explicit priority would fix it.",
        level: "senior",
      },
    ],
  },
  title: "Expense Tracker",
  order: 40,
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
              <li><strong>Categorized Expense Records</strong>: Create transaction logs supporting metadata details like amount, merchant info, and target date.</li>
              <li><strong>Dynamic Category Assignment Rules</strong>: Auto-categorize entries by matching merchant keywords. A transaction also exposes a category setter for manual overrides, though the service does not wrap it.</li>
              <li><strong>Monthly Budget Alarms</strong>: Monitor the running spend per category and trigger warning and critical alarms as it nears and passes the budget limit, using the <em>Observer Pattern</em>. The blueprint keeps one running total per budget and leaves monthly rollover as an extension.</li>
              <li><strong>Expense Aggregators</strong>: Aggregate the transaction list into a per-category total on demand.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-World Bank Integration</strong>: Bypasses live bank API scrapers or OCR processing for physical receipts.</li>
              <li><strong>No Multi-User Split Accounting</strong>: Excludes complex multi-user bill splitting or debt settlement pools (handled in Splitwise).</li>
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
          <p>The service tracks transactions, holds a budget per category, delegates auto-categorization to a strategy, and notifies budget observers when spending crosses a threshold. Each budget keeps its own running total under a lock. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Expense Tracker  ·  UML Class Diagram
========================================================================================================

                               ┌─────────────────────────────────────────────────────────────────────────┐
                               │                             ExpenseService                              │
                               ├─────────────────────────────────────────────────────────────────────────┤
                               │ - transactions: List<Transaction>                                       │
                               │ - budgets: Map<Category, Budget>                                        │
                               │ - observers: List<BudgetObserver>                                       │
                               │ - categorizationStrategy: CategorizationStrategy                        │
                               ├─────────────────────────────────────────────────────────────────────────┤
                               │ + addTransaction(amount, merchant): void  «AHA categorize + threshold»  │
                               │ + setBudget(cat, limit): void                                           │
                               │ + getCategorySummaries(): Map<Category, Double>                         │
                               └────────────────────────────────────┬────────────────────────────────────┘
                                                                    │
               ┌─────────────────────────────────┬──────────────────┴───────────────────┬───────────────────────────────────────────────┐
               │ tracks                          │ enforces                             │ categorizes-via                               │ alerts
               ▼                                 ▼                                      ▼                                               ▼
  ┌─────────────────────────┐    ┌───────────────────────────────┐    ┌───────────────────────────────────┐    ┌────────────────────────────────────────────────┐
  │       Transaction       │    │            Budget             │    │            «interface»            │    │                  «interface»                   │
  ├─────────────────────────┤    ├───────────────────────────────┤    │      CategorizationStrategy       │    │                 BudgetObserver                 │
  │ - id, merchant: String  │    │ - category: Category          │    ├───────────────────────────────────┤    ├────────────────────────────────────────────────┤
  │ - amount: double        │    │ - limit, spent: double        │    │ + categorize(merchant): Category  │    │ + onThresholdBreached(cat, spent, limit, pct)  │
  │ - date: Date            │    │ - alertedBand: int, lock      │    └─────────────────△─────────────────┘    └────────────────────────△───────────────────────┘
  │ - category: Category    │    ├───────────────────────────────┤                      ┊                                               ┊
  └─────────────────────────┘    │ + addExpense(amount): double  │
                                 │ + setLimit, crossedNewBand    │                      ┊                                               ┊
                                 └───────────────────────────────┘                      ┊                                               ┊
                                                                             implements ┊                                    implements ┊
                                                                                        ┊                                               ┊
                                                                                        ┊                                               ┊
                                                                     ┌──────────────────┴─────────────────┐             ┌───────────────┴──────────────┐
                                                                     │      MerchantKeywordStrategy       │             │ UserAlertNotificationService │
                                                                     ├────────────────────────────────────┤             ├──────────────────────────────┤
                                                                     │ - keywords: Map<String, Category>  │             │ + onThresholdBreached(..)    │
                                                                     ├────────────────────────────────────┤             └──────────────────────────────┘
                                                                     │ + categorize(merchant)             │
                                                                     └────────────────────────────────────┘

  AHA: addTransaction() categorizes via the strategy, then checks an O(1) running total
  per Budget and alerts observers once each time the budget enters the 85% (warning) or 100% (critical) band.

  Legend:   ◆── owns    ──▶ tracks/enforces/alerts    △── implements interface
`} />
          <ul>
            <li><strong>Pluggable categorization</strong>: <code>CategorizationStrategy</code> lets merchant-keyword or future ML taggers slot in without touching the service.</li>
            <li><strong>Per-category budgets</strong>: <code>Budget</code> pairs a limit with a locked running total, so threshold checks stay accurate under concurrency.</li>
            <li><strong>Threshold alerts</strong>: <code>BudgetObserver</code> receives warning and critical events, decoupling alerting from the posting path.</li>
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
          <p>Two patterns carry the design, and both are visible in the blueprint classes.</p>
          <ul>
            <li><strong>Strategy Pattern (Auto-Categorization)</strong>: <code>CategorizationStrategy</code> hides the classification rule behind one method, and <code>ExpenseService</code> holds it through <code>setCategorizationStrategy</code>. A regex or model classifier can replace <code>MerchantKeywordStrategy</code> without changing the service, which satisfies the Open-Closed Principle.</li>
            <li><strong>Observer Pattern (Budget Warnings)</strong>: <code>BudgetObserver</code> implementations register on the service and are called once when a budget first reaches 85 percent and once more when it reaches 100 percent. The service never depends on how alerts are delivered, so telemetry or email observers can be added without editing it.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Keyword Categorization & Threshold Aggregation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An expense tracker looks simple, but two pieces of logic give it its value: turning a raw merchant string into a category, and rolling running totals up against budgets to fire alerts at the right moment.</p>
          <h3>Merchant To Category</h3>
          <p>Classification is a strategy so the rule set can evolve. The default keyword strategy lowercases the merchant string and scans a keyword-to-category map, returning the first match and falling back to an others bucket. Because this is behind an interface, a smarter classifier, say a regex or model-based one, can replace it without changing a line of the service. The aha moment is that auto-categorization should never be hard-coded into the transaction flow. It is a policy that belongs in its own swappable unit.</p>
          <h3>Incremental Totals Beat Re-summing</h3>
          <p>A naive tracker would re-sum every transaction in a category to check a budget on each new expense, which is O(n) per insert. Instead each budget keeps a running spent total that is incremented under its own lock as transactions land, making the budget check O(1). The percentage of limit is computed from that running total. Each budget also remembers the highest band it has alerted, none, warning from eighty-five percent or critical from one hundred percent. Observers are notified only when an expense moves the budget into a higher band, so later expenses in the same band stay quiet. Changing the limit keeps the spent total and re-bases the stored band.</p>
          <ol>
            <li>Auto-categorize the merchant through the strategy.</li>
            <li>Append the transaction and add its amount to the category budget&rsquo;s running total, if a budget exists.</li>
            <li>Compute the percentage of the limit consumed from the total returned by the budget.</li>
            <li>Notify observers only when the percentage enters a higher band than the last alert, 85 for a warning and 100 for critical.</li>
          </ol>
          <p>Category summaries for reporting are the one place a full aggregation runs, folding all transactions into a per-category map on demand, which keeps the write path fast and the read path flexible. Budgets here are cumulative and have no month key.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Transaction Posting & Budget Review</h3>
          <ol>
            <li>Buyer registers new expense: <code>addTransaction(amount, merchant)</code>.</li>
            <li>Pass transaction details through pluggable category strategies to auto-classify categories.</li>
            <li>Append the transaction to the in-memory list.</li>
            <li>Query budget monitors for the assigned category:
              <ol type="a">
                <li>If a budget exists, add the amount to its spent total.</li>
                <li>Compare totals. If the percentage moves the budget into a new band, notify registered observers once, with critical severity from 100.</li>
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
          <p>Several threads can post expenses at once, so the shared list and the per-category totals both need protection.</p>
          <ul>
            <li><strong>Transaction list</strong>: Java stores transactions in a <code>CopyOnWriteArrayList</code> and budgets in a <code>ConcurrentHashMap</code>, so readers never block writers. Python guards its list with a service lock, and TypeScript runs on a single thread.</li>
            <li><strong>Budget totals</strong>: <code>Budget.addExpense</code> adds under its own lock (a <code>ReentrantLock</code> in Java, a <code>threading.Lock</code> in Python) and returns the new total. The percentage uses that returned value, so two parallel expenses cannot both read a stale total.</li>
            <li><strong>Known limitation</strong>: Appending the transaction and updating the budget are two separate steps, so a summary read between them can briefly disagree with the budget. Two threads that cross a threshold together may also both alert.</li>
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
          <p>Clean reference designs demonstrating strategy-based categorization and threshold-driven budget alarms in Java, TypeScript, and Python.</p>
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
          <p>An expense tracker is a fintech aggregation system with swappable classification and threshold events, so it connects to other fintech and strategy-driven designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> is the multi-user accounting cousin referenced in the out-of-scope notes.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> shares the transaction-ledger fintech domain.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management</Link> is another commerce domain built on pluggable rules.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the auto-categorization algorithm.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> fires budget warning and critical alerts.</li>
          </ul>
        </div>
      ),
    },
  ],
};
