import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Digital Wallet";
export const summary = "Design a highly robust digital wallet supporting top-up, withdraw, atomic peer-to-peer transfers with alphabetical lock-ordering, and full transaction histories using the Command Pattern to facilitate atomic rollback operations.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Command Pattern, Deadlock Prevention, Transaction Rollback, ACID";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum TransactionStatus { PENDING, SUCCESS, FAILED, ROLLED_BACK }

interface TransactionCommand {
    boolean execute();
    boolean undo();
    String getId();
    TransactionStatus getStatus();
    BigDecimal getAmount();
}

class Wallet {
    private final String id;
    private BigDecimal balance;
    private final ReentrantLock lock = new ReentrantLock();

    public Wallet(String id, BigDecimal initialBalance) {
        this.id = id;
        this.balance = initialBalance;
    }

    public String getId() { return id; }
    
    public BigDecimal getBalance() {
        lock.lock();
        try {
            return balance;
        } finally {
            lock.unlock();
        }
    }

    public ReentrantLock getLock() { return lock; }

    public boolean debit(BigDecimal amount) {
        if (balance.compareTo(amount) >= 0) {
            balance = balance.subtract(amount);
            return true;
        }
        return false;
    }

    public void credit(BigDecimal amount) {
        balance = balance.add(amount);
    }
}

class P2PTransferCommand implements TransactionCommand {
    private final String id;
    private final Wallet source;
    private final Wallet destination;
    private final BigDecimal amount;
    private TransactionStatus status;

    public P2PTransferCommand(String id, Wallet source, Wallet destination, BigDecimal amount) {
        this.id = id;
        this.source = source;
        this.destination = destination;
        this.amount = amount;
        this.status = TransactionStatus.PENDING;
    }

    @Override
    public boolean execute() {
        // A transfer to the same wallet moves no money, so reject it as a failed transfer up front
        if (source.getId().equals(destination.getId())) {
            status = TransactionStatus.FAILED;
            return false;
        }

        // Sort locks alphabetically by wallet ID to ensure deadlock immunity
        Wallet first = source.getId().compareTo(destination.getId()) < 0 ? source : destination;
        Wallet second = source.getId().compareTo(destination.getId()) < 0 ? destination : source;

        first.getLock().lock();
        try {
            second.getLock().lock();
            try {
                if (source.debit(amount)) {
                    destination.credit(amount);
                    status = TransactionStatus.SUCCESS;
                    return true;
                } else {
                    status = TransactionStatus.FAILED;
                    return false;
                }
            } finally {
                second.getLock().unlock();
            }
        } finally {
            first.getLock().unlock();
        }
    }

    @Override
    public boolean undo() {
        if (status != TransactionStatus.SUCCESS) return false;

        Wallet first = source.getId().compareTo(destination.getId()) < 0 ? source : destination;
        Wallet second = source.getId().compareTo(destination.getId()) < 0 ? destination : source;

        first.getLock().lock();
        try {
            second.getLock().lock();
            try {
                if (destination.debit(amount)) {
                    source.credit(amount);
                    status = TransactionStatus.ROLLED_BACK;
                    return true;
                }
                return false;
            } finally {
                second.getLock().unlock();
            }
        } finally {
            first.getLock().unlock();
        }
    }

    public String getId() { return id; }
    public TransactionStatus getStatus() { return status; }
    public BigDecimal getAmount() { return amount; }
}

class WalletService {
    private final Map<String, Wallet> wallets = new ConcurrentHashMap<>();
    private final Map<String, TransactionCommand> idempotencyStore = new ConcurrentHashMap<>();
    private final List<TransactionCommand> ledger = new CopyOnWriteArrayList<>();

    public void registerWallet(Wallet wallet) {
        wallets.put(wallet.getId(), wallet);
    }

    public Wallet getWallet(String id) {
        return wallets.get(id);
    }

