import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Splitwise";
export const summary = "Design an expense-splitting app where users can add shared expenses, track who owes whom, and settle debts with minimum cash-flow transactions.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Min-Cash Flow, Graph Modeling";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

class User {
    private final String id;
    private final String name;
    private final String email;

    public User(String id, String name, String email) {
        this.id = Objects.requireNonNull(id);
        this.name = Objects.requireNonNull(name);
        this.email = Objects.requireNonNull(email);
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getEmail() { return email; }
}

enum SplitType { EQUAL, EXACT, PERCENT }

abstract class Split {
    private final User user;
    protected double amount;

    public Split(User user) {
        this.user = Objects.requireNonNull(user);
    }

    public User getUser() { return user; }
    public double getAmount() { return amount; }
    public void setAmount(double amount) { this.amount = amount; }
}

class EqualSplit extends Split {
    public EqualSplit(User user) { super(user); }
}

class ExactSplit extends Split {
    public ExactSplit(User user, double amount) {
        super(user);
        this.amount = amount;
    }
}

class PercentSplit extends Split {
    private final double percent;

    public PercentSplit(User user, double percent) {
        super(user);
        this.percent = percent;
    }

    public double getPercent() { return percent; }
}

interface ExpenseSplitStrategy {
    void calculateAndValidate(List<Split> splits, double totalAmount);
}

class EqualSplitStrategy implements ExpenseSplitStrategy {
    @Override
    public void calculateAndValidate(List<Split> splits, double totalAmount) {
        int n = splits.size();
        if (n == 0) throw new IllegalArgumentException("Splits list cannot be empty.");

        double share = Math.floor((totalAmount / n) * 100.0) / 100.0;
        double totalCalculated = 0.0;
        for (Split split : splits) {
            split.setAmount(share);
            totalCalculated += share;
        }

        // Precision Rounding Protection
        double difference = totalAmount - totalCalculated;
        if (Math.abs(difference) > 0.001) {
            double adjustment = Math.round(difference * 100.0) / 100.0;
            splits.get(0).setAmount(splits.get(0).getAmount() + adjustment);
        }
    }
}

class ExactSplitStrategy implements ExpenseSplitStrategy {
    @Override
    public void calculateAndValidate(List<Split> splits, double totalAmount) {
        double totalSplitAmount = 0.0;
        for (Split split : splits) {
            totalSplitAmount += split.getAmount();
        }
        if (Math.abs(totalSplitAmount - totalAmount) > 0.01) {
            throw new IllegalArgumentException("Sum of exact splits (" + totalSplitAmount + ") must equal total amount (" + totalAmount + ").");
        }
    }
}

class PercentSplitStrategy implements ExpenseSplitStrategy {
    @Override
    public void calculateAndValidate(List<Split> splits, double totalAmount) {
        double totalPercent = 0.0;
        for (Split split : splits) {
            if (!(split instanceof PercentSplit)) {
                throw new IllegalArgumentException("Split must be of type PercentSplit");
            }
            totalPercent += ((PercentSplit) split).getPercent();
        }
        if (Math.abs(totalPercent - 100.0) > 0.01) {
            throw new IllegalArgumentException("Total percentage must equal 100%. Got: " + totalPercent);
        }

        double totalCalculated = 0.0;
        for (Split split : splits) {
            PercentSplit percentSplit = (PercentSplit) split;
            double share = Math.floor((totalAmount * percentSplit.getPercent() / 100.0) * 100.0) / 100.0;
            split.setAmount(share);
            totalCalculated += share;
        }

        // Precision Rounding Protection
        double difference = totalAmount - totalCalculated;
        if (Math.abs(difference) > 0.001) {
            double adjustment = Math.round(difference * 100.0) / 100.0;
            splits.get(0).setAmount(splits.get(0).getAmount() + adjustment);
        }
    }
}

class ExpenseSplitStrategyFactory {
    private static final Map<SplitType, ExpenseSplitStrategy> strategies = new HashMap<>();

    static {
        strategies.put(SplitType.EQUAL, new EqualSplitStrategy());
        strategies.put(SplitType.EXACT, new ExactSplitStrategy());
        strategies.put(SplitType.PERCENT, new PercentSplitStrategy());
    }

    public static ExpenseSplitStrategy getStrategy(SplitType type) {
        ExpenseSplitStrategy strategy = strategies.get(type);
        if (strategy == null) {
            throw new IllegalArgumentException("Invalid split type: " + type);
        }
        return strategy;
    }
}

class Expense {
    private final String id;
    private final String description;
    private final double amount;
    private final User paidBy;
    private final List<Split> splits;
    private final SplitType splitType;

    public Expense(String id, String description, double amount, User paidBy, List<Split> splits, SplitType splitType) {
        this.id = Objects.requireNonNull(id);
        this.description = Objects.requireNonNull(description);
        this.amount = amount;
        this.paidBy = Objects.requireNonNull(paidBy);
        this.splits = Objects.requireNonNull(splits);
        this.splitType = Objects.requireNonNull(splitType);
    }

    public String getId() { return id; }
    public String getDescription() { return description; }
    public double getAmount() { return amount; }
    public User getPaidBy() { return paidBy; }
    public List<Split> getSplits() { return splits; }
    public SplitType getSplitType() { return splitType; }
}

class SplitwiseService {
    private final Map<String, User> users = new ConcurrentHashMap<>();
    private final Map<String, Map<String, Double>> balanceSheet = new ConcurrentHashMap<>();
    private final List<Expense> expenses = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public void registerUser(User user) {
        users.put(user.getId(), user);
    }

    public User getUser(String id) {
        return users.get(id);
    }

