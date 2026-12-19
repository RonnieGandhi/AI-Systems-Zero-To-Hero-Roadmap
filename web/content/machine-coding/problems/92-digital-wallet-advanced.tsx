"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Digital Wallet (Advanced)";
export const summary = "Design a digital wallet with serialized, strongly consistent balance updates, optimistic concurrency control, double-entry ledger, and real-time fraud hold.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Serialized Balance Updates";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum WalletStatus {
    ACTIVE, SUSPENDED, UNDER_REVIEW
}

class Wallet {
    private final String walletId;
    private final String ownerName;
    private final String currency;
    private double balance;
    private double heldAmount; // Fraud / auth holds
    private int version; // For OCC
    private WalletStatus status;

    public Wallet(String walletId, String ownerName, double initialBalance, String currency) {
        this.walletId = walletId;
        this.ownerName = ownerName;
        this.balance = initialBalance;
        this.heldAmount = 0.0;
        this.version = 1;
        this.currency = currency;
        this.status = WalletStatus.ACTIVE;
    }

    public String getWalletId() { return walletId; }
    public String getOwnerName() { return ownerName; }
    public synchronized double getBalance() { return balance; }
    public synchronized double getHeldAmount() { return heldAmount; }
    public synchronized double getAvailableBalance() { return balance - heldAmount; }
    public synchronized int getVersion() { return version; }
    public String getCurrency() { return currency; }
    public synchronized WalletStatus getStatus() { return status; }
    public synchronized void setStatus(WalletStatus status) { this.status = status; }

    public synchronized boolean compareAndSwapBalance(double oldBalance, double newBalance, int expectedVersion) {
        if (this.balance == oldBalance && this.version == expectedVersion) {
            this.balance = newBalance;
            this.version++;
            return true;
        }
        return false;
    }

    public synchronized boolean compareAndSwapHold(double oldHold, double newHold, int expectedVersion) {
        if (this.heldAmount == oldHold && this.version == expectedVersion) {
            this.heldAmount = newHold;
            this.version++;
            return true;
        }
        return false;
    }
}

class LedgerEntry {
    private final String entryId;
    private final String debitWalletId;
    private final String creditWalletId;
    private final double amount;
    private final String referenceId;
    private final long timestamp;

    public LedgerEntry(String debitWalletId, String creditWalletId, double amount, String referenceId) {
        this.entryId = UUID.randomUUID().toString();
        this.debitWalletId = debitWalletId;
        this.creditWalletId = creditWalletId;
        this.amount = amount;
        this.referenceId = referenceId;
        this.timestamp = System.currentTimeMillis();
    }

    public String getEntryId() { return entryId; }
    public String getDebitWalletId() { return debitWalletId; }
    public String getCreditWalletId() { return creditWalletId; }
    public double getAmount() { return amount; }
    public String getReferenceId() { return referenceId; }
    public long getTimestamp() { return timestamp; }
}

class WalletService {
    private final Map<String, Wallet> wallets = new ConcurrentHashMap<>();
    private final List<LedgerEntry> ledger = new CopyOnWriteArrayList<>();
    private static final int MAX_OCC_RETRIES = 5;

    public void addWallet(Wallet wallet) {
        wallets.put(wallet.getWalletId(), wallet);
    }

    public Wallet getWallet(String id) {
        return wallets.get(id);
    }