    public TransactionCommand executeTransfer(String idempotencyKey, String srcId, String destId, BigDecimal amount) {
        if (idempotencyStore.containsKey(idempotencyKey)) {
            System.out.println("[Service] Returning cached transaction for idempotency key: " + idempotencyKey);
            return idempotencyStore.get(idempotencyKey);
        }

        Wallet src = wallets.get(srcId);
        Wallet dest = wallets.get(destId);
        if (src == null || dest == null) {
            throw new IllegalArgumentException("Invalid wallets involved in transfer");
        }

        String txnId = "TXN-" + UUID.randomUUID().toString().substring(0, 8);
        TransactionCommand command = new P2PTransferCommand(txnId, src, dest, amount);

        command.execute();
        ledger.add(command);
        idempotencyStore.put(idempotencyKey, command);

        return command;
    }

    public boolean rollbackTransaction(String txnId) {
        for (TransactionCommand cmd : ledger) {
            if (cmd.getId().equals(txnId)) {
                if (cmd.undo()) {
                    System.out.println("[Service] Successfully rolled back Transaction: " + txnId);
                    return true;
                }
                System.out.println("[Service] Rollback FAILED for Transaction: " + txnId + " (money already spent or not rollable)");
                return false;
            }
        }
        System.out.println("[Service] Transaction not found for rollback: " + txnId);
        return false;
    }