    public void addExpense(String description, double amount, String paidById, List<Split> splits, SplitType splitType) {
        User paidBy = users.get(paidById);
        if (paidBy == null) {
            throw new IllegalArgumentException("User not registered: " + paidById);
        }

        // Resolve split strategy and calculate exact share values
        ExpenseSplitStrategy strategy = ExpenseSplitStrategyFactory.getStrategy(splitType);
        strategy.calculateAndValidate(splits, amount);

        lock.lock();
        try {
            String expenseId = "EXP-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
            Expense expense = new Expense(expenseId, description, amount, paidBy, splits, splitType);
            expenses.add(expense);

            for (Split split : splits) {
                String oweUserId = split.getUser().getId();
                if (oweUserId.equals(paidById)) continue;

                double shareAmount = split.getAmount();

                // paidBy lent shareAmount to oweUserId
                updateBalance(paidById, oweUserId, shareAmount);
                updateBalance(oweUserId, paidById, -shareAmount);
            }
            System.out.println("[Splitwise] Added expense: '" + description + "' of $" + amount + " paid by " + paidBy.getName());
        } finally {
            lock.unlock();
        }
    }

    private void updateBalance(String userA, String userB, double amount) {
        balanceSheet.computeIfAbsent(userA, k -> new ConcurrentHashMap<>());
        Map<String, Double> balances = balanceSheet.get(userA);
        balances.put(userB, balances.getOrDefault(userB, 0.0) + amount);
    }

    // The debtor pays the creditor, so the debtor's negative position and the creditor's positive one both move toward zero.
    private void recordSettlement(String debtorId, String creditorId, double amount) {
        updateBalance(creditorId, debtorId, -amount);
        updateBalance(debtorId, creditorId, amount);
    }

    public List<String> settleUp() {
        lock.lock();
        try {
            Map<String, Double> netBalances = new HashMap<>();

            // Aggregate global net positions
            for (String userA : balanceSheet.keySet()) {
                for (Map.Entry<String, Double> entry : balanceSheet.get(userA).entrySet()) {
                    netBalances.put(userA, netBalances.getOrDefault(userA, 0.0) + entry.getValue());
                }
            }

            // Max Heap for Creditors, Min Heap for Debtors
            PriorityQueue<Map.Entry<String, Double>> debtors = new PriorityQueue<>(
                Comparator.comparingDouble(Map.Entry::getValue)
            );
            PriorityQueue<Map.Entry<String, Double>> creditors = new PriorityQueue<>(
                (a, b) -> Double.compare(b.getValue(), a.getValue())
            );

            for (Map.Entry<String, Double> entry : netBalances.entrySet()) {
                double val = entry.getValue();
                if (val < -0.01) {
                    debtors.add(new AbstractMap.SimpleEntry<>(entry.getKey(), val));
                } else if (val > 0.01) {
                    creditors.add(new AbstractMap.SimpleEntry<>(entry.getKey(), val));
                }
            }

            List<String> transactions = new ArrayList<>();
            while (!debtors.isEmpty() && !creditors.isEmpty()) {
                Map.Entry<String, Double> debtor = debtors.poll();
                Map.Entry<String, Double> creditor = creditors.poll();

                double debtAmount = -debtor.getValue();
                double creditAmount = creditor.getValue();
                double settledValue = Math.min(debtAmount, creditAmount);

                User debtorUser = users.get(debtor.getKey());
                User creditorUser = users.get(creditor.getKey());

                transactions.add(debtorUser.getName() + " pays " + creditorUser.getName() + " $" + String.format("%.2f", settledValue));
                recordSettlement(debtor.getKey(), creditor.getKey(), settledValue);

                double remainingDebtor = debtor.getValue() + settledValue;
                double remainingCreditor = creditor.getValue() - settledValue;

                if (remainingDebtor < -0.01) {
                    debtor.setValue(remainingDebtor);
                    debtors.add(debtor);
                }
                if (remainingCreditor > 0.01) {
                    creditor.setValue(remainingCreditor);
                    creditors.add(creditor);
                }
            }
            return transactions;
        } finally {
            lock.unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        SplitwiseService service = new SplitwiseService();

        User alice = new User("U1", "Alice", "alice@example.com");
        User bob = new User("U2", "Bob", "bob@example.com");
        User charlie = new User("U3", "Charlie", "charlie@example.com");
        User david = new User("U4", "David", "david@example.com");

        service.registerUser(alice);
        service.registerUser(bob);
        service.registerUser(charlie);
        service.registerUser(david);

        System.out.println("--- Registering expenses ---");

        // 1. Alice paid $100 for Equal split among Alice, Bob, Charlie, David
        List<Split> splits1 = Arrays.asList(
            new EqualSplit(alice),
            new EqualSplit(bob),
            new EqualSplit(charlie),
            new EqualSplit(david)
        );
        service.addExpense("Dinner", 100.00, "U1", splits1, SplitType.EQUAL);

        // 2. Bob paid $50 for Exact split: Charlie owes $10, David owes $40
        List<Split> splits2 = Arrays.asList(
            new ExactSplit(charlie, 10.00),
            new ExactSplit(david, 40.00)
        );
        service.addExpense("Cab ride", 50.00, "U2", splits2, SplitType.EXACT);

        // 3. Charlie paid $120.00 for Percentage split: Alice (20%), Bob (30%), Charlie (50%)
        List<Split> splits3 = Arrays.asList(
            new PercentSplit(alice, 20.0),
            new PercentSplit(bob, 30.0),
            new PercentSplit(charlie, 50.0)
        );
        service.addExpense("Groceries", 120.00, "U3", splits3, SplitType.PERCENT);

        System.out.println("\\n--- Calculating Debt Simplification (Min Cash Flow) ---");
        List<String> plans = service.settleUp();
        for (String plan : plans) {
            System.out.println("  -> " + plan);
        }
        System.out.println("Open transfers after settling: " + service.settleUp().size());

        System.out.println("\\n--- Simulating Concurrent Expense Additions ---");
        ExecutorService executor = Executors.newFixedThreadPool(3);
        Runnable t1 = () -> service.addExpense("Coffee", 15.00, "U1", Arrays.asList(new EqualSplit(alice), new EqualSplit(bob)), SplitType.EQUAL);
        Runnable t2 = () -> service.addExpense("Snacks", 25.00, "U2", Arrays.asList(new EqualSplit(bob), new EqualSplit(charlie)), SplitType.EQUAL);

        executor.submit(t1);
        executor.submit(t2);
        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("\\n--- New Debt Plan After Concurrency ---");
        plans = service.settleUp();
        for (String plan : plans) {
            System.out.println("  -> " + plan);
        }
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class User {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly email: string
  ) {}
}

export enum SplitType { EQUAL, EXACT, PERCENT }

export abstract class Split {
  public amount: number = 0;
  constructor(public readonly user: User) {}
}

export class EqualSplit extends Split {}

export class ExactSplit extends Split {
  constructor(user: User, amount: number) {
    super(user);
    this.amount = amount;
  }
}

export class PercentSplit extends Split {
  constructor(user: User, public readonly percent: number) {
    super(user);
  }
}

interface ExpenseSplitStrategy {
  calculateAndValidate(splits: Split[], totalAmount: number): void;
}

class EqualSplitStrategy implements ExpenseSplitStrategy {
  public calculateAndValidate(splits: Split[], totalAmount: number): void {
    const n = splits.length;
    if (n === 0) throw new Error("Splits list cannot be empty.");

    const share = Math.floor((totalAmount / n) * 100) / 100;
    let totalCalculated = 0;

    for (const split of splits) {
      split.amount = share;
      totalCalculated += share;
    }

    // Precision Rounding Protection
    const difference = totalAmount - totalCalculated;
    if (Math.abs(difference) > 0.001) {
      const adjustment = Math.round(difference * 100) / 100;
      splits[0].amount = Math.round((splits[0].amount + adjustment) * 100) / 100;
    }
  }
}

class ExactSplitStrategy implements ExpenseSplitStrategy {
  public calculateAndValidate(splits: Split[], totalAmount: number): void {
    const totalSplitAmount = splits.reduce((sum, s) => sum + s.amount, 0);
    if (Math.abs(totalSplitAmount - totalAmount) > 0.01) {
      throw new Error("Sum of exact splits (" + totalSplitAmount + ") must equal total amount (" + totalAmount + ")");
    }
  }
}

class PercentSplitStrategy implements ExpenseSplitStrategy {
  public calculateAndValidate(splits: Split[], totalAmount: number): void {
    let totalPercent = 0;
    for (const split of splits) {
      if (!(split instanceof PercentSplit)) {
        throw new Error("Split must be of type PercentSplit");
      }
      totalPercent += split.percent;
    }

    if (Math.abs(totalPercent - 100) > 0.01) {
      throw new Error("Total percentage must equal 100%. Got: " + totalPercent);
    }

    let totalCalculated = 0;
    for (const split of splits) {
      const percentSplit = split as PercentSplit;
      const share = Math.floor((totalAmount * percentSplit.percent / 100) * 100) / 100;
      split.amount = share;
      totalCalculated += share;
    }

    // Precision Rounding Protection
    const difference = totalAmount - totalCalculated;
    if (Math.abs(difference) > 0.001) {
      const adjustment = Math.round(difference * 100) / 100;
      splits[0].amount = Math.round((splits[0].amount + adjustment) * 100) / 100;
    }
  }
}

class ExpenseSplitStrategyFactory {
  private static readonly strategies = new Map<SplitType, ExpenseSplitStrategy>([
    [SplitType.EQUAL, new EqualSplitStrategy()],
    [SplitType.EXACT, new ExactSplitStrategy()],
    [SplitType.PERCENT, new PercentSplitStrategy()]
  ]);

  public static getStrategy(type: SplitType): ExpenseSplitStrategy {
    const strategy = this.strategies.get(type);
    if (!strategy) throw new Error("Invalid split type: " + type);
    return strategy;
  }
}

export class Expense {
  constructor(
    public readonly id: string,
    public readonly description: string,
    public readonly amount: number,
    public readonly paidBy: User,
    public readonly splits: Split[],
    public readonly splitType: SplitType
  ) {}
}

class Mutex {
  private tail: Promise<void> = Promise.resolve();

  public lock(): Promise<() => void> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => released);
    return previous.then(() => release);
  }
}

export class SplitwiseService {
  private readonly users = new Map<string, User>();
  private readonly balanceSheet = new Map<string, Map<string, number>>();
  private readonly expenses: Expense[] = [];
  private readonly mutex = new Mutex();