    public boolean transfer(String fromId, String toId, double amount, String referenceId) {
        Wallet from = wallets.get(fromId);
        Wallet to = wallets.get(toId);

        if (from == null || to == null) return false;
        if (fromId.equals(toId)) return false; // a self transfer would debit again on every retry
        if (!(amount > 0)) return false; // a negative amount would reverse the direction, and NaN fails this test too
        if (from.getStatus() != WalletStatus.ACTIVE || to.getStatus() != WalletStatus.ACTIVE) return false;

        // Resource ordering to prevent deadlock
        Wallet firstLock = fromId.compareTo(toId) < 0 ? from : to;
        Wallet secondLock = fromId.compareTo(toId) < 0 ? to : from;

        int retry = 0;
        while (retry < MAX_OCC_RETRIES) {
            double fromBalance = from.getBalance();
            double fromHold = from.getHeldAmount();
            int fromVersion = from.getVersion();

            double toBalance = to.getBalance();
            int toVersion = to.getVersion();

            if (fromBalance - fromHold < amount) {
                return false; // insufficient active funds, rejected like every other failure
            }

            double newFromBalance = fromBalance - amount;
            double newToBalance = toBalance + amount;

            synchronized (firstLock) {
                synchronized (secondLock) {
                    if (from.getVersion() == fromVersion && to.getVersion() == toVersion) {
                        if (from.compareAndSwapBalance(fromBalance, newFromBalance, fromVersion) &&
                            to.compareAndSwapBalance(toBalance, newToBalance, toVersion)) {
                            ledger.add(new LedgerEntry(fromId, toId, amount, referenceId));
                            return true;
                        }
                    }
                }
            }

            retry++;
            try {
                Thread.sleep(10 + ThreadLocalRandom.current().nextInt(15));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    public List<LedgerEntry> getLedger() { return ledger; }
}

class FraudHoldService {
    public boolean placeHold(Wallet wallet, double amount) {
        while (true) {
            double currentHold = wallet.getHeldAmount();
            double available = wallet.getAvailableBalance();
            int currentVersion = wallet.getVersion();

            if (available < amount) return false;

            if (wallet.compareAndSwapHold(currentHold, currentHold + amount, currentVersion)) {
                return true;
            }
        }
    }

    public boolean releaseHold(Wallet wallet, double amount) {
        while (true) {
            double currentHold = wallet.getHeldAmount();
            int currentVersion = wallet.getVersion();

            if (currentHold < amount) return false;

            if (wallet.compareAndSwapHold(currentHold, currentHold - amount, currentVersion)) {
                return true;
            }
        }
    }
}

class BalanceReconciler {
    public boolean reconcile(Wallet wallet, List<LedgerEntry> ledger, double initialBalance) {
        double credits = ledger.stream()
            .filter(e -> e.getCreditWalletId().equals(wallet.getWalletId()))
            .mapToDouble(LedgerEntry::getAmount).sum();

        double debits = ledger.stream()
            .filter(e -> e.getDebitWalletId().equals(wallet.getWalletId()))
            .mapToDouble(LedgerEntry::getAmount).sum();

        double expectedBalance = initialBalance + credits - debits;
        return Math.abs(wallet.getBalance() - expectedBalance) < 0.001;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== DIGITAL WALLET ADVANCED DEMO (JAVA) ===");

        WalletService walletService = new WalletService();
        FraudHoldService fraudHoldService = new FraudHoldService();
        BalanceReconciler reconciler = new BalanceReconciler();

        Wallet alice = new Wallet("W_ALICE", "Alice", 500.0, "USD");
        Wallet bob = new Wallet("W_BOB", "Bob", 250.0, "USD");
        Wallet system = new Wallet("W_SYSTEM", "System Escrow", 1000.0, "USD");

        walletService.addWallet(alice);
        walletService.addWallet(bob);
        walletService.addWallet(system);

        System.out.println("Initial balances:");
        System.out.println("Alice: $" + alice.getBalance() + " (v" + alice.getVersion() + ")");
        System.out.println("Bob: $" + bob.getBalance() + " (v" + bob.getVersion() + ")");

        System.out.println("\\n--- Executing OCC Transfer: System to Alice $150 ---");
        boolean t1 = walletService.transfer("W_SYSTEM", "W_ALICE", 150.0, "TX_101");
        System.out.println("Transfer Success: " + t1);
        System.out.println("Alice Balance: $" + alice.getBalance() + " (v" + alice.getVersion() + ")");

        System.out.println("\\n--- Rejecting Self Transfer: Alice to Alice $50 ---");
        boolean selfTransfer = walletService.transfer("W_ALICE", "W_ALICE", 50.0, "TX_102");
        System.out.println("Self Transfer Success: " + selfTransfer);
        System.out.println("Alice Balance: $" + alice.getBalance() + " (v" + alice.getVersion() + ")");

        System.out.println("\\n--- Rejecting Negative Transfer and Overdraft ---");
        System.out.println("Negative Transfer Success: " + walletService.transfer("W_ALICE", "W_BOB", -50.0, "TX_103"));
        System.out.println("Overdraft Transfer Success: " + walletService.transfer("W_BOB", "W_ALICE", 9999.0, "TX_104"));
        System.out.println("Bob Balance: $" + bob.getBalance() + " (v" + bob.getVersion() + ")");

        System.out.println("\\n--- Placing Fraud Hold of $50 on Bob ---");
        boolean h1 = fraudHoldService.placeHold(bob, 50.0);
        System.out.println("Hold Placed: " + h1);
        System.out.println("Bob Total Balance: $" + bob.getBalance());
        System.out.println("Bob Available Funds: $" + bob.getAvailableBalance());

        System.out.println("\\n--- Performing Audit Reconciliation ---");
        boolean aliceReconciled = reconciler.reconcile(alice, walletService.getLedger(), 500.0);
        System.out.println("Alice Ledger Reconciled: " + aliceReconciled);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum WalletStatus {
  ACTIVE = "ACTIVE",
  SUSPENDED = "SUSPENDED",
  UNDER_REVIEW = "UNDER_REVIEW"
}

export class Wallet {
  public heldAmount = 0.0;
  public version = 1;
  public status = WalletStatus.ACTIVE;

  constructor(
    public walletId: string,
    public ownerName: string,
    public balance: number,
    public currency: string
  ) {}

  public getAvailableBalance(): number {
    return this.balance - this.heldAmount;
  }

  public compareAndSwapBalance(oldBal: number, newBal: number, version: number): boolean {
    if (this.balance === oldBal && this.version === version) {
      this.balance = newBal;
      this.version++;
      return true;
    }
    return false;
  }

  public compareAndSwapHold(oldHold: number, newHold: number, version: number): boolean {
    if (this.heldAmount === oldHold && this.version === version) {
      this.heldAmount = newHold;
      this.version++;
      return true;
    }
    return false;
  }
}

export interface LedgerEntry {
  entryId: string;
  debitWalletId: string;
  creditWalletId: string;
  amount: number;
  referenceId: string;
  timestamp: number;
}

export class WalletService {
  private wallets = new Map<string, Wallet>();
  private ledger: LedgerEntry[] = [];
  private static MAX_OCC_RETRIES = 5;

  public addWallet(wallet: Wallet): void {
    this.wallets.set(wallet.walletId, wallet);
  }

  public getWallet(id: string): Wallet | undefined {
    return this.wallets.get(id);
  }

  public transfer(fromId: string, toId: string, amount: number, referenceId: string): boolean {
    const from = this.wallets.get(fromId);
    const to = this.wallets.get(toId);

    if (!from || !to) return false;
    if (fromId === toId) return false; // a self transfer would debit again on every retry
    if (!(amount > 0)) return false; // a negative amount would reverse the direction, and NaN fails this test too
    if (from.status !== WalletStatus.ACTIVE || to.status !== WalletStatus.ACTIVE) return false;

    let retry = 0;
    while (retry < WalletService.MAX_OCC_RETRIES) {
      const fromBal = from.balance;
      const fromHold = from.heldAmount;
      const fromVer = from.version;

      const toBal = to.balance;
      const toVer = to.version;

      if (fromBal - fromHold < amount) {
        return false; // insufficient active funds, rejected like every other failure
      }

      const newFromBal = fromBal - amount;
      const newToBal = toBal + amount;

      if (from.version === fromVer && to.version === toVer) {
        const fromOk = from.compareAndSwapBalance(fromBal, newFromBal, fromVer);
        const toOk = to.compareAndSwapBalance(toBal, newToBal, toVer);

        if (fromOk && toOk) {
          const entry: LedgerEntry = {
            entryId: Math.random().toString(36).substring(2, 9),
            debitWalletId: fromId,
            creditWalletId: toId,
            amount: amount,
            referenceId: referenceId,
            timestamp: Date.now()
          };
          this.ledger.push(entry);
          return true;
        }
      }
      retry++;
    }
    return false;
  }

  public getLedger(): LedgerEntry[] {
    return this.ledger;
  }
}

export class FraudHoldService {
  public placeHold(wallet: Wallet, amount: number): boolean {
    while (true) {
      const currentHold = wallet.heldAmount;
      const available = wallet.getAvailableBalance();
      const currentVer = wallet.version;

      if (available < amount) return false;

      if (wallet.compareAndSwapHold(currentHold, currentHold + amount, currentVer)) {
        return true;
      }
    }
  }

  public releaseHold(wallet: Wallet, amount: number): boolean {
    while (true) {
      const currentHold = wallet.heldAmount;
      const currentVer = wallet.version;

      if (currentHold < amount) return false;

      if (wallet.compareAndSwapHold(currentHold, currentHold - amount, currentVer)) {
        return true;
      }
    }
  }
}

export class BalanceReconciler {
  public reconcile(wallet: Wallet, ledger: LedgerEntry[], initialBalance: number): boolean {
    const credits = ledger
      .filter(e => e.creditWalletId === wallet.walletId)
      .reduce((sum, e) => sum + e.amount, 0);

    const debits = ledger
      .filter(e => e.debitWalletId === wallet.walletId)
      .reduce((sum, e) => sum + e.amount, 0);

    const expectedBalance = initialBalance + credits - debits;
    return Math.abs(wallet.balance - expectedBalance) < 0.001;
  }
}

export function runDemo(): void {
  console.log("=== DIGITAL WALLET ADVANCED DEMO (TS) ===");

  const walletService = new WalletService();
  const fraudHoldService = new FraudHoldService();
  const reconciler = new BalanceReconciler();

  const alice = new Wallet("W_ALICE", "Alice", 500.0, "USD");
  const bob = new Wallet("W_BOB", "Bob", 250.0, "USD");
  const system = new Wallet("W_SYSTEM", "System Escrow", 1000.0, "USD");

  walletService.addWallet(alice);
  walletService.addWallet(bob);
  walletService.addWallet(system);

  console.log("Initial Balance (Alice): " + alice.balance + " (v" + alice.version + ")");
  console.log("Initial Balance (Bob): " + bob.balance + " (v" + bob.version + ")");

  console.log("\\nExecuting OCC Transfer: System -> Alice $150");
  const t1 = walletService.transfer("W_SYSTEM", "W_ALICE", 150.0, "TX_101");
  console.log("Transfer Success: " + t1);
  console.log("Alice Balance: " + alice.balance + " (v" + alice.version + ")");

  console.log("\\nRejecting Self Transfer: Alice -> Alice $50");
  const selfTransfer = walletService.transfer("W_ALICE", "W_ALICE", 50.0, "TX_102");
  console.log("Self Transfer Success: " + selfTransfer);
  console.log("Alice Balance: " + alice.balance + " (v" + alice.version + ")");

  console.log("\\nRejecting Negative Transfer and Overdraft");
  console.log("Negative Transfer Success: " + walletService.transfer("W_ALICE", "W_BOB", -50.0, "TX_103"));
  console.log("Overdraft Transfer Success: " + walletService.transfer("W_BOB", "W_ALICE", 9999.0, "TX_104"));
  console.log("Bob Balance: " + bob.balance + " (v" + bob.version + ")");

  console.log("\\nPlacing Fraud Hold of $50 on Bob");
  const h1 = fraudHoldService.placeHold(bob, 50.0);
  console.log("Hold Placed: " + h1);
  console.log("Bob Available Balance: " + bob.getAvailableBalance());

  console.log("\\nReconciling ledger records...");
  const aliceReconciled = reconciler.reconcile(alice, walletService.getLedger(), 500.0);
  console.log("Alice Reconciled: " + aliceReconciled);
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import uuid
import time
from enum import Enum
from typing import List, Dict

class WalletStatus(Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    UNDER_REVIEW = "UNDER_REVIEW"

class Wallet:
    def __init__(self, wallet_id: str, owner_name: str, initial_balance: float, currency: str):
        self.wallet_id = wallet_id
        self.owner_name = owner_name
        self.balance = initial_balance
        self.held_amount = 0.0
        self.version = 1
        self.currency = currency
        self.status = WalletStatus.ACTIVE

    @property
    def available_balance(self) -> float:
        return self.balance - self.held_amount

    def compare_and_swap_balance(self, old_bal: float, new_bal: float, version: int) -> bool:
        if self.balance == old_bal and self.version == version:
            self.balance = new_bal
            self.version += 1
            return True
        return False

    def compare_and_swap_hold(self, old_hold: float, new_hold: float, version: int) -> bool:
        if self.held_amount == old_hold and self.version == version:
            self.held_amount = new_hold
            self.version += 1
            return True
        return False

class LedgerEntry:
    def __init__(self, debit_wallet_id: str, credit_wallet_id: str, amount: float, reference_id: str):
        self.entry_id = str(uuid.uuid4())
        self.debit_wallet_id = debit_wallet_id
        self.credit_wallet_id = credit_wallet_id
        self.amount = amount
        self.reference_id = reference_id
        self.timestamp = int(time.time() * 1000)

class WalletService:
    def __init__(self):
        self.wallets: Dict[str, Wallet] = {}
        self.ledger: List[LedgerEntry] = []
        self.max_occ_retries = 5

    def add_wallet(self, wallet: Wallet):
        self.wallets[wallet.wallet_id] = wallet

    def get_wallet(self, wallet_id: str) -> Wallet:
        return self.wallets.get(wallet_id)

    def transfer(self, from_id: str, to_id: str, amount: float, reference_id: str) -> bool:
        from_wallet = self.wallets.get(from_id)
        to_wallet = self.wallets.get(to_id)

        if not from_wallet or not to_wallet:
            return False

        if from_id == to_id:
            return False  # a self transfer would debit again on every retry

        if not amount > 0:
            return False  # a negative amount would reverse the direction, and NaN fails this test too

        if from_wallet.status != WalletStatus.ACTIVE or to_wallet.status != WalletStatus.ACTIVE:
            return False

        retry = 0
        while retry < self.max_occ_retries:
            from_bal = from_wallet.balance
            from_hold = from_wallet.held_amount
            from_ver = from_wallet.version

            to_bal = to_wallet.balance
            to_ver = to_wallet.version

            if from_bal - from_hold < amount:
                return False  # insufficient active funds, rejected like every other failure

            new_from_bal = from_bal - amount
            new_to_bal = to_bal + amount

            if from_wallet.version == from_ver and to_wallet.version == to_ver:
                if (from_wallet.compare_and_swap_balance(from_bal, new_from_bal, from_ver) and
                        to_wallet.compare_and_swap_balance(to_bal, new_to_bal, to_ver)):
                    entry = LedgerEntry(from_id, to_id, amount, reference_id)
                    self.ledger.append(entry)
                    return True

            retry += 1
            time.sleep(0.01)
        return False

class FraudHoldService:
    def place_hold(self, wallet: Wallet, amount: float) -> bool:
        while True:
            current_hold = wallet.held_amount
            available = wallet.available_balance
            current_ver = wallet.version

            if available < amount:
                return False

            if wallet.compare_and_swap_hold(current_hold, current_hold + amount, current_ver):
                return True

    def release_hold(self, wallet: Wallet, amount: float) -> bool:
        while True:
            current_hold = wallet.held_amount
            current_ver = wallet.version

            if current_hold < amount:
                return False

            if wallet.compare_and_swap_hold(current_hold, current_hold - amount, current_ver):
                return True

class BalanceReconciler:
    def reconcile(self, wallet: Wallet, ledger: List[LedgerEntry], initial_balance: float) -> bool:
        credits = sum(e.amount for e in ledger if e.credit_wallet_id == wallet.wallet_id)
        debits = sum(e.amount for e in ledger if e.debit_wallet_id == wallet.wallet_id)
        expected = initial_balance + credits - debits
        return abs(wallet.balance - expected) < 0.001

if __name__ == '__main__':
    print("=== DIGITAL WALLET ADVANCED DEMO (PYTHON) ===")
    
    wallet_service = WalletService()
    fraud_service = FraudHoldService()
    reconciler = BalanceReconciler()

    alice = Wallet("W_ALICE", "Alice", 500.0, "USD")
    bob = Wallet("W_BOB", "Bob", 250.0, "USD")
    system = Wallet("W_SYSTEM", "System Escrow", 1000.0, "USD")

    wallet_service.add_wallet(alice)
    wallet_service.add_wallet(bob)
    wallet_service.add_wallet(system)

    print("Initial Alice Balance: " + str(alice.balance) + " (v" + str(alice.version) + ")")
    print("Initial Bob Balance: " + str(bob.balance) + " (v" + str(bob.version) + ")")

    print("\\nExecuting OCC Transfer: System -> Alice 150")
    t1 = wallet_service.transfer("W_SYSTEM", "W_ALICE", 150.0, "TX_101")
    print("Transfer Success: " + str(t1))
    print("Alice Balance: " + str(alice.balance) + " (v" + str(alice.version) + ")")

    print("\\nRejecting Self Transfer: Alice -> Alice 50")
    self_transfer = wallet_service.transfer("W_ALICE", "W_ALICE", 50.0, "TX_102")
    print("Self Transfer Success: " + str(self_transfer))
    print("Alice Balance: " + str(alice.balance) + " (v" + str(alice.version) + ")")

    print("\\nRejecting Negative Transfer and Overdraft")
    print("Negative Transfer Success: " + str(wallet_service.transfer("W_ALICE", "W_BOB", -50.0, "TX_103")))
    print("Overdraft Transfer Success: " + str(wallet_service.transfer("W_BOB", "W_ALICE", 9999.0, "TX_104")))
    print("Bob Balance: " + str(bob.balance) + " (v" + str(bob.version) + ")")

    print("\\nPlacing Fraud Hold of 50 on Bob")
    h1 = fraud_service.place_hold(bob, 50.0)
    print("Hold Placed: " + str(h1))
    print("Bob Available: " + str(bob.available_balance))

    print("\\nReconciling ledger...")
    alice_reconciled = reconciler.reconcile(alice, wallet_service.ledger, 500.0)
    print("Alice Reconciled: " + str(alice_reconciled))
`;

export const content: ProblemContent = {
  slug: "92-digital-wallet-advanced",
  variantOf: { slug: "19-digital-wallet", baseTitle: "Digital Wallet", relation: "extension", same: "Both are peer to peer wallet transfers that order the two wallet locks by id in Java and record every completed transfer in an append-only ledger.", changes: ["Adds optimistic concurrency: each `Wallet` carries a `version`, and a transfer that loses a race retries up to `MAX_OCC_RETRIES` times.", "Fraud holds add `heldAmount`, and debits check available balance (`balance - heldAmount`) instead of the full balance.", "Transfers become plain debit and credit `LedgerEntry` rows audited by `BalanceReconciler`, replacing undoable `P2PTransferCommand` objects.", "The base idempotency key cache is not carried over, so a retried `referenceId` posts a second transfer."] },
  quickCard: {
    kind: "lld",
    entities: [
      "WalletService",
      "Wallet",
      "LedgerEntry",
      "FraudHoldService",
      "BalanceReconciler",
      "WalletStatus",
    ],
    patterns: [
      { pattern: "Optimistic concurrency", where: "`Wallet.version` is checked inside `compareAndSwapBalance()`, with bounded retries on conflict." },
      { pattern: "Transaction script", where: "`WalletService.transfer()` runs read, validate, CAS and one ledger append as a single scripted flow." },
      { pattern: "Single responsibility", where: "Transfer, fraud hold and reconciliation live in three separate services." },
    ],
    keyIdea: "Detect conflicts instead of preventing them. Read balance and version, compute, then CAS commit only if the version is unchanged, else retry up to a bound. Holds sit in a separate `heldAmount`, so quarantined money cannot be spent.",
    hazard: "Double-spend and deadlock. In Java a stale read fails the version CAS and retries, and wallets lock in id order so opposite transfers cannot deadlock. A self transfer is rejected up front. Python has no locks.",
    extensions: [
      "Add idempotency keys on `referenceId` so a retried client request cannot post a second transfer.",
      "Give each hold an expiry and a capture step so a fraud review settles or releases funds automatically.",
      "Store the ledger append-only and treat balances as a projection that `BalanceReconciler` verifies.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A client times out and retries the same transfer with the same referenceId. How do you stop the second posting?",
        answer: "WalletService stores referenceId on the LedgerEntry but never reads it. Add a concurrent map keyed by referenceId and claim the key inside the two wallet locks, in the same block that calls compareAndSwapBalance and ledger.add. Doing the claim before the locks would let two retries both pass. Only record the key when the transfer commits, so a false result from exhausted retries can still be tried again. The cost is a map that needs expiry.",
        level: "senior",
      },
      {
        question: "Show the exact interleaving where a fraud hold is missed by a transfer.",
        answer: "transfer reads balance, then heldAmount, then version, as three separate synchronized calls. If placeHold lands between the hold read and the version read, the version already includes that hold, so the later version check passes while the funds check used the old hold. The transfer then spends quarantined money. Add a synchronized snapshot method on Wallet that returns balance, hold and version together, or read the version first so any later change fails the check.",
        level: "staff",
      },
      {
        question: "Wallet balances are doubles. What goes wrong, and what changes if you switch to long minor units?",
        answer: "Repeated additions of values such as 0.1 drift, and BalanceReconciler.reconcile hides that drift behind its 0.001 tolerance, so a real bug of a fraction of a cent passes the audit. Switch balance, heldAmount and LedgerEntry.amount to long cents. compareAndSwapBalance then compares exact integers, and reconcile can require equality. The change touches Wallet, FraudHoldService and every caller that passes dollars, so add one conversion at the API edge. Currency is also never compared between two wallets.",
        level: "staff",
      },
      {
        question: "transfer now returns false for a bad amount or low funds. What does the caller lose, and what input is still unchecked?",
        answer: "WalletService.transfer rejects amounts at or below zero and NaN, and returns false for insufficient active funds, so every rejection uses one signal. The cost is that the caller cannot tell an overdraft from a suspended wallet or an exhausted OCC retry loop, since all of them are false. Return a result enum with a reason if clients must react differently. Still unchecked are fractional cents, because balances are doubles, and a repeated referenceId, which posts a second transfer.",
        level: "senior",
      },
      {
        question: "Give holds an expiry and a capture step. What in the current classes blocks you?",
        answer: "FraudHoldService works on a single heldAmount number with no hold id, so a release only knows an amount and can free money that belongs to a different hold. Add a Hold record with id, amount and expiry, stored per wallet, and have releaseHold take the id. Capture must lower heldAmount and balance in one step, but compareAndSwapBalance and compareAndSwapHold each change one field, so add a third method on Wallet that changes both under one version bump.",
        level: "senior",
      },
      {
        question: "How do you test retry exhaustion and conservation of money without waiting on sleeps?",
        answer: "For conservation, start two wallets with 10000, release threads from a latch to move one unit each way, then assert the sum is 20000, ledger size equals the success count, and reconcile passes, with a timeout to catch a deadlock. For exhaustion, subclass Wallet so getVersion returns a new value on every call. The re check under the locks then always fails, transfer returns false after MAX_OCC_RETRIES, and the test asserts balances and ledger are unchanged. Extract the sleep so the test does not wait.",
        level: "senior",
      },
      {
        question: "One hot wallet, such as the escrow account, is the source for 50 concurrent transfers. What happens?",
        answer: "Each thread takes a snapshot and then races for the version re check. Only one wins per round, and the rest sleep 10 to 24 milliseconds and retry. A thread that loses five times returns false even though funds are fine, and the caller cannot tell that from a suspended wallet or a self transfer. Return a result enum with a retryable code. For a known hot wallet, skip OCC and take the ordered locks around the whole read and write, which turns waiting into a queue.",
        level: "staff",
      },
    ],
  },
  title: "Digital Wallet (Advanced)",
  order: 92,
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
              <li><strong>Serialized Dynamic Transfers</strong>: Processes transfers with strong transactional consistency across multi-wallet transfers.</li>
              <li><strong>OCC Conflict Protection</strong>: Restricts double-spending by failing/retrying transactions on conflicting version check validations.</li>
              <li><strong>Auditable Double-Entry Ledger</strong>: Every single transaction creates matching Debit and Credit lines synchronously.</li>
              <li><strong>Real-time Fraud Locks</strong>: Dynamically quarantines funds without altering aggregate account registers until review completion.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Architecture & Schema",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A wallet service drives transfers over versioned wallets, writing one double-entry ledger record per move, while a fraud service places holds and a reconciler audits balances against the ledger. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Digital Wallet (Advanced)  ·  UML Class Diagram
========================================================================================================================

                                                               ┌─────────────────────────────────────────────────────────┐
                                                               │                      WalletService                      │
                                                               ├─────────────────────────────────────────────────────────┤
                                                               │ - wallets: Map<String, Wallet>                          │
                                                               │ - ledger: List<LedgerEntry>                             │
                                                               │ - MAX_OCC_RETRIES: final int                            │
                                                               ├─────────────────────────────────────────────────────────┤
                                                               │ + transfer(fromId, toId, amount, ref)  «AHA CAS retry»  │
                                                               │ + getLedger()                                           │
                                                               └────────────────────────────┬────────────────────────────┘
                                                                                            │
                                 ┌──────────────────────────────────────────────────────────┴──┬───────────────────────────────────────────────────────┐
                                 │ mutates (OCC)                                               │ holds funds                                           │ audits
                                 ▼                                                             ▼                                                       ▼
  ┌─────────────────────────────────────────────────────────────┐      ┌───────────────────────────────────────────────┐      ┌────────────────────────────────────────────────┐
  │                           Wallet                            │      │               FraudHoldService                │      │               BalanceReconciler                │
  ├─────────────────────────────────────────────────────────────┤      ├───────────────────────────────────────────────┤      ├────────────────────────────────────────────────┤
  │ - walletId, ownerName, currency: String                     │      │ + placeHold(wallet, amount)  «hold != spend»  │      │ + reconcile(wallet, ledger, initial)  «audit»  │
  │ - balance, heldAmount: double                               │      │ + releaseHold(wallet, amount)                 │      └────────────────────────────────────────────────┘
  │ - version: int  status: WalletStatus                        │      └───────────────────────────────────────────────┘
  ├─────────────────────────────────────────────────────────────┤
  │ + compareAndSwapBalance(old, new, ver)  «AHA OCC»           │
  │ + compareAndSwapHold(old, new, ver)  getAvailableBalance()  │
  └─────────────────────────────────────────────────────────────┘
                                                                                            one debit/credit record per transfer; status gates activity
                                                                   ┌────────────────────────┴────────────────────────┐
                                                                   │                                                 │
                                                                   ▼                                                 ▼
                                             ┌──────────────────────────────────────────┐          ┌──────────────────────────────────┐
                                             │               LedgerEntry                │          │               enum               │
                                             ├──────────────────────────────────────────┤          │           WalletStatus           │
                                             │ - entryId, referenceId: String           │          ├──────────────────────────────────┤
                                             │ - debitWalletId, creditWalletId: String  │          │ ACTIVE  SUSPENDED  UNDER_REVIEW  │
                                             │ - amount: double  timestamp: long        │          └──────────────────────────────────┘
                                             └──────────────────────────────────────────┘

  AHA: OCC over locking. Read {balance, version}, compute, then CAS commit ONLY if version unchanged; else retry (bounded).
  Lock wallets in a consistent id order to avoid the classic two-transfer deadlock, then append ONE double-entry record.
  HOLD != SPEND: availableBalance = balance - heldAmount. Transfers check available; total + ledger stay untouched until release.

  Legend:   ──▶ association    CAS = compare-and-set    OCC = optimistic concurrency    «enum» = value set
`} />
          <ul>
            <li><strong>Wallet</strong>: Carries balance, held amount, status, and a version used for optimistic concurrency via compare-and-swap.</li>
            <li><strong>WalletService and LedgerEntry</strong>: Run the retrying CAS transfer and append an immutable debit/credit record per transfer.</li>
            <li><strong>FraudHoldService and BalanceReconciler</strong>: Quarantine funds without changing the balance, and verify each balance equals initial plus credits minus debits.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Optimistic Concurrency, Double-Entry & Hold Accounting",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A wallet must never lose or invent money under concurrent transfers. The design leans on three ideas: version-checked writes, a double-entry ledger, and a separation between total balance and available balance.</p>
          <h3>Optimistic Concurrency Control</h3>
          <p>Rather than locking a hot wallet for the duration of a transfer, each wallet carries a version number. A transfer reads balances and versions, computes the new balances, then commits with compare-and-swap that only succeeds if the version is unchanged. The aha moment is that conflicts are detected rather than prevented: if another transaction slipped in first, the version moved, the CAS fails, and the operation simply retries with fresh reads up to a bounded number of attempts. Under low contention this is far cheaper than pessimistic locking.</p>
          <h3>Deadlock-Free Ordering And Double Entry</h3>
          <p>A transfer touches two wallets, so a consistent lock ordering by wallet id prevents the classic deadlock where two transfers grab the same pair in opposite order. On success the engine appends exactly one ledger entry naming the debit and credit wallets, which keeps the books balanced by construction and makes every movement auditable.</p>
          <h3>Holds Versus Balance</h3>
          <p>Fraud holds quarantine funds without moving them. The wallet tracks a held amount separately, and available balance is total minus held. A transfer validates against available balance, so quarantined money cannot be spent, yet the total and the ledger stay untouched until a hold is explicitly released. Reconciliation then proves integrity by recomputing each balance from the ledger and comparing within a tiny epsilon.</p>
          <ol>
            <li>Read balances and versions for both wallets.</li>
            <li>Validate the debit against available balance, not total.</li>
            <li>Commit both sides with compare-and-swap, retrying on version conflict.</li>
            <li>Append one double-entry ledger record, and reconcile on demand.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Core Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Optimistic Concurrency Control (OCC)</strong>: Avoids heavy lock contention on high-load wallets by comparing versions during writes, ensuring microsecond updates under parallel transactions.</li>
            <li><strong>Transaction Script Pattern</strong>: Orchestrates double-entry ledger entries and CAS statements under single transaction scopes.</li>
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
          <h3>Transaction CAS Loop Flow</h3>
          <ol>
            <li><strong>Read Phase</strong>: Query current wallet balances, hold levels, and version offsets.</li>
            <li><strong>Validate Available Funds</strong>: Ensure <code>Balance - Held &gt;= TransferAmount</code>.</li>
            <li><strong>Compare-And-Swap Step</strong>: Perform atomic check-and-write. If version mismatch occurs, increment retry count and restart loop.</li>
            <li><strong>Double-Entry Commit</strong>: Append synchronized matching credit and debit entries to the ledger storage.</li>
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
          <p>Every <code>Wallet</code> carries four mutable fields: <code>balance</code>, <code>heldAmount</code>, <code>version</code> and <code>status</code>. <code>transfer()</code> changes the balance of two wallets at once, <code>placeHold()</code> and <code>releaseHold()</code> change <code>heldAmount</code>, and both kinds of change bump <code>version</code>. <code>WalletService</code> adds a wallet registry and an append-only ledger that every successful transfer writes to, and <code>BalanceReconciler</code> reads a wallet and the ledger together.</p>
          <ul>
            <li>Double spend. Alice holds 500 and two transfers of 400 start together. Both read a balance of 500 and both pass the funds check, so without a guard both debit and she ends at minus 300. With the version check the second swap fails, the loop retries with fresh reads, sees 100 and refuses.</li>
            <li>Deadlock. A transfer from W_ALICE to W_BOB and one from W_BOB to W_ALICE start together. If each thread locked its own source wallet first, each would wait forever for the wallet the other holds.</li>
            <li>Hold versus spend. A fraud hold lands after an in-flight transfer has already passed its funds check, so the transfer spends money that was just quarantined.</li>
            <li>Books versus balance. A reader that reconciles a wallet in the middle of a transfer can see the new balance before the ledger entry exists, and report a mismatch that is not real.</li>
          </ul>
          <h3>The Guard In Each Language</h3>
          <p>Java combines optimistic reads with short pessimistic commits. Every <code>Wallet</code> accessor and both swap methods are <code>synchronized</code> on the wallet, so each read and each compare-and-swap is atomic and visible to other threads. <code>transfer()</code> first reads a snapshot of balance, hold and version without holding a lock and validates the funds against it. It then locks both wallets in <code>walletId</code> order, re-checks both versions, applies both swaps and appends the ledger entry before releasing. Taking the locks in id order is the <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link> rule, because opposite transfers always contend for the same wallet first and so cannot deadlock. A version mismatch sends the loop to a randomized sleep of 10 to 24 milliseconds and another attempt, up to <code>MAX_OCC_RETRIES</code> of 5, after which <code>transfer()</code> returns false. <code>transfer()</code> returns false for a self transfer before it reads any state, so the two wallets are always distinct, and their swaps cannot fail once the versions have been re-checked under both locks. The registry is a <code>ConcurrentHashMap</code> and the ledger is a <code>CopyOnWriteArrayList</code>, which makes every append safe and every iteration stable, at the cost of copying the whole array on each append. <code>placeHold()</code> and <code>releaseHold()</code> take no lock beyond the wallet monitor and simply retry their swap in a loop, which always makes progress because a failed swap means another thread succeeded.</p>
          <p>TypeScript relies on the single-threaded event loop. <code>transfer()</code> and the hold methods are synchronous, so nothing can change a wallet between the snapshot and the swaps, and the version check always passes. The retry loop therefore never fires because of a genuine conflict, and the OCC machinery earns its keep only if balance updates become asynchronous, for example by awaiting a database, at which point an interleaving between the read and the write becomes possible. There is no deadlock to avoid, and state is not shared across Worker threads or Node processes.</p>
          <p>The Python blueprint has no locks, and it is not safe for threads even though its method names promise compare-and-swap. <code>compare_and_swap_balance()</code> checks the old value and the version and then writes, with nothing making those steps one unit. More importantly, <code>transfer()</code> calls the debit swap and the credit swap as two separate calls with no lock between them, so a thread can debit the sender, lose the credit swap to a concurrent change on the receiver, and leave the money subtracted and never added. The retry loop then debits again. A multithreaded test that moves small amounts between two wallets reliably fails to conserve the total money. The fix mirrors Java, which is one <code>threading.Lock</code> per wallet acquired in wallet id order around the version re-check, both swaps and the ledger append. Under <code>asyncio</code> the same code is safe for the reason given for TypeScript.</p>
          <p>All three blueprints reject a transfer whose source and destination are the same wallet. Without that check the first swap would debit and bump the version, the second swap would then fail, and every retry would debit again, so a 50 transfer on a balance of 500 would return false and leave 250 with nothing credited. The driver shows the rejection, with the balance and version unchanged.</p>
          <h3>What The Blueprint Does Not Guard</h3>
          <p>Several gaps remain even in the Java version, and each has a standard production answer.</p>
          <ul>
            <li>Torn snapshot. The snapshot reads balance, hold and version in three separate calls with the version last. A hold placed between the hold read and the version read is invisible to the later version check, so the transfer validates against a stale hold and can spend quarantined money. <code>placeHold()</code> has the mirror problem with a concurrent debit. Reading the version first, or returning all fields from one synchronized snapshot method, closes the gap.</li>
            <li>Status checked outside the lock. <code>transfer()</code> tests <code>status</code> before locking and <code>setStatus()</code> does not bump the version, so a wallet suspended mid-transfer can still be debited. Production keeps status inside the versioned row and checks it in the same transaction.</li>
            <li>No idempotency. The <code>referenceId</code> is stored on the ledger entry but never consulted, so a client retry of the same request posts a second transfer. Production enforces a unique constraint on the reference and returns the stored outcome.</li>
            <li>Balances and ledger are separate in-memory structures with no shared transaction, so a failure between the swaps and the append leaves them out of step, and everything is local to one process. Production performs both inside one database transaction, either locking the two rows in id order or using a conditional update that matches the expected version and available funds and checks the affected row count, with the ledger insert in the same transaction.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>Create two wallets with 10000 each and release several threads together that repeatedly transfer one unit in both directions between them. After all threads finish, assert that the two balances still sum to 20000, that neither is negative, that the number of successful transfers equals the ledger size, and that reconciliation passes for both wallets. Add a timeout so a missing lock ordering shows up as a hang instead of passing silently. Removing the synchronized blocks from the Java transfer, locking in argument order instead of id order, or running the Python blueprint as written, fails one of these checks.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating retry loops, CAS, double entry ledger logs, and reconciliation audits in Java, TypeScript, and Python.</p>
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
          <p>An advanced wallet couples optimistic concurrency, a double-entry ledger, and fund holds, so it connects to payment, ledger, and splitting designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/103-banking-ledger" className="content-internal-link">Banking Ledger</Link> shares the double-entry invariant and reconciliation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/93-multi-currency" className="content-internal-link">Multi-Currency Accounts</Link> extends wallets across currencies and conversion.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> shares balance bookkeeping across accounts.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates transfer, hold, and reconciliation services.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem & Consistency Models</Link> underpins optimistic concurrency control with versions.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimWallet {
  id: string;
  name: string;
  balance: number;
  held: number;
  version: number;
  status: "ACTIVE" | "SUSPENDED" | "UNDER_REVIEW";
}

interface SimLedger {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  ref: string;
  time: string;
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn" | "error";
}

function Simulator() {
  const [wallets, setWallets] = useState<SimWallet[]>([
    { id: "W1", name: "Alice Dev", balance: 500.00, held: 0.00, version: 1, status: "ACTIVE" },
    { id: "W2", name: "Bob Trader", balance: 250.00, held: 50.00, version: 1, status: "ACTIVE" },
    { id: "W3", name: "System Escrow", balance: 1000.00, held: 0.00, version: 1, status: "ACTIVE" }
  ]);

  const [ledger, setLedger] = useState<SimLedger[]>([
    { id: "TX_1001", fromId: "W3", toId: "W1", amount: 150.00, ref: "Escrow Grant", time: "13:40:00" },
    { id: "TX_1002", fromId: "W3", toId: "W2", amount: 50.00, ref: "Escrow Grant", time: "13:42:00" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Digital wallet ledger initialized. Balances synced.", type: "info" }
  ]);

  // Form states
  const [sourceId, setSourceId] = useState<string>("W1");
  const [destId, setDestId] = useState<string>("W2");
  const [transferAmount, setTransferAmount] = useState<number>(50);
  const [holdAmount, setHoldAmount] = useState<number>(30);
  const [holdWalletId, setHoldWalletId] = useState<string>("W1");

  const addLog = (message: string, type: "info" | "success" | "warn" | "error" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Perform Double-Entry Transfer with OCC Visualizer
  const handleTransfer = () => {
    addLog(`Initiating OCC Transfer: ${sourceId} ──► ${destId} ($${transferAmount})`, "info");

    if (sourceId === destId) {
      addLog("Source wallet and destination wallet cannot be identical.", "error");
      return;
    }

    const src = wallets.find(w => w.id === sourceId)!;
    const dst = wallets.find(w => w.id === destId)!;

    if (src.balance - src.held < transferAmount) {
      addLog(`Aborted: Wallet ${sourceId} has insufficient active available balance.`, "error");
      return;
    }

    // Simulate CAS Lock & Version comparison
    const srcOldVer = src.version;
    const dstOldVer = dst.version;

    addLog(`Read Phase completed. Versions: [${src.id} v${srcOldVer}], [${dst.id} v${dstOldVer}]`, "info");

    setTimeout(() => {
      // Execute Compare And Swap
      setWallets(prev => {
        const activeSrc = prev.find(w => w.id === sourceId)!;
        const activeDst = prev.find(w => w.id === destId)!;

        // Perform validation check
        if (activeSrc.version !== srcOldVer || activeDst.version !== dstOldVer) {
          addLog("🚨 CAS Mismatch Conflict detected! Another thread mutated database first.", "error");
          addLog("Retrying transaction sequence with fresh version read...", "warn");
          return prev;
        }

        addLog("CAS Check Succeeded. Writing changes and incrementing versions.", "success");

        return prev.map(w => {
          if (w.id === sourceId) {
            return { ...w, balance: w.balance - transferAmount, version: w.version + 1 };
          }
          if (w.id === destId) {
            return { ...w, balance: w.balance + transferAmount, version: w.version + 1 };
          }
          return w;
        });
      });

      const txId = `TX_${Math.floor(1000 + Math.random() * 9000)}`;
      const time = new Date().toTimeString().split(" ")[0];

      setLedger(prev => [
        { id: txId, fromId: sourceId, toId: destId, amount: transferAmount, ref: "Transfer", time },
        ...prev
      ]);
      addLog(`Double-entry recorded: Debit ${sourceId} -$${transferAmount} | Credit ${destId} +$${transferAmount}`, "success");
    }, 400);
  };

  // Concurrency Conflict Simulation
  const simulateConcurrencyConflicts = () => {
    addLog("⚡ High Concurrency Triggered: Submitting 3 parallel payments from W1 simultaneously!", "warn");

    // Capture initial shared read state
    const src = wallets.find(w => w.id === "W1")!;
    const dst = wallets.find(w => w.id === "W2")!;
    const initialVersion = src.version;

    addLog(`All 3 parallel requests read Version: W1 = v${initialVersion}`, "info");

    // Request 1: Succeeds
    setTimeout(() => {
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version === initialVersion) {
          addLog("Thread 1: W1 version verified. Debit -$10 succeeded. v1 ──► v2.", "success");
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 100);

    // Request 2: Mismatch & Retries
    setTimeout(() => {
      addLog("Thread 2 check: Expecting W1 version v1...", "info");
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version !== initialVersion) {
          addLog(`🚨 Thread 2 Conflict! Found v${active.version}. Retrying and applying transaction dynamically...`, "error");
          // retry logic updates
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 300);

    // Request 3: Mismatch & Retries
    setTimeout(() => {
      addLog("Thread 3 check: Expecting W1 version v1...", "info");
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version !== initialVersion) {
          addLog(`🚨 Thread 3 Conflict! Found v${active.version}. Auto-reconciling transaction values.`, "error");
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 500);
  };

  // Fraud Hold Placement
  const handlePlaceHold = () => {
    const target = wallets.find(w => w.id === holdWalletId)!;
    if (target.balance - target.held < holdAmount) {
      addLog("Hold rejected: Target wallet has insufficient available balance.", "error");
      return;
    }

    setWallets(prev => prev.map(w => {
      if (w.id === holdWalletId) {
        return { ...w, held: w.held + holdAmount, version: w.version + 1 };
      }
      return w;
    }));
    addLog(`Quarantine Hold of $${holdAmount} locked on ${holdWalletId}. Total balance unchanged. Available balance decreased.`, "warn");
  };

  const handleReleaseHold = () => {
    const target = wallets.find(w => w.id === holdWalletId)!;
    if (target.held < holdAmount) {
      addLog("Hold release rejected: Target held amount is less than release amount.", "error");
      return;
    }

    setWallets(prev => prev.map(w => {
      if (w.id === holdWalletId) {
        return { ...w, held: w.held - holdAmount, version: w.version + 1 };
      }
      return w;
    }));
    addLog(`Released Hold of $${holdAmount} on ${holdWalletId}. Available funds restored.`, "success");
  };

  // Audit Reconciliation Checks
  const handleReconcile = () => {
    addLog("Executing Balance Reconciliation Check...", "info");
    let isConsistent = true;

    wallets.forEach(wallet => {
      // Calculate ledger offset: Net transfers in - out
      const totalCredit = ledger
        .filter(l => l.toId === wallet.id)
        .reduce((sum, l) => sum + l.amount, 0);

      const totalDebit = ledger
        .filter(l => l.fromId === wallet.id)
        .reduce((sum, l) => sum + l.amount, 0);

      const netDelta = totalCredit - totalDebit;

      // Escrow grant offset
      let initialOffset = 0;
      if (wallet.id === "W1") initialOffset = 350;
      if (wallet.id === "W2") initialOffset = 200;
      if (wallet.id === "W3") initialOffset = 1200;

      const calculatedBalance = initialOffset + netDelta;

      if (Math.abs(wallet.balance - calculatedBalance) > 0.01) {
        isConsistent = false;
        addLog(`❌ Audit mismatch on wallet ${wallet.id}! Ledger expected: $${calculatedBalance}, Found: $${wallet.balance}`, "error");
      }
    });

    if (isConsistent) {
      addLog("✓ Double-entry Ledger Reconciliation Succeeded! Zero variance verified.", "success");
    }
  };

  const handleReset = () => {
    setWallets([
      { id: "W1", name: "Alice Dev", balance: 500.00, held: 0.00, version: 1, status: "ACTIVE" },
      { id: "W2", name: "Bob Trader", balance: 250.00, held: 50.00, version: 1, status: "ACTIVE" },
      { id: "W3", name: "System Escrow", balance: 1000.00, held: 0.00, version: 1, status: "ACTIVE" }
    ]);
    setLedger([
      { id: "TX_1001", fromId: "W3", toId: "W1", amount: 150.00, ref: "Escrow Grant", time: "13:40:00" },
      { id: "TX_1002", fromId: "W3", toId: "W2", amount: 50.00, ref: "Escrow Grant", time: "13:42:00" }
    ]);
    setLogs([{ time: "13:50:00", message: "Digital wallet ledger initialized. Balances synced.", type: "info" }]);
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

      {/* Header Banner */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#3b82f6" }}>❖</span> Fintech Core Digital Wallet Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Optimistic Concurrency Control (OCC) triggers, double-entry ledger audits, and real-time fraud locks.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleReconcile} style={{
            background: "rgba(59, 130, 246, 0.15)", border: "1px solid rgba(59, 130, 246, 0.3)", color: "#60a5fa", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>✓ Audit Ledger</button>
          <button onClick={handleReset} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Wallet</button>
        </div>
      </div>

      {/* Main wallets grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
        {wallets.map(wallet => (
          <div key={wallet.id} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            transition: "all 0.3s"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#fff" }}>{wallet.name}</h4>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>ID: {wallet.id}</span>
              </div>
              <span style={{
                background: "rgba(59, 130, 246, 0.12)",
                color: "#60a5fa",
                fontSize: "0.75rem",
                padding: "2px 6px",
                borderRadius: "4px",
                fontFamily: "monospace"
              }}>ver: {wallet.version}</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                <span style={{ color: "#94a3b8" }}>Total Balance:</span>
                <span style={{ fontWeight: "bold", color: "#fff" }}>${wallet.balance.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                <span style={{ color: "#94a3b8" }}>Fraud holds:</span>
                <span style={{ color: wallet.held > 0 ? "#f87171" : "#64748b", fontWeight: "bold" }}>-${wallet.held.toFixed(2)}</span>
              </div>
              <div style={{ height: "1px", background: "rgba(255,255,255,0.06)", margin: "4px 0" }}></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", fontWeight: "bold" }}>
                <span style={{ color: "#60a5fa" }}>Available Funds:</span>
                <span style={{ color: "#4ade80" }}>${(wallet.balance - wallet.held).toFixed(2)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Control Widgets Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Actions */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Transfer Funds Widget */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#60a5fa", margin: "0 0 12px 0", fontWeight: 650 }}>💸 Execute Balance Transfer (OCC CAS)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Debtor Source:</label>
                <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Creditor Dest:</label>
                <select value={destId} onChange={(e) => setDestId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Amt ($):</label>
                <input type="number" value={transferAmount} onChange={(e) => setTransferAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
              <button onClick={handleTransfer} style={{
                flex: 1, background: "#3b82f6", border: "none", borderRadius: "8px", color: "#fff", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Submit OCC Transfer</button>

              <button onClick={simulateConcurrencyConflicts} style={{
                background: "rgba(234, 179, 8, 0.12)", border: "1px solid rgba(234, 179, 8, 0.3)", borderRadius: "8px", color: "#fbbf24", padding: "10px 16px", cursor: "pointer", fontWeight: "bold"
              }}>⚡ Simulate Concurrency Conflict</button>
            </div>
          </div>

          {/* Fraud Holds Widget */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#60a5fa", margin: "0 0 12px 0", fontWeight: 650 }}>🔒 Fraud Quarantine Holds</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Wallet under review:</label>
                <select value={holdWalletId} onChange={(e) => setHoldWalletId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Quarantine Amt ($):</label>
                <input type="number" value={holdAmount} onChange={(e) => setHoldAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
              <button onClick={handlePlaceHold} style={{
                flex: 1, background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "8px", color: "#f87171", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Apply Fraud Hold</button>
              <button onClick={handleReleaseHold} style={{
                flex: 1, background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", borderRadius: "8px", color: "#4ade80", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Release Held Funds</button>
            </div>
          </div>

        </div>

        {/* Right Side: Ledger & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>

          {/* Double entry ledger registry */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            height: "180px",
            overflowY: "auto"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#60a5fa", margin: "0 0 10px 0", fontWeight: 650 }}>🗒️ Double-Entry Ledger Book</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {ledger.map(tx => (
                <div key={tx.id} style={{
                  background: "rgba(255,255,255,0.01)",
                  border: "1px solid rgba(255,255,255,0.04)",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  fontSize: "0.75rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ color: "#60a5fa", fontWeight: "bold" }}>{tx.id}</span>
                    <span style={{ color: "#94a3b8", marginLeft: "6px" }}>{tx.ref}</span>
                    <div style={{ color: "#64748b", marginTop: "2px" }}>Debited: {tx.fromId} | Credited: {tx.toId}</div>
                  </div>
                  <span style={{ fontWeight: "bold", color: "#4ade80" }}>${tx.amount.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Core system terminal logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "180px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Wallet Engine Daemon Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear</button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === "success" ? "#4ade80" : log.type === "error" ? "#f87171" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
                }}>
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