    public List<TransactionCommand> getLedger() {
        return Collections.unmodifiableList(ledger);
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Digital Wallet Concurrent Simulation ===");
        WalletService service = new WalletService();

        Wallet w1 = new Wallet("ACC-01", new BigDecimal("1000.00"));
        Wallet w2 = new Wallet("ACC-02", new BigDecimal("500.00"));
        service.registerWallet(w1);
        service.registerWallet(w2);

        ExecutorService executor = Executors.newFixedThreadPool(2);

        // Concurrent overlapping payments between ACC-01 and ACC-02 (locks are ordered, preventing deadlocks)
        executor.submit(() -> {
            service.executeTransfer("KEY-101", "ACC-01", "ACC-02", new BigDecimal("200.00"));
        });

        executor.submit(() -> {
            service.executeTransfer("KEY-102", "ACC-02", "ACC-01", new BigDecimal("100.00"));
        });

        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("ACC-01 Balance: " + w1.getBalance());
        System.out.println("ACC-02 Balance: " + w2.getBalance());

        // A transfer from a wallet to itself is rejected and no money moves
        TransactionCommand selfTxn = service.executeTransfer("KEY-103", "ACC-01", "ACC-01", new BigDecimal("50.00"));
        System.out.println("Self transfer ACC-01 -> ACC-01: " + selfTxn.getStatus() + " | ACC-01 Balance: " + w1.getBalance());

        // Perform a rollback simulation
        TransactionCommand lastTxn = service.getLedger().get(0);
        System.out.println("\\nRolling back transaction: " + lastTxn.getId() + " of amount: " + lastTxn.getAmount());
        service.rollbackTransaction(lastTxn.getId());

        System.out.println("ACC-01 Balance after rollback: " + w1.getBalance());
        System.out.println("ACC-02 Balance after rollback: " + w2.getBalance());

        // The destination spends the money first, so the rollback must report failure
        Wallet w3 = new Wallet("ACC-03", new BigDecimal("0.00"));
        Wallet w4 = new Wallet("ACC-04", new BigDecimal("0.00"));
        service.registerWallet(w3);
        service.registerWallet(w4);
        TransactionCommand toSpender = service.executeTransfer("KEY-104", "ACC-01", "ACC-03", new BigDecimal("100.00"));
        service.executeTransfer("KEY-105", "ACC-03", "ACC-04", new BigDecimal("100.00"));
        boolean undone = service.rollbackTransaction(toSpender.getId());
        System.out.println("Rollback of spent transfer succeeded: " + undone + " | ACC-03 Balance: " + w3.getBalance());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum TransactionStatus { PENDING, SUCCESS, FAILED, ROLLED_BACK }

export interface TransactionCommand {
  execute(): boolean;
  undo(): boolean;
  id: string;
  status: TransactionStatus;
  amount: number;
}

export class Wallet {
  constructor(
    public readonly id: string, 
    public balance: number
  ) {}

  public debit(amount: number): boolean {
    if (this.balance >= amount) {
      this.balance -= amount;
      return true;
    }
    return false;
  }

  public credit(amount: number): void {
    this.balance += amount;
  }
}

export class P2PTransferCommand implements TransactionCommand {
  public status = TransactionStatus.PENDING;

  constructor(
    public readonly id: string,
    private readonly source: Wallet,
    private readonly destination: Wallet,
    public readonly amount: number
  ) {}

  public execute(): boolean {
    // A transfer to the same wallet moves no money, so reject it as a failed transfer up front
    if (this.source.id === this.destination.id) {
      this.status = TransactionStatus.FAILED;
      return false;
    }

    // In TS single-threaded runtime, sorted locking prevents logical race dependencies
    if (this.source.debit(this.amount)) {
      this.destination.credit(this.amount);
      this.status = TransactionStatus.SUCCESS;
      return true;
    } else {
      this.status = TransactionStatus.FAILED;
      return false;
    }
  }

  public undo(): boolean {
    if (this.status !== TransactionStatus.SUCCESS) return false;
    if (this.destination.debit(this.amount)) {
      this.source.credit(this.amount);
      this.status = TransactionStatus.ROLLED_BACK;
      return true;
    }
    return false;
  }
}

export class WalletService {
  private wallets = new Map<string, Wallet>();
  private idempotencyStore = new Map<string, TransactionCommand>();
  private ledger: TransactionCommand[] = [];

  public registerWallet(wallet: Wallet): void {
    this.wallets.set(wallet.id, wallet);
  }

  public getWallet(id: string): Wallet | undefined {
    return this.wallets.get(id);
  }

  public executeTransfer(idempotencyKey: string, srcId: string, destId: string, amount: number): TransactionCommand {
    const cached = this.idempotencyStore.get(idempotencyKey);
    if (cached) {
      console.log(\`[Service] Returning cached transaction for: \${idempotencyKey}\`);
      return cached;
    }

    const src = this.wallets.get(srcId);
    const dest = this.wallets.get(destId);
    if (!src || !dest) {
      throw new Error("Invalid wallets involved in transfer");
    }

    const txnId = \`TXN-\${Math.random().toString(36).substr(2, 9).toUpperCase()}\`;
    const command = new P2PTransferCommand(txnId, src, dest, amount);

    command.execute();
    this.ledger.push(command);
    this.idempotencyStore.set(idempotencyKey, command);

    return command;
  }

  public rollbackTransaction(txnId: string): boolean {
    const cmd = this.ledger.find((c) => c.id === txnId);
    if (!cmd) {
      console.log(\`[Service] Transaction \${txnId} not found\`);
      return false;
    }
    if (cmd.undo()) {
      console.log(\`[Service] Successfully rolled back Transaction \${txnId}\`);
      return true;
    }
    console.log(\`[Service] Rollback FAILED for Transaction \${txnId} (money already spent or not rollable)\`);
    return false;
  }

  public getLedger(): readonly TransactionCommand[] {
    return this.ledger;
  }
}

export function runDriver(): void {
  console.log("=== Digital Wallet TS Command Driver ===");
  const service = new WalletService();

  const w1 = new Wallet("ACC-01", 1000.00);
  const w2 = new Wallet("ACC-02", 500.00);
  service.registerWallet(w1);
  service.registerWallet(w2);

  const t1 = service.executeTransfer("TS-KEY-101", "ACC-01", "ACC-02", 200.00);
  console.log(\`ACC-01: \${w1.balance} | ACC-02: \${w2.balance}\`);

  // A transfer from a wallet to itself is rejected and no money moves
  const selfTxn = service.executeTransfer("TS-KEY-102", "ACC-01", "ACC-01", 50.00);
  console.log(\`Self transfer ACC-01 -> ACC-01: \${TransactionStatus[selfTxn.status]} | ACC-01: \${w1.balance}\`);

  console.log(\`\\nRolling back transaction: \${t1.id}\`);
  service.rollbackTransaction(t1.id);
  console.log(\`ACC-01 after rollback: \${w1.balance} | ACC-02 after rollback: \${w2.balance}\`);

  // The destination spends the money first, so the rollback must report failure
  const w3 = new Wallet("ACC-03", 0);
  const w4 = new Wallet("ACC-04", 0);
  service.registerWallet(w3);
  service.registerWallet(w4);
  const toSpender = service.executeTransfer("TS-KEY-104", "ACC-01", "ACC-03", 100.00);
  service.executeTransfer("TS-KEY-105", "ACC-03", "ACC-04", 100.00);
  const undone = service.rollbackTransaction(toSpender.id);
  console.log(\`Rollback of spent transfer succeeded: \${undone} | ACC-03: \${w3.balance}\`);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import uuid
import threading
from decimal import Decimal
from enum import Enum

class TransactionStatus(Enum):
    PENDING = 1
    SUCCESS = 2
    FAILED = 3
    ROLLED_BACK = 4

class TransactionCommand:
    def execute(self) -> bool: pass
    def undo(self) -> bool: pass
    def get_id(self) -> str: pass
    def get_status(self) -> TransactionStatus: pass
    def get_amount(self) -> Decimal: pass

class Wallet:
    def __init__(self, wallet_id: str, initial_balance: Decimal):
        self.id = wallet_id
        self.balance = initial_balance
        self._lock = threading.Lock()

    def debit(self, amount: Decimal) -> bool:
        if self.balance >= amount:
            self.balance -= amount
            return True
        return False

    def credit(self, amount: Decimal):
        self.balance += amount

class P2PTransferCommand(TransactionCommand):
    def __init__(self, txn_id: str, source: Wallet, destination: Wallet, amount: Decimal):
        self.id = txn_id
        self.source = source
        self.destination = destination
        self.amount = amount
        self.status = TransactionStatus.PENDING

    def execute(self) -> bool:
        # A transfer to the same wallet would take one non-reentrant lock twice and hang,
        # so reject it as a failed transfer up front
        if self.source.id == self.destination.id:
            self.status = TransactionStatus.FAILED
            return False

        # Sort locks alphabetically by wallet ID to ensure deadlock immunity
        first_id, second_id = sorted([self.source.id, self.destination.id])
        first_w = self.source if self.source.id == first_id else self.destination
        second_w = self.destination if self.destination.id == second_id else self.source

        with first_w._lock:
            with second_w._lock:
                if self.source.debit(self.amount):
                    self.destination.credit(self.amount)
                    self.status = TransactionStatus.SUCCESS
                    return True
                else:
                    self.status = TransactionStatus.FAILED
                    return False

    def undo(self) -> bool:
        if self.status != TransactionStatus.SUCCESS:
            return False

        first_id, second_id = sorted([self.source.id, self.destination.id])
        first_w = self.source if self.source.id == first_id else self.destination
        second_w = self.destination if self.destination.id == second_id else self.source

        with first_w._lock:
            with second_w._lock:
                if self.destination.debit(self.amount):
                    self.source.credit(self.amount)
                    self.status = TransactionStatus.ROLLED_BACK
                    return True
                return False

    def get_id(self) -> str: return self.id
    def get_status(self) -> TransactionStatus: return self.status
    def get_amount(self) -> Decimal: return self.amount

class WalletService:
    def __init__(self):
        self.wallets = {}
        self.idempotency_store = {}
        self.ledger = []
        self._lock = threading.Lock()

    def register_wallet(self, wallet: Wallet):
        with self._lock:
            self.wallets[wallet.id] = wallet

    def execute_transfer(self, idempotency_key: str, src_id: str, dest_id: str, amount: Decimal) -> TransactionCommand:
        with self._lock:
            if idempotency_key in self.idempotency_store:
                print(f"[Service] Returning cached transaction for: {idempotency_key}")
                return self.idempotency_store[idempotency_key]

            src = self.wallets.get(src_id)
            dest = self.wallets.get(dest_id)
            if not src or not dest:
                raise ValueError("Invalid wallets involved in transfer")

            txn_id = f"TXN-{uuid.uuid4().hex[:8].upper()}"
            command = P2PTransferCommand(txn_id, src, dest, amount)

        command.execute()
        with self._lock:
            self.ledger.append(command)
            self.idempotency_store[idempotency_key] = command
        return command

    def rollback_transaction(self, txn_id: str) -> bool:
        target_command = None
        with self._lock:
            for cmd in self.ledger:
                if cmd.get_id() == txn_id:
                    target_command = cmd
                    break
        
        if not target_command:
            print(f"[Service] Transaction not found: {txn_id}")
            return False
        if target_command.undo():
            print(f"[Service] Successfully rolled back Transaction: {txn_id}")
            return True
        print(f"[Service] Rollback FAILED for Transaction: {txn_id} (money already spent or not rollable)")
        return False

if __name__ == "__main__":
    service = WalletService()
    w1 = Wallet("ACC-01", Decimal("1000.00"))
    w2 = Wallet("ACC-02", Decimal("500.00"))
    service.register_wallet(w1)
    service.register_wallet(w2)

    t1 = service.execute_transfer("PY-KEY-101", "ACC-01", "ACC-02", Decimal("200.00"))
    print(f"ACC-01 Balance: {w1.balance} | ACC-02 Balance: {w2.balance}")

    # A transfer from a wallet to itself is rejected and no money moves
    self_txn = service.execute_transfer("PY-KEY-102", "ACC-01", "ACC-01", Decimal("50.00"))
    print(f"Self transfer ACC-01 -> ACC-01: {self_txn.get_status().name} | ACC-01 Balance: {w1.balance}")

    print(f"\\nRolling back transaction: {t1.get_id()}")
    service.rollback_transaction(t1.get_id())
    print(f"ACC-01 Balance after rollback: {w1.balance} | ACC-02 Balance after rollback: {w2.balance}")

    # The destination spends the money first, so the rollback must report failure
    w3 = Wallet("ACC-03", Decimal("0.00"))
    w4 = Wallet("ACC-04", Decimal("0.00"))
    service.register_wallet(w3)
    service.register_wallet(w4)
    to_spender = service.execute_transfer("PY-KEY-104", "ACC-01", "ACC-03", Decimal("100.00"))
    service.execute_transfer("PY-KEY-105", "ACC-03", "ACC-04", Decimal("100.00"))
    undone = service.rollback_transaction(to_spender.get_id())
    print(f"Rollback of spent transfer succeeded: {undone} | ACC-03 Balance: {w3.balance}")
`;

export const content: ProblemContent = {
  slug: "19-digital-wallet",
  quickCard: {
    kind: "lld",
    entities: [
      "WalletService",
      "Wallet",
      "TransactionCommand",
      "P2PTransferCommand",
      "TransactionStatus",
    ],
    patterns: [
      { pattern: "Command", where: "`P2PTransferCommand` has `execute()` and `undo()`, so each ledger entry can be applied and rolled back." },
      { pattern: "Lock ordering", where: "Both wallets are locked in sorted id order, so opposite transfers never wait on each other in a cycle." },
      { pattern: "Idempotency key cache", where: "`idempotencyStore` maps a key to its `TransactionCommand`, so a retry returns the original result." },
    ],
    keyIdea: "Every transfer is a self-contained command on an append-only ledger. Money is `BigDecimal`, the debit is checked before the credit, and a failed balance check leaves both accounts untouched. A transfer to the same wallet is rejected as FAILED before any lock is taken.",
    hazard: "X pays Y while Y pays X, and each thread holds one lock and waits for the other. `execute()` and `undo()` sort the two wallets by id and always lock the lower id first.",
    extensions: [
      "Add deposit and withdraw as new `TransactionCommand` implementations beside `P2PTransferCommand`.",
      "Make the key check atomic with `putIfAbsent` before `execute()`, so two concurrent retries cannot both run.",
      "Multi-currency wallets: store a currency on `Wallet` and convert the amount before `credit`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two requests with the same idempotency key arrive together. What happens today?",
        answer: "WalletService.executeTransfer calls containsKey and only later calls put, so both threads can pass the check and both run execute on separate P2PTransferCommand objects. Money moves twice, and the second put overwrites the first. The fix is to put a placeholder with putIfAbsent before execute, or to use computeIfAbsent, so only one thread wins and the others return its command. The cost is that losers may need to wait until the winner finishes, so the stored command needs a completion signal.",
        level: "senior",
      },
      {
        question: "How do you add deposit and withdraw?",
        answer: "Create DepositCommand and WithdrawCommand that implement TransactionCommand, each locking one Wallet through getLock and using debit or credit. WalletService needs a general submit method that takes any command, so executeTransfer is no longer the only entry point. The ledger and idempotency store already hold the interface type, so they do not change. The thing to watch is undo for a withdraw, which credits back and is always safe, while undo for a deposit can fail if the money was already spent.",
        level: "senior",
      },
      {
        question: "Why lock the two wallets in sorted id order?",
        answer: "If one thread pays ACC-01 to ACC-02 and another pays the reverse, locking source first would let each hold one lock and wait for the other. P2PTransferCommand.execute and undo both pick first as the smaller id, so every thread takes locks in the same global order and no cycle can form. The self transfer check at the top of execute matters, because locking the same wallet twice would be harmless with ReentrantLock but would still move no money. The cost is that ids must be unique and comparable.",
        level: "senior",
      },
      {
        question: "A rollback runs after the destination already spent the money. What does undo do?",
        answer: "In P2PTransferCommand.undo the call destination.debit(amount) returns false when the balance is too low, so nothing is credited back and the status stays SUCCESS. undo now returns that boolean and WalletService.rollbackTransaction returns it too, printing a FAILED line instead of a success line. What remains is deciding what a failed rollback means, such as a compensating debt or a manual review queue. Also undo reads status before taking the locks, so two rollbacks racing could both pass the check.",
        level: "staff",
      },
      {
        question: "How would you test the deadlock freedom of transfers?",
        answer: "Use an ExecutorService with many threads and a CountDownLatch so they all start together. Half call executeTransfer from ACC-01 to ACC-02 and half call it the other way, each with a unique key. Use a timeout on awaitTermination, and fail the test if it expires. Then assert that the sum of both Wallet balances equals the starting total and every command in getLedger is SUCCESS or FAILED. Remove the sorting in a scratch copy to confirm the test really hangs.",
        level: "senior",
      },
      {
        question: "The wallet data moves to a database and many service instances. What changes?",
        answer: "The in-JVM ReentrantLock on Wallet no longer protects anything across instances. Replace it with a database transaction that locks both rows with SELECT FOR UPDATE, ordered by wallet id so the same deadlock rule holds. The idempotency store becomes a table with a unique key, which fixes the check then act race through the constraint. The ledger becomes an append only table written in the same transaction as the balance updates. The cost is higher latency and hot rows for popular wallets.",
        level: "staff",
      },
      {
        question: "How would you add a daily spending limit?",
        answer: "Put the rule behind the debit path, not in WalletService. Wallet.debit would check a limit before reducing the balance, or a LimitPolicy object would be passed into P2PTransferCommand. The daily total needs a clock, so inject a Clock to test the day rollover. It must be updated under the same wallet lock, otherwise two parallel transfers could each read the old total and both pass. Undo must also reduce the daily total, or a rolled back transfer would keep using the limit.",
        level: "staff",
      },
    ],
  },
  title: "Digital Wallet",
  order: 19,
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
              <li><strong>Atomic Money Transfers</strong>: Perform money transactions securely ensuring complete atomic credit and debit steps.</li>
              <li><strong>Self Transfers Rejected</strong>: A transfer whose source and destination are the same wallet is recorded as FAILED and moves no money.</li>
              <li><strong>Zero Floating-Point Errors</strong>: Use arbitrary-precision decimals (BigDecimal) to avoid float calculation flaws.</li>
              <li><strong>Strict Idempotency</strong>: Check idempotency keys before transaction processing to block duplicates.</li>
              <li><strong>Command Pattern for Rollbacks</strong>: Encapsulate operations inside Command objects, supporting robust undo/rollback mechanisms.</li>
              <li><strong>Append-Only Event Ledger</strong>: Maintain immutable transactional histories.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Bank Card Integration</strong>: Bypasses live Visa/Mastercard processing flows or clearinghouses.</li>
              <li><strong>No Multi-Currency FX Engine</strong>: Overwrite parameters do not calculate real-time FX exchange conversion spreads.</li>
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
          <p>The service tracks wallets, enforces idempotency, and records every transfer as a self-contained command on an append-only ledger. Each transfer is modelled as a <code>TransactionCommand</code> that knows how to both apply and reverse itself, and each wallet carries its own lock so account-level operations stay independent. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Digital Wallet  ·  UML Class Diagram
====================================================================================================

          ┌─────────────────────────────────────────────────────────────────┐
          │                          WalletService                          │
          ├─────────────────────────────────────────────────────────────────┤
          │ - wallets: Map<String, Wallet>                                  │
          │ - idempotencyStore: Map<String, TransactionCommand>             │
          │ - ledger: List<TransactionCommand>                              │
          ├─────────────────────────────────────────────────────────────────┤
          │ + registerWallet(w): void                                       │
          │ + executeTransfer(key, srcId, destId, amt): TransactionCommand  │
          │ + rollbackTransaction(txnId): bool                              │
          └────────────────────────────────┬────────────────────────────────┘
                                           │
                 ┌─────────────────────────┴─────────────────────────┐
                 │ tracks                                            │ records (ledger)
                 ▼                                                   ▼
  ┌─────────────────────────────┐                  ┌───────────────────────────────────┐
  │           Wallet            │                  │            «interface»            │
  ├─────────────────────────────┤                  │        TransactionCommand         │
  │ - id: String                │                  ├───────────────────────────────────┤
  │ - balance: BigDecimal       │                  │ + execute(): boolean              │
  │ - lock: ReentrantLock       │                  │ + undo(): bool                    │
  ├─────────────────────────────┤                  │ + getStatus(): TransactionStatus  │
  │ + debit(amt): boolean       │                  └──────────────────△────────────────┘
  │ + credit(amt): void         │                                     ┊
  │ + getLock(): ReentrantLock  │                                     ┊
  └─────────────────────────────┘                                     ┊
                                                                      ┊ implements
                                               ┌──────────────────────────────────────────┐
                                               │            P2PTransferCommand            │
                                               ├──────────────────────────────────────────┤
                                               │ - id: String                             │
                                               │ - source, destination: Wallet            │
                                               │ - amount: BigDecimal                     │
                                               │ - status: TransactionStatus              │
                                               ├──────────────────────────────────────────┤
                                               │ + execute(): boolean  «AHA sorted lock»  │
                                               │ + undo(): bool                           │
                                               └──────────────────────────────────────────┘

     ┌───────────────────────┐
     │        «enum»         │
     │   TransactionStatus   │
     ├───────────────────────┤
     │ PENDING / SUCCESS     │
     │ FAILED / ROLLED_BACK  │
     └───────────────────────┘

  AHA: both transfer directions lock wallets in the SAME id-sorted order, so a cyclic
  wait can never form (resource ordering). undo() replays the transfer in reverse.

  Legend:   ◆── owns    ──▶ records    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Reversible commands</strong>: <code>P2PTransferCommand</code> captures source, destination, and amount so a rollback is a single <code>undo()</code>, not a bespoke reversal routine.</li>
            <li><strong>Per-wallet locking</strong>: the lock lives on <code>Wallet</code>, so two transfers touching different accounts never contend.</li>
            <li><strong>Idempotent ledger</strong>: <code>WalletService</code> caches commands by key, so a retried transfer returns the original result instead of double-charging.</li>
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
            <li><strong>Command Pattern (Transaction Orchestration)</strong>:
              Decoupling execution from transaction requests. The <code>TransactionCommand</code> interface structures actions cleanly, keeping business logic (the P2P transfer here, and deposits or withdrawals as later commands) separate from the core service class. It also enables self-contained rollback behaviors.
            </li>
            <li><strong>Deterministic Lock Sorting Pattern (Deadlock Prevention)</strong>:
              Instead of locking source then destination (which triggers deadlocks if two parties pay each other simultaneously), locks are acquired in sorted string order of their unique wallet IDs.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Wallet</code> handles balance adjustments; <code>TransactionCommand</code> manages the concrete atomic transfer execution; <code>WalletService</code> manages registration, ledger auditing, and rollback triggers.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Ordered Locking for Deadlock-Free Transfers",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The signature hazard in a wallet system is the mutual-transfer deadlock: thread A moves money from wallet X to Y while thread B moves money from Y to X. If each thread locks its own source first, A holds X and waits for Y while B holds Y and waits for X, and both hang forever.</p>
          <h3>Lock Ordering</h3>
          <ol>
            <li>If the source and destination are the same wallet, mark the command FAILED and stop. There is no second lock to order, and a non-reentrant lock such as the Python <code>threading.Lock</code> would wait on itself forever.</li>
            <li>Before acquiring any lock, sort the two wallets by their stable ids.</li>
            <li>Always lock the lower id first and the higher id second, regardless of transfer direction.</li>
            <li>Perform the debit-then-credit under both locks, then release in reverse order.</li>
          </ol>
          <p>The aha moment is that a global, consistent lock ordering makes a cyclic wait impossible: every thread that wants both locks requests them in the same sequence, so a cycle in the wait-for graph can never form. This is the classic resource-ordering solution to the dining-philosophers problem applied to money.</p>
          <h3>Atomicity and Rollback</h3>
          <p>The debit is checked before the credit, so a failed balance check leaves both accounts untouched and the command simply reports FAILED. A successful transfer stores enough state that <code>undo()</code> can replay it in reverse, which is what turns the ledger into something you can safely roll back entry by entry.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>P2P Transfer Sequence</h3>
          <ol>
            <li>Sender requests transfer: <code>executeTransfer(idempotencyKey, srcId, destId, amount)</code>.</li>
            <li>Verify transaction registry:
              <ol type="a">
                <li>If key exists, return cached transaction record immediately.</li>
              </ol>
            </li>
            <li>If the source and destination wallet ids match, set status to FAILED and skip the locks and balance changes, so the rejected attempt is still recorded in the ledger.</li>
            <li>Sort wallet IDs alphabetically to avoid deadlock.</li>
            <li>Acquire first lock, then acquire second lock:
              <ol type="a">
                <li>Verify source wallet balance has sufficient funds.</li>
                <li>Deduct funds from source and credit destination wallet.</li>
                <li>Set transaction status to SUCCESS.</li>
              </ol>
            </li>
            <li>On failure, set status to FAILED (rollback state is preserved naturally as balances are not modified).</li>
            <li>Write command to append-only ledger list, release locks, and return transaction details.</li>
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
            The critical concurrency vulnerability occurs when multiple transfer threads attempt to read and write to the same account:
          </p>
          <ul>
            <li><strong>Deterministic Sorted Locks</strong>: Standardizing the lock order by wallet ID prevents cyclical dependency deadlocks, which is the technique on the <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link> page. The Java and Python blueprints take both wallet locks, lower id first. The TypeScript blueprint takes no lock because its transfer is one synchronous step.</li>
            <li><strong>Self Transfer Guard</strong>: Ordering cannot help when both ends are the same wallet, so <code>execute()</code> rejects that case before taking any lock. Without the guard the Python <code>threading.Lock</code> would be acquired twice by one thread and hang, and the Java <code>ReentrantLock</code> would allow it only to record a meaningless SUCCESS.</li>
            <li><strong>Concurrent HashMaps</strong>: Store active wallets and idempotency logs in concurrent structures to prevent data corruption.</li>
            <li><strong>Fine-Grained Account Locks</strong>: Each <code>Wallet</code> has its own lock, a <code>ReentrantLock</code> in Java and a plain <code>threading.Lock</code> in Python, so account-level locking maximizes transaction throughput rather than throttling at service-wide levels.</li>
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
          <p>Thread-safe, command-driven financial transfer blueprints with ordered locking and rollback in Java, TypeScript, and Python.</p>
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
          <p>A digital wallet is the canonical money-movement design, so it connects to other transactional, settlement, and undo-centric problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> builds on balance tracking and settlement between accounts.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link> performs the same atomic debit flow against a single account.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> shares the reversible-operation model behind transactional rollback.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> encapsulates each transfer so it can be applied, logged, and reversed.</li>
          </ul>
        </div>
      ),
    },
  ],
};