  public registerUser(user: User): void {
    this.users.set(user.id, user);
  }

  public async addExpense(
    description: string,
    amount: number,
    paidById: string,
    splits: Split[],
    splitType: SplitType
  ): Promise<void> {
    const paidBy = this.users.get(paidById);
    if (!paidBy) throw new Error("User not registered: " + paidById);

    // Dynamic split allocation
    const strategy = ExpenseSplitStrategyFactory.getStrategy(splitType);
    strategy.calculateAndValidate(splits, amount);

    const unlock = await this.mutex.lock();
    try {
      const expenseId = "EXP-" + Math.random().toString(36).substring(2, 10).toUpperCase();
      const expense = new Expense(expenseId, description, amount, paidBy, splits, splitType);
      this.expenses.push(expense);

      for (const split of splits) {
        const oweUserId = split.user.id;
        if (oweUserId === paidById) continue;

        const shareAmount = split.amount;
        this.updateBalance(paidById, oweUserId, shareAmount);
        this.updateBalance(oweUserId, paidById, -shareAmount);
      }
      console.log("[Splitwise] Added expense: '" + description + "' of $" + amount.toFixed(2) + " paid by " + paidBy.name);
    } finally {
      unlock();
    }
  }

  private updateBalance(userA: string, userB: string, amount: number): void {
    if (!this.balanceSheet.has(userA)) {
      this.balanceSheet.set(userA, new Map());
    }
    const balances = this.balanceSheet.get(userA)!;
    balances.set(userB, (balances.get(userB) ?? 0) + amount);
  }

  // The debtor pays the creditor, so the debtor's negative position and the creditor's positive one both move toward zero.
  private recordSettlement(debtorId: string, creditorId: string, amount: number): void {
    this.updateBalance(creditorId, debtorId, -amount);
    this.updateBalance(debtorId, creditorId, amount);
  }

  public async settleUp(): Promise<string[]> {
    const unlock = await this.mutex.lock();
    try {
      const netBalances = new Map<string, number>();

      for (const [userA, balances] of this.balanceSheet.entries()) {
        for (const amt of balances.values()) {
          netBalances.set(userA, (netBalances.get(userA) ?? 0) + amt);
        }
      }

      const debtors: { id: string; balance: number }[] = [];
      const creditors: { id: string; balance: number }[] = [];

      for (const [userId, bal] of netBalances.entries()) {
        if (bal < -0.01) {
          debtors.push({ id: userId, balance: bal });
        } else if (bal > 0.01) {
          creditors.push({ id: userId, balance: bal });
        }
      }

      debtors.sort((a, b) => a.balance - b.balance);
      creditors.sort((a, b) => b.balance - a.balance);

      const transactions: string[] = [];
      let i = 0, j = 0;

      while (i < debtors.length && j < creditors.length) {
        const d = debtors[i];
        const c = creditors[j];

        const settled = Math.min(-d.balance, c.balance);
        const debtorUser = this.users.get(d.id)!;
        const creditorUser = this.users.get(c.id)!;

        transactions.push(debtorUser.name + " pays " + creditorUser.name + " $" + settled.toFixed(2));
        this.recordSettlement(d.id, c.id, settled);

        d.balance += settled;
        c.balance -= settled;

        if (Math.abs(d.balance) < 0.01) i++;
        if (Math.abs(c.balance) < 0.01) j++;
      }
      return transactions;
    } finally {
      unlock();
    }
  }
}

// Driver Demonstration
export async function runDriver(): Promise<void> {
  const service = new SplitwiseService();

  const alice = new User("U1", "Alice", "alice@example.com");
  const bob = new User("U2", "Bob", "bob@example.com");
  const charlie = new User("U3", "Charlie", "charlie@example.com");
  const david = new User("U4", "David", "david@example.com");

  service.registerUser(alice);
  service.registerUser(bob);
  service.registerUser(charlie);
  service.registerUser(david);

  console.log("--- Registering Expenses ---");
  await service.addExpense("Dinner", 100, "U1", [
    new EqualSplit(alice),
    new EqualSplit(bob),
    new EqualSplit(charlie),
    new EqualSplit(david)
  ], SplitType.EQUAL);

  await service.addExpense("Cab ride", 50, "U2", [
    new ExactSplit(charlie, 10),
    new ExactSplit(david, 40)
  ], SplitType.EXACT);

  await service.addExpense("Groceries", 120, "U3", [
    new PercentSplit(alice, 20),
    new PercentSplit(bob, 30),
    new PercentSplit(charlie, 50)
  ], SplitType.PERCENT);

  console.log("\\n--- Calculating Debt Simplification (Min Cash Flow) ---");
  const plans = await service.settleUp();
  for (const plan of plans) {
    console.log("  -> " + plan);
  }
  console.log("Open transfers after settling: " + (await service.settleUp()).length);

  console.log("\\n--- Simulating Parallel Expense Additions ---");
  await Promise.all([
    service.addExpense("Coffee", 15, "U1", [new EqualSplit(alice), new EqualSplit(bob)], SplitType.EQUAL),
    service.addExpense("Snacks", 25, "U2", [new EqualSplit(bob), new EqualSplit(charlie)], SplitType.EQUAL)
  ]);

  console.log("\\n--- New Debt Plan After Parallel Actions ---");
  const newPlans = await service.settleUp();
  for (const plan of newPlans) {
    console.log("  -> " + plan);
  }
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
import uuid
from abc import ABC, abstractmethod
from typing import List, Dict, Optional

class User:
    def __init__(self, user_id: str, name: str, email: str):
        self.id = user_id
        self.name = name
        self.email = email

class Split(ABC):
    def __init__(self, user: User):
        self.user = user
        self.amount = 0.0

class EqualSplit(Split):
    pass

class ExactSplit(Split):
    def __init__(self, user: User, amount: float):
        super().__init__(user)
        self.amount = amount

class PercentSplit(Split):
    def __init__(self, user: User, percent: float):
        super().__init__(user)
        self.percent = percent

class ExpenseSplitStrategy(ABC):
    @abstractmethod
    def calculate_and_validate(self, splits: List[Split], total_amount: float) -> None:
        pass

class EqualSplitStrategy(ExpenseSplitStrategy):
    def calculate_and_validate(self, splits: List[Split], total_amount: float) -> None:
        n = len(splits)
        if n == 0:
            raise ValueError("Splits list cannot be empty.")
        
        share = float(int((total_amount / n) * 100)) / 100.0
        total_calculated = 0.0
        for s in splits:
            s.amount = share
            total_calculated += share
            
        difference = total_amount - total_calculated
        if abs(difference) > 0.001:
            adjustment = round(difference, 2)
            splits[0].amount = round(splits[0].amount + adjustment, 2)

class ExactSplitStrategy(ExpenseSplitStrategy):
    def calculate_and_validate(self, splits: List[Split], total_amount: float) -> None:
        total_split_amount = sum(s.amount for s in splits)
        if abs(total_split_amount - total_amount) > 0.01:
            raise ValueError(f"Sum of exact splits ({total_split_amount}) must equal total amount ({total_amount})")

class PercentSplitStrategy(ExpenseSplitStrategy):
    def calculate_and_validate(self, splits: List[Split], total_amount: float) -> None:
        total_percent = 0.0
        for s in splits:
            if not isinstance(s, PercentSplit):
                raise ValueError("Split must be of type PercentSplit")
            total_percent += s.percent
            
        if abs(total_percent - 100.0) > 0.01:
            raise ValueError(f"Total percentage must equal 100%. Got: {total_percent}")
            
        total_calculated = 0.0
        for s in splits:
            share = float(int((total_amount * s.percent / 100.0) * 100)) / 100.0
            s.amount = share
            total_calculated += share
            
        difference = total_amount - total_calculated
        if abs(difference) > 0.001:
            adjustment = round(difference, 2)
            splits[0].amount = round(splits[0].amount + adjustment, 2)

class ExpenseSplitStrategyFactory:
    _strategies = {
        "EQUAL": EqualSplitStrategy(),
        "EXACT": ExactSplitStrategy(),
        "PERCENT": PercentSplitStrategy()
    }
    
    @classmethod
    def get_strategy(cls, split_type: str) -> ExpenseSplitStrategy:
        strategy = cls._strategies.get(split_type.upper())
        if not strategy:
            raise ValueError(f"Invalid split type: {split_type}")
        return strategy

class Expense:
    def __init__(self, expense_id: str, description: str, amount: float, paid_by: User, splits: List[Split], split_type: str):
        self.id = expense_id
        self.description = description
        self.amount = amount
        self.paid_by = paid_by
        self.splits = splits
        self.split_type = split_type

class SplitwiseService:
    def __init__(self):
        self.users: Dict[str, User] = {}
        self.balance_sheet: Dict[str, Dict[str, float]] = {}
        self.expenses: List[Expense] = []
        self._lock = threading.Lock()

    def register_user(self, user: User):
        self.users[user.id] = user

    def add_expense(self, description: str, amount: float, paid_by_id: str, splits: List[Split], split_type: str):
        paid_by = self.users.get(paid_by_id)
        if not paid_by:
            raise ValueError(f"User not registered: {paid_by_id}")
            
        strategy = ExpenseSplitStrategyFactory.get_strategy(split_type)
        strategy.calculate_and_validate(splits, amount)
        
        with self._lock:
            expense_id = f"EXP-{uuid.uuid4().hex[:8].upper()}"
            expense = Expense(expense_id, description, amount, paid_by, splits, split_type)
            self.expenses.append(expense)
            
            for s in splits:
                owe_user_id = s.user.id
                if owe_user_id == paid_by_id:
                    continue
                
                share_amount = s.amount
                self._update_balance(paid_by_id, owe_user_id, share_amount)
                self._update_balance(owe_user_id, paid_by_id, -share_amount)
            print(f"[Splitwise] Added expense: '{description}' of \\\${amount:.2f} paid by {paid_by.name}")

    def _update_balance(self, user_a: str, user_b: str, amount: float):
        if user_a not in self.balance_sheet:
            self.balance_sheet[user_a] = {}
        self.balance_sheet[user_a][user_b] = self.balance_sheet[user_a].get(user_b, 0.0) + amount

    def _record_settlement(self, debtor_id: str, creditor_id: str, amount: float):
        # The debtor pays the creditor, so the debtor's negative position and the creditor's positive one both move toward zero.
        self._update_balance(creditor_id, debtor_id, -amount)
        self._update_balance(debtor_id, creditor_id, amount)

    def settle_up(self) -> List[str]:
        with self._lock:
            net_balances: Dict[str, float] = {}
            for user_a, balances in self.balance_sheet.items():
                for amt in balances.values():
                    net_balances[user_a] = net_balances.get(user_a, 0.0) + amt
                    
            debtors = []
            creditors = []
            for user_id, bal in net_balances.items():
                if bal < -0.01:
                    debtors.append([user_id, bal])
                elif bal > 0.01:
                    creditors.append([user_id, bal])
                    
            debtors.sort(key=lambda x: x[1])
            creditors.sort(key=lambda x: x[1], reverse=True)
            
            transactions = []
            i, j = 0, 0
            while i < len(debtors) and j < len(creditors):
                debtor = debtors[i]
                creditor = creditors[j]
                
                settled_value = min(-debtor[1], creditor[1])
                debtor_user = self.users.get(debtor[0])
                creditor_user = self.users.get(creditor[0])
                
                transactions.append(f"{debtor_user.name} pays {creditor_user.name} \\\${settled_value:.2f}")
                self._record_settlement(debtor[0], creditor[0], settled_value)
                
                debtor[1] += settled_value
                creditor[1] -= settled_value
                
                if abs(debtor[1]) < 0.01:
                    i += 1
                if abs(creditor[1]) < 0.01:
                    j += 1
            return transactions

if __name__ == "__main__":
    import time
    service = SplitwiseService()
    
    alice = User("U1", "Alice", "alice@example.com")
    bob = User("U2", "Bob", "bob@example.com")
    charlie = User("U3", "Charlie", "charlie@example.com")
    david = User("U4", "David", "david@example.com")
    
    service.register_user(alice)
    service.register_user(bob)
    service.register_user(charlie)
    service.register_user(david)
    
    print("--- Registering Expenses ---")
    service.add_expense("Dinner", 100.0, "U1", [
        EqualSplit(alice),
        EqualSplit(bob),
        EqualSplit(charlie),
        EqualSplit(david)
    ], "EQUAL")
    
    service.add_expense("Cab ride", 50.0, "U2", [
        ExactSplit(charlie, 10.0),
        ExactSplit(david, 40.0)
    ], "EXACT")
    
    service.add_expense("Groceries", 120.0, "U3", [
        PercentSplit(alice, 20.0),
        PercentSplit(bob, 30.0),
        PercentSplit(charlie, 50.0)
    ], "PERCENT")
    
    print("\\n--- Calculating Debt Simplification (Min Cash Flow) ---")
    plans = service.settle_up()
    for plan in plans:
        print(f"  -> {plan}")
    print(f"Open transfers after settling: {len(service.settle_up())}")
        
    print("\\n--- Simulating Parallel Expense Additions ---")
    t1 = threading.Thread(target=service.add_expense, args=("Coffee", 15.0, "U1", [EqualSplit(alice), EqualSplit(bob)], "EQUAL"))
    t2 = threading.Thread(target=service.add_expense, args=("Snacks", 25.0, "U2", [EqualSplit(bob), EqualSplit(charlie)], "EQUAL"))
    
    t1.start()
    t2.start()
    t1.join()
    t2.join()
    
    print("\\n--- New Debt Plan After Parallel Actions ---")
    new_plans = service.settle_up()
    for plan in new_plans:
        print(f"  -> {plan}")
`;

export const content: ProblemContent = {
  slug: "05-splitwise",
  quickCard: {
    kind: "lld",
    entities: [
      "SplitwiseService",
      "Expense",
      "Split",
      "ExpenseSplitStrategy",
      "ExpenseSplitStrategyFactory",
      "User",
    ],
    patterns: [
      { pattern: "Strategy", where: "`EqualSplitStrategy`, `ExactSplitStrategy` and `PercentSplitStrategy` each validate and compute shares, keeping the service closed." },
      { pattern: "Factory", where: "`ExpenseSplitStrategyFactory` resolves one strategy per `SplitType` and hands it to `SplitwiseService`." },
      { pattern: "Greedy settle solver", where: "`settleUp()` pairs the largest debtor with the largest creditor using two heaps, at most N minus 1 transfers." },
    ],
    keyIdea: "Keep one consolidated `balanceSheet` of who owes whom instead of a row per expense. `settleUp()` nets each person to a single figure, which sums to zero across everyone, then greedily settles `min(debt, credit)` each round and records it in the sheet.",
    hazard: "Rounding drift. Ten dollars split three ways leaves one cent, so the equal and percent strategies floor shares to cents and push the remainder onto the first participant. Comparisons use an epsilon so no phantom one-cent debt survives.",
    extensions: [
      "A new split type such as shares-based is one strategy class plus one `SplitType` entry in the factory.",
      "Match on a point-in-time copy and lock only to apply transfers, so settling no longer blocks new expenses.",
      "Provably minimum transfers is NP-hard, so offer brute-force subset search only for tiny groups.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add a shares based split such as 2 parts for Alice and 1 part for Bob. What do you touch?",
        answer: "I add a SHARES value to SplitType, a ShareSplit subclass of Split holding the weight, and a ShareSplitStrategy that sums the weights and computes each amount like PercentSplitStrategy does, including the floor to cents and remainder to the first split. Then I register it in the static block of ExpenseSplitStrategyFactory. SplitwiseService.addExpense() does not change. The failure mode is forgetting the instanceof check, which PercentSplitStrategy has to reject a wrong Split subtype.",
        level: "senior",
      },
      {
        question: "Ten dollars split three ways. Walk me through where the missing cent goes.",
        answer: "EqualSplitStrategy floors 10 divided by 3 to 3.33 for each split, so totalCalculated is 9.99. The difference of 0.01 passes the 0.001 check and is rounded, then added to splits.get(0). The first participant owes 3.34. It is deterministic but slightly unfair to whoever is listed first. A fairer rule would rotate the extra cent, and the sum would still equal the total, which is the real invariant.",
        level: "senior",
      },
      {
        question: "Two threads call addExpense() together. What exactly is protected and what is not?",
        answer: "The ReentrantLock in SplitwiseService covers the expenses.add() call and both mirrored updateBalance() calls per split, so no reader of settleUp() sees half a transfer. The strategy call happens before the lock and mutates the Split objects the caller passed. Two threads sharing one split list would corrupt each other's amounts before either takes the lock. Callers must build a fresh list per call.",
        level: "senior",
      },
      {
        question: "How would you test settleUp() so the plan is deterministic?",
        answer: "The output order depends on HashMap iteration over netBalances and on heap ties, so a test should not compare exact strings of transfers. I would assert invariants instead. Apply every returned transfer to a copy of the net balances and check each ends within 0.01 of zero, and check the count is at most N minus 1. For fixed examples I use two users or a chain with unique amounts so no tie exists.",
        level: "senior",
      },
      {
        question: "Why are balances held as double, and what would you change for real money?",
        answer: "Amounts are double and the code protects itself with floor to cents plus epsilon checks of 0.001 and 0.01 in the strategies and settleUp(). That is a patch over binary rounding. For real money I would store long minor units, or BigDecimal, inside Split and balanceSheet. EqualSplitStrategy then becomes integer division with the remainder spread over the first few splits, and the epsilons disappear. The cost is touching every signature that takes a double.",
        level: "staff",
      },
      {
        question: "settleUp() holds the one service lock for the whole heap pass. What breaks at 10x group size and what do you do?",
        answer: "addExpense() calls queue behind settleUp(), which walks all of balanceSheet and runs a heap loop. At large scale that is a latency spike on every write. I would copy the balanceSheet under the lock into a plain map, release it, and run the greedy match on the copy, then take the lock again only to apply the transfers through recordSettlement(). Those are additive deltas, so a few newer expenses do not conflict with them. Per group locks would help more than per user locks, which need ordered acquisition.",
        level: "staff",
      },
      {
        question: "settleUp() now records each transfer it plans. What does that change and what is still missing?",
        answer: "Each planned transfer calls recordSettlement, which applies updateBalance() in both directions with the opposite sign under the same lock. A second settleUp() therefore returns no transfers until a new expense arrives. Two gaps remain. The plan is applied as soon as it is computed, so a transfer the user never actually pays still clears the debt. There is also no Settlement entry for audit beside the Expense list. I would split plan from confirm.",
        level: "staff",
      },
      {
        question: "Why a Strategy plus Factory for split types and not one switch inside addExpense()?",
        answer: "A switch would put validation for EXACT sums, PERCENT totals and EQUAL rounding into SplitwiseService, which already owns locking and balance updates. Each new split type would reopen it. With ExpenseSplitStrategy each rule is tested alone with just a split list and a total. The cost is that the Split subclasses and strategies must agree, since PercentSplitStrategy needs PercentSplit objects and throws otherwise.",
        level: "staff",
      },
    ],
  },
  title: "Splitwise",
  order: 5,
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
              <li><strong>Pluggable Splitting Strategies</strong>: Supports interchangeable Equal, Exact, and Percentage calculations to divide bills dynamically.</li>
              <li><strong>Balance Graph Modeling</strong>: Keeps a single aggregated net balance grid (rather than storing redundant copy lines per expense).</li>
              <li><strong>Minimum Cash Flow Settlement</strong>: Solves the min-cash-flow transaction graph reduction problem to close debts optimally.</li>
              <li><strong>Precision Rounding Protection</strong>: Handles floating point fractions (e.g. splitting $10.00 equally between 3 users leaves a 1-cent remaining mismatch) by assigning offsets to one member dynamically.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Currency Bank Integration</strong>: Ignores actual payment gateways or third-party bank webhooks.</li>
              <li><strong>No Dynamic Currency Swaps</strong>: Assumes a single unified functional currency for all calculations.</li>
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
          <p>The service holds the directed balance graph and fans out to the expense record, the pluggable split strategy resolved through a factory, and the abstract split hierarchy. Concrete strategies validate and compute shares, while the split subclasses carry per-user amounts. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Splitwise  ·  UML Class Diagram
============================================================================================

                           ┌───────────────────────────────────────────────────┐
                           │                 SplitwiseService                  │
                           ├───────────────────────────────────────────────────┤
                           │ - users: Map<String, User>                        │
                           │ - balanceSheet: Map<String, Map<String, Double>>  │
                           │ - expenses: List<Expense>                         │
                           │ - lock: ReentrantLock                             │
                           ├───────────────────────────────────────────────────┤
                           │ + addExpense(desc, amt, by, splits, type)         │
                           │ + settleUp(): List<String>                        │
                           │ - updateBalance(a, b, amt): void                  │
                           └─────────────────────────┬─────────────────────────┘
                                                     │
               ┌─────────────────────────────────────┼────────────────────────────────────────────────────┐
               │                                     │                                                    │
               ▼                                     ▼                                                    ▼
  ┌─────────────────────────┐   ┌────────────────────────────────────────┐                      ┌───────────────────┐
  │         Expense         │   │              «interface»               │                      │    «abstract»     │
  ├─────────────────────────┤   │          ExpenseSplitStrategy          │                      │       Split       │
  │ - id: String            │   ├────────────────────────────────────────┤                      ├───────────────────┤
  │ - description: String   │   │ + calculateAndValidate(splits, total)  │                      │ - user: User      │
  │ - amount: double        │   └────────────────────△───────────────────┘                      │ # amount: double  │
  │ - paidBy: User          │                        ┊                                          └─────────△─────────┘
  │ - splits: List<Split>   │                        ┊                                                    │
  │ - splitType: SplitType  │             implements ┊                                                    │
  └─────────────────────────┘                        ┊                                                    │
                                                     ┊                                            extends │
                   ┌─────────────────────────────────┼─────────────────────────────────┐                  │
                   ┊                                 ┊                                 ┊                  │
    ┌──────────────┴──────────────┐   ┌──────────────┴──────────────┐   ┌──────────────┴──────────────┐   │
    │     EqualSplitStrategy      │   │     ExactSplitStrategy      │   │    PercentSplitStrategy     │   │
    ├─────────────────────────────┤   ├─────────────────────────────┤   ├─────────────────────────────┤   │
    │ + calculateAndValidate(..)  │   │ + calculateAndValidate(..)  │   │ + calculateAndValidate(..)  │   │
    └─────────────────────────────┘   └─────────────────────────────┘   └─────────────────────────────┘   │
                                                                                                          │
                                                                                 ┌────────────────────────┼──────────────────────────┐
                                                                                 │                        │                          │
  ┌─────────────────────────────────────────┐    ┌──────────────────┐      ┌─────┴──────┐   ┌─────────────┴────────────┐   ┌─────────┴──────────┐
  │       ExpenseSplitStrategyFactory       │    │       User       │      │ EqualSplit │   │        ExactSplit        │   │    PercentSplit    │
  ├─────────────────────────────────────────┤    ├──────────────────┤      ├────────────┤   ├──────────────────────────┤   ├────────────────────┤
  │ - strategies: Map<SplitType, Strategy>  │    │ - id: String     │      └────────────┘   │ + ExactSplit(user, amt)  │   │ - percent: double  │
  ├─────────────────────────────────────────┤    │ - name: String   │                       └──────────────────────────┘   └────────────────────┘
  │ + getStrategy(type): Strategy           │    │ - email: String  │
  └─────────────────────────────────────────┘    └──────────────────┘

  AHA: settleUp() nets every pairwise debt into one balance per person,
  then greedily pays the largest debtor to the largest creditor (heaps),
  giving <= N-1 transfers, each recorded back into the sheet; shares floor to cents and dump the remainder on split[0].

  Legend:   ◆── composition / owns    ┄▶ uses (factory+strategy)    △── implements / extends

  Factory resolves one ExpenseSplitStrategy per SplitType and hands it to SplitwiseService.
`} />
          <ul>
            <li><strong>Directed balance graph</strong>: <code>balanceSheet</code> is a <code>Map&lt;User, Map&lt;User, Double&gt;&gt;</code>, so who owes whom is one consolidated graph rather than a row per expense.</li>
            <li><strong>Strategy plus factory</strong>: each split type has its own validator, and the factory resolves the right one by <code>SplitType</code>, so adding a new rule never touches the service.</li>
            <li><strong>Polymorphic splits</strong>: <code>Split</code> is the abstract base, and <code>EqualSplit</code>, <code>ExactSplit</code>, and <code>PercentSplit</code> extend it to carry their own share data.</li>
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
            <li><strong>Strategy Pattern (Splits Allocation)</strong>:
              Each way of splitting an expense is an <code>ExpenseSplitStrategy</code> implementation (<code>EqualSplitStrategy</code>, <code>ExactSplitStrategy</code> and <code>PercentSplitStrategy</code>), and <code>ExpenseSplitStrategyFactory</code> hands the right one to <code>SplitwiseService</code> for a given <code>SplitType</code>. The split subclasses only carry per-user data, and the calculation lives in the strategies.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle (OCP)</Link> (New Split Types)</strong>:
              The factory keeps the strategies in a map keyed by <code>SplitType</code>, so a ratio or adjustment split is one new strategy class, one new <code>SplitType</code> value and one registration line, and <code>SplitwiseService</code> is not edited.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle (LSP)</Link> (Split Strategies)</strong>:
              <code>addExpense()</code> calls <code>calculateAndValidate()</code> through the <code>ExpenseSplitStrategy</code> interface without asking which strategy it holds. The substitution is not perfect, because <code>PercentSplitStrategy</code> throws unless every element is a <code>PercentSplit</code>, which is a stronger precondition than the interface states. The caller must therefore pair each <code>SplitType</code> with the matching split class.
            </li>
            <li><strong>Greedy Settle Solver (Not a GoF Pattern)</strong>:
              <code>settleUp()</code> runs the two-heap greedy matching inside <code>SplitwiseService</code>. It reads <code>balanceSheet</code> to build a separate net-position map, and each matched transfer is written back through <code>recordSettlement()</code>. The matching itself touches only that map, so the solver could be extracted into its own class and upgraded to a smarter algorithm without touching how balances are stored.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Minimum Cash Flow Settlement",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>From a web of debts to a net position per person</h3>
          <p>
            After many expenses the pairwise debts form a tangled graph. The first step collapses it: for each person, sum every amount they owe and every amount owed to them into a single net figure. A negative net means the person is a debtor, a positive net means a creditor, and the sum of all nets is always zero because every dollar lent is a dollar borrowed.
          </p>
          <h3>Greedy matching of the largest debtor to the largest creditor</h3>
          <p>
            The settlement then repeatedly pairs the person who owes the most with the person who is owed the most, transfers the smaller of the two magnitudes, and drops whoever reaches zero. Clearing the biggest balance each round removes at least one person per transfer, which keeps the number of payments low. A max-heap of creditors and a min-heap of debtors gives the two extremes in logarithmic time per step.
          </p>
          <ol>
            <li>Aggregate net balances, then split people into debtors and creditors.</li>
            <li>Pull the largest debtor and largest creditor, settle <code>min(debt, credit)</code>, and record the payment in the balance sheet so the next call starts from the reduced balances.</li>
            <li>Re-insert whoever still has a non-zero balance, and repeat until both heaps drain.</li>
          </ol>
          <p>
            This greedy pass produces at most N minus 1 transfers for N people, which is excellent in practice. Finding the provably minimum number of transfers is NP-hard because it is equivalent to a subset-sum partition, so the greedy heap approach is the standard interview answer and only a brute-force subset search can do better on tiny inputs.
          </p>
          <h3>Guarding against floating point drift</h3>
          <p>
            Splitting ten dollars three ways leaves a one-cent remainder, so the equal and percent strategies floor each share to cents and then push the leftover onto the first participant, while the exact strategy only checks that the given amounts sum to the total. All comparisons use a small epsilon rather than exact equality, which keeps a stray fraction of a cent from spawning a phantom one-cent debt.
          </p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>1. Expense Ingestion Flow</h3>
          <ol>
            <li>Client invokes <code>addExpense(id, amount, paidBy, splits)</code>.</li>
            <li>Verify total splits sum precisely matches total amount.</li>
            <li>For every split recipient user:
              <ol type="a">
                <li>If user matches payer, skip balance update.</li>
                <li>Otherwise, increment payer&apos;s credit for user: <code>balance[payer][user] += splitAmount</code>.</li>
                <li>Decrement user&apos;s balance for payer: <code>balance[user][payer] -= splitAmount</code>.</li>
              </ol>
            </li>
          </ol>

          <h3>2. Debt Graph Settlement Flow</h3>
          <ol>
            <li>Aggregate net balance values per user.</li>
            <li>Categorize users into two separate lists: Debtors (net balance &lt; 0) and Creditors (net balance &gt; 0).</li>
            <li>Sort debtors ascending (greatest debtor first) and creditors descending (greatest creditor first).</li>
            <li>Execute greedy match:
              <ol type="a">
                <li>Resolve transaction value: <code>settled = min(-debtorAmount, creditorAmount)</code>.</li>
                <li>Log the payment and record it in <code>balanceSheet</code> through <code>recordSettlement()</code>.</li>
                <li>Update remaining balances and re-sort lists.</li>
              </ol>
            </li>
            <li>Terminate when all balance graphs are close to zero.</li>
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
            In shared flat/group scenarios, multiple members add overlapping expenses at the same time. This concurrent modification can cause dirty reads or race conditions in balance maps:
          </p>
          <ul>
            <li><strong>One Service-Wide Lock</strong>: <code>SplitwiseService</code> owns a single <code>ReentrantLock</code> (a <code>Mutex</code> in TypeScript and a <code>threading.Lock</code> in Python). <code>addExpense()</code> holds it while it records the expense and updates both mirrored entries, <code>balance[payer][user]</code> and <code>balance[user][payer]</code>, so no reader ever sees half of a transfer.</li>
            <li><strong>No Lock Ordering Needed</strong>: With one lock there is nothing to acquire in the wrong order, so two expenses can never deadlock each other. The price is that independent expenses queue behind one another, which is the single coarse lock choice described in <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link>. A design with one lock per user would need a global order, such as sorting user ids, before it could take two locks together.</li>
            <li><strong>Settle Under the Same Lock</strong>: <code>settleUp()</code> takes the same lock for the whole aggregation and matching pass, so the plan is computed and applied from one consistent state. Running the matching on a point-in-time copy of the balance graph and taking the lock again only to apply the transfers would stop it from blocking new expenses, but the blueprint does not do that.</li>
            <li><strong>Outside the Lock</strong>: The strategy runs before the lock is taken and writes shares into the split objects the caller passed in, so concurrent calls must not share one split list.</li>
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
          <p>Production reference implementations showing robust split allocations, floating-point protection, and the heap-based settlement in Java, TypeScript, and Python.</p>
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
          <p>Splitwise combines a pluggable calculation strategy with a graph-reduction algorithm over money. Both halves recur across fintech and ledger-style designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> moves money between accounts with the same balance-consistency and atomicity concerns.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link> adds transactional state and withdrawal limits on top of balance tracking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> applies the same strategy and factory ideas to pricing and payments.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes equal, exact, and percentage splitting interchangeable.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> resolves the concrete split strategy from a <code>SplitType</code>.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how a retried expense avoids corrupting the balance graph.</li>
          </ul>
        </div>
      ),
    },
  ],
};
