"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Crypto Exchange";
export const summary = "Design a cryptocurrency exchange supporting order book trading, hot/cold wallet architecture, block confirmation tracking, and withdrawal security controls.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Hot/Cold Wallet, Block Confirmation";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum TransactionStatus {
    PENDING_CONFIRMATION, CONFIRMED, REJECTED, PENDING_MANUAL_AUDIT, COMPLETED
}

class DepositTransaction {
    private final String id;
    private final String userId;
    private final double amount;
    private final String txHash;
    private int confirmations;
    private TransactionStatus status;

    public DepositTransaction(String userId, double amount, String txHash) {
        this.id = UUID.randomUUID().toString().substring(0, 8);
        this.userId = userId;
        this.amount = amount;
        this.txHash = txHash;
        this.confirmations = 0;
        this.status = TransactionStatus.PENDING_CONFIRMATION;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public double getAmount() { return amount; }
    public String getTxHash() { return txHash; }
    public int getConfirmations() { return confirmations; }
    public TransactionStatus getStatus() { return status; }

    public void incrementConfirmations(int targetConfirmations) {
        if (this.status != TransactionStatus.PENDING_CONFIRMATION) return;
        this.confirmations++;
        if (this.confirmations >= targetConfirmations) {
            this.status = TransactionStatus.CONFIRMED;
        }
    }
}

class WithdrawalRequest {
    private final String id;
    private final String userId;
    private final double amount;
    private final String targetAddress;
    private TransactionStatus status;

    public WithdrawalRequest(String userId, double amount, String targetAddress) {
        this.id = "WTH_" + UUID.randomUUID().toString().substring(0, 8);
        this.userId = userId;
        this.amount = amount;
        this.targetAddress = targetAddress;
        this.status = amount > 1.0 ? TransactionStatus.PENDING_MANUAL_AUDIT : TransactionStatus.PENDING_CONFIRMATION;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public double getAmount() { return amount; }
    public String getTargetAddress() { return targetAddress; }
    public TransactionStatus getStatus() { return status; }
    public void setStatus(TransactionStatus status) { this.status = status; }
}

class ExchangeWalletSystem {
    private double hotWalletBalance = 2.0; // Liquidity pool (e.g. BTC)
    private double coldWalletBalance = 98.0; // offline custody
    private static final double HOT_WALLETS_CAP = 10.0; // Max allowed hot liquidity
    
    public double getHotWalletBalance() { return hotWalletBalance; }
    public double getColdWalletBalance() { return coldWalletBalance; }

    public synchronized void creditHotWallet(double amount) {
        this.hotWalletBalance += amount;
        // Sweep check: auto sweep to cold if it exceeds cap
        if (this.hotWalletBalance > HOT_WALLETS_CAP) {
            double excess = this.hotWalletBalance - 2.0; // Keep 2.0 BTC base liquidity
            sweepToCold(excess);
        }
    }

    public synchronized boolean debitHotWallet(double amount) {
        if (this.hotWalletBalance < amount) return false;
        this.hotWalletBalance -= amount;
        return true;
    }

    private void sweepToCold(double amount) {
        this.hotWalletBalance -= amount;
        this.coldWalletBalance += amount;
        System.out.println("SWEEP DAEMON: Swept " + amount + " BTC to Offline Cold custody vault.");
    }

    public synchronized void withdrawFromCold(double amount) {
        if (this.coldWalletBalance < amount) {
            throw new IllegalArgumentException("Cold vault liquidity overflow");
        }
        this.coldWalletBalance -= amount;
        this.hotWalletBalance += amount;
    }
}

class DepositMonitor {
    private final List<DepositTransaction> activeDeposits = new CopyOnWriteArrayList<>();
    private final Set<String> seenTxHashes = ConcurrentHashMap.newKeySet();
    private final Map<String, Double> userBalances = new ConcurrentHashMap<>();
    private static final int TARGET_CONFIRMATIONS = 6;
    private final ExchangeWalletSystem walletSystem;

    public DepositMonitor(ExchangeWalletSystem walletSystem) {
        this.walletSystem = walletSystem;
    }

    // Idempotent on txHash: a repeat report of the same chain transaction is ignored
    public boolean registerDeposit(String userId, double amount, String txHash) {
        if (!seenTxHashes.add(txHash)) return false;
        activeDeposits.add(new DepositTransaction(userId, amount, txHash));
        return true;
    }

    public void onNewBlockMined() {
        for (DepositTransaction tx : activeDeposits) {
            if (tx.getStatus() == TransactionStatus.PENDING_CONFIRMATION) {
                tx.incrementConfirmations(TARGET_CONFIRMATIONS);
                if (tx.getStatus() == TransactionStatus.CONFIRMED) {
                    // Credit user balance atomically
                    userBalances.merge(tx.getUserId(), tx.getAmount(), Double::sum);
                    // Credit Hot Wallet liquidity
                    walletSystem.creditHotWallet(tx.getAmount());
                }
            }
        }
    }

    public double getUserBalance(String userId) {
        return userBalances.getOrDefault(userId, 0.0);
    }

    public Map<String, Double> getUserBalances() { return userBalances; }
    public List<DepositTransaction> getActiveDeposits() { return activeDeposits; }
}

class WithdrawalService {
    private final ExchangeWalletSystem walletSystem;
    private final Map<String, Double> userBalances;
    private final List<WithdrawalRequest> requests = new CopyOnWriteArrayList<>();

    public WithdrawalService(ExchangeWalletSystem walletSystem, Map<String, Double> userBalances) {
        this.walletSystem = walletSystem;
        this.userBalances = userBalances;
    }

    public boolean requestWithdrawal(String userId, double amount, String targetAddress) {
        double currentBal = userBalances.getOrDefault(userId, 0.0);
        if (currentBal < amount) return false;

        // Deduct balance instantly to lock fund availability
        userBalances.put(userId, currentBal - amount);

        WithdrawalRequest req = new WithdrawalRequest(userId, amount, targetAddress);
        requests.add(req);

        if (req.getStatus() == TransactionStatus.PENDING_CONFIRMATION) {
            // Process automatically from hot wallet
            if (walletSystem.debitHotWallet(amount)) {
                req.setStatus(TransactionStatus.COMPLETED);
            } else {
                req.setStatus(TransactionStatus.PENDING_MANUAL_AUDIT); // Hot wallet dry-out fallback
            }
        }
        return true;
    }

    // Returns true only when the payout was actually debited, otherwise the request stays pending for audit.
    public boolean approveManualWithdrawal(String requestId) {
        for (WithdrawalRequest req : requests) {
            if (req.getId().equals(requestId) && req.getStatus() == TransactionStatus.PENDING_MANUAL_AUDIT) {
                boolean paid = walletSystem.debitHotWallet(req.getAmount());
                if (!paid) {
                    // Replenish hot wallet from cold storage, then try the debit again
                    walletSystem.withdrawFromCold(req.getAmount());
                    paid = walletSystem.debitHotWallet(req.getAmount());
                }
                if (paid) {
                    req.setStatus(TransactionStatus.COMPLETED);
                }
                return paid;
            }
        }
        return false;
    }

    public List<WithdrawalRequest> getRequests() { return requests; }
}

public class Main {
    public static void main(String[] args) {
        ExchangeWalletSystem walletSystem = new ExchangeWalletSystem();
        DepositMonitor depositMonitor = new DepositMonitor(walletSystem);
        WithdrawalService withdrawalService = new WithdrawalService(walletSystem, depositMonitor.getUserBalances());

        System.out.println("=== INITIAL BALANCES ===");
        System.out.println("Hot Wallet: " + walletSystem.getHotWalletBalance() + " BTC");
        System.out.println("Cold Wallet: " + walletSystem.getColdWalletBalance() + " BTC");

        System.out.println("\\n=== DEPOSIT PROCESS ===");
        depositMonitor.registerDeposit("alice", 9.0, "0xdeposit_hash");
        boolean duplicateAccepted = depositMonitor.registerDeposit("alice", 9.0, "0xdeposit_hash");
        System.out.println("Same txHash reported again, accepted: " + duplicateAccepted);

        for (int block = 1; block <= 6; block++) {
            depositMonitor.onNewBlockMined();
            System.out.println("Block " + block + " mined. Alice Balance: " + depositMonitor.getUserBalance("alice") + " BTC | Hot Wallet: " + walletSystem.getHotWalletBalance() + " BTC");
        }

        System.out.println("Cold Wallet Balance: " + walletSystem.getColdWalletBalance() + " BTC");

        System.out.println("\\n=== AUTOMATED WITHDRAWAL ===");
        System.out.println("Alice requests 0.5 BTC withdrawal...");
        withdrawalService.requestWithdrawal("alice", 0.5, "address_xyz");
        System.out.println("Alice balance: " + depositMonitor.getUserBalance("alice") + " BTC | Hot Wallet: " + walletSystem.getHotWalletBalance() + " BTC");

        System.out.println("\\n=== LARGE WITHDRAWAL (AUDIT FLOW) ===");
        System.out.println("Alice requests 2.5 BTC withdrawal...");
        withdrawalService.requestWithdrawal("alice", 2.5, "address_abc");
        
        for (WithdrawalRequest req : withdrawalService.getRequests()) {
            System.out.println("Request: " + req.getId() + " | Amount: " + req.getAmount() + " | Status: " + req.getStatus());
            if (req.getStatus() == TransactionStatus.PENDING_MANUAL_AUDIT) {
                System.out.println("Approving " + req.getId() + " manually...");
                boolean paid = withdrawalService.approveManualWithdrawal(req.getId());
                System.out.println("Request Status after audit: " + req.getStatus() + " | Paid: " + paid);
            }
        }

        System.out.println("\\n=== FINAL STATE ===");
        System.out.println("Alice Balance: " + depositMonitor.getUserBalance("alice") + " BTC");
        System.out.println("Hot Wallet: " + walletSystem.getHotWalletBalance() + " BTC");
        System.out.println("Cold Wallet: " + walletSystem.getColdWalletBalance() + " BTC");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum TransactionStatus {
  PENDING_CONFIRMATION = "PENDING_CONFIRMATION",
  CONFIRMED = "CONFIRMED",
  PENDING_MANUAL_AUDIT = "PENDING_MANUAL_AUDIT",
  COMPLETED = "COMPLETED"
}

export interface DepositTransaction {
  id: string;
  userId: string;
  amount: number;
  txHash: string;
  confirmations: number;
  status: TransactionStatus;
}

export interface WithdrawalRequest {
  id: string;
  userId: string;
  amount: number;
  targetAddress: string;
  status: TransactionStatus;
}

export class ExchangeWalletSystem {
  constructor(
    public hotBalance: number = 2.0,
    public coldBalance: number = 98.0,
    private hotCap: number = 10.0
  ) {}

  public creditHot(amount: number, onSweep: (excess: number) => void): void {
    this.hotBalance += amount;
    if (this.hotBalance > this.hotCap) {
      const excess = this.hotBalance - 2.0; // Keep base liquidity in hot
      this.hotBalance -= excess;
      this.coldBalance += excess;
      onSweep(excess);
    }
  }

  public debitHot(amount: number): boolean {
    if (this.hotBalance < amount) return false;
    this.hotBalance -= amount;
    return true;
  }

  public pullFromCold(amount: number): void {
    if (this.coldBalance < amount) throw new Error("Cold liquidity overflow");
    this.coldBalance -= amount;
    this.hotBalance += amount;
  }
}

export class DepositMonitor {
  private activeDeposits: DepositTransaction[] = [];
  private seenTxHashes = new Set<string>();
  public userBalances = new Map<string, number>();
  private readonly TARGET_CONFIRMATIONS = 6;

  constructor(private walletSystem: ExchangeWalletSystem) {}

  // Idempotent on txHash: a repeat report of the same chain transaction is ignored
  public registerDeposit(userId: string, amount: number, txHash: string): boolean {
    if (this.seenTxHashes.has(txHash)) return false;
    this.seenTxHashes.add(txHash);
    this.activeDeposits.push({
      id: Math.random().toString(36).substring(7),
      userId,
      amount,
      txHash,
      confirmations: 0,
      status: TransactionStatus.PENDING_CONFIRMATION
    });
    return true;
  }

  public onNewBlockMined(onSweep: (excess: number) => void): void {
    for (const tx of this.activeDeposits) {
      if (tx.status === TransactionStatus.PENDING_CONFIRMATION) {
        tx.confirmations++;
        if (tx.confirmations >= this.TARGET_CONFIRMATIONS) {
          tx.status = TransactionStatus.CONFIRMED;
          const current = this.userBalances.get(tx.userId) ?? 0;
          this.userBalances.set(tx.userId, current + tx.amount);
          this.walletSystem.creditHot(tx.amount, onSweep);
        }
      }
    }
  }

  public getUserBalance(userId: string): number {
    return this.userBalances.get(userId) ?? 0;
  }

  public getActiveDeposits(): DepositTransaction[] {
    return this.activeDeposits;
  }
}

export class WithdrawalService {
  private requests: WithdrawalRequest[] = [];

  constructor(
    private walletSystem: ExchangeWalletSystem,
    private userBalances: Map<string, number>
  ) {}

  public requestWithdrawal(userId: string, amount: number, targetAddress: string): boolean {
    const balance = this.userBalances.get(userId) ?? 0;
    if (balance < amount) return false;

    this.userBalances.set(userId, balance - amount);

    const status = amount > 1.0 ? TransactionStatus.PENDING_MANUAL_AUDIT : TransactionStatus.PENDING_CONFIRMATION;
    const req: WithdrawalRequest = {
      id: "WTH_" + Math.random().toString(36).substring(7),
      userId,
      amount,
      targetAddress,
      status
    };
    this.requests.push(req);

    if (req.status === TransactionStatus.PENDING_CONFIRMATION) {
      if (this.walletSystem.debitHot(amount)) {
        req.status = TransactionStatus.COMPLETED;
      } else {
        req.status = TransactionStatus.PENDING_MANUAL_AUDIT; // fallback
      }
    }
    return true;
  }

  // Returns true only when the payout was actually debited, otherwise the request stays pending for audit.
  public approveManualWithdrawal(requestId: string): boolean {
    const req = this.requests.find(r => r.id === requestId);
    if (!req || req.status !== TransactionStatus.PENDING_MANUAL_AUDIT) return false;
    let paid = this.walletSystem.debitHot(req.amount);
    if (!paid) {
      // Replenish hot wallet from cold storage, then try the debit again
      this.walletSystem.pullFromCold(req.amount);
      paid = this.walletSystem.debitHot(req.amount);
    }
    if (paid) {
      req.status = TransactionStatus.COMPLETED;
    }
    return paid;
  }

  public getRequests(): WithdrawalRequest[] {
    return this.requests;
  }
}

export function runDemo(): void {
  const walletSystem = new ExchangeWalletSystem();
  const depositMonitor = new DepositMonitor(walletSystem);
  const withdrawalService = new WithdrawalService(walletSystem, depositMonitor.userBalances);

  console.log("=== INITIAL BALANCES ===");
  console.log("Hot Wallet: " + walletSystem.hotBalance + " BTC");
  console.log("Cold Wallet: " + walletSystem.coldBalance + " BTC");

  console.log("\\n=== DEPOSIT PROCESS ===");
  depositMonitor.registerDeposit("alice", 9.0, "0xdeposit_hash");
  const duplicateAccepted = depositMonitor.registerDeposit("alice", 9.0, "0xdeposit_hash");
  console.log("Same txHash reported again, accepted: " + duplicateAccepted);

  for (let block = 1; block <= 6; block++) {
    depositMonitor.onNewBlockMined((excess) => {
      console.log("Swept " + excess + " BTC to Offline Cold Vault!");
    });
    console.log("Block " + block + " mined. Alice Balance: " + depositMonitor.getUserBalance("alice") + " BTC | Hot Wallet: " + walletSystem.hotBalance + " BTC");
  }

  console.log("Cold Wallet after confirmations: " + walletSystem.coldBalance + " BTC");

  console.log("\\n=== WITHDRAWALS ===");
  console.log("Alice requests 0.5 BTC (Auto-approved):");
  withdrawalService.requestWithdrawal("alice", 0.5, "address_xyz");
  console.log("Alice Balance: " + depositMonitor.getUserBalance("alice") + " BTC | Hot Wallet: " + walletSystem.hotBalance);

  console.log("\\nAlice requests 2.5 BTC (Flagged for Audit):");
  withdrawalService.requestWithdrawal("alice", 2.5, "address_abc");
  
  const requests = withdrawalService.getRequests();
  requests.forEach(req => {
    console.log("Request: " + req.id + " | Amount: " + req.amount + " | Status: " + req.status);
    if (req.status === TransactionStatus.PENDING_MANUAL_AUDIT) {
      console.log("Approving " + req.id + "...");
      const paid = withdrawalService.approveManualWithdrawal(req.id);
      console.log("Request Status after audit: " + req.status + " | Paid: " + paid);
    }
  });

  console.log("\\n=== FINAL STATE ===");
  console.log("Alice Balance: " + depositMonitor.getUserBalance("alice") + " BTC");
  console.log("Hot Wallet: " + walletSystem.hotBalance + " BTC");
  console.log("Cold Wallet: " + walletSystem.coldBalance + " BTC");
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import uuid
from enum import Enum
from typing import List, Dict, Optional, Set

class TransactionStatus(Enum):
    PENDING_CONFIRMATION = "PENDING_CONFIRMATION"
    CONFIRMED = "CONFIRMED"
    PENDING_MANUAL_AUDIT = "PENDING_MANUAL_AUDIT"
    COMPLETED = "COMPLETED"

class DepositTransaction:
    def __init__(self, user_id: str, amount: float, tx_hash: str):
        self.id = str(uuid.uuid4())[:8]
        self.user_id = user_id
        self.amount = amount
        self.tx_hash = tx_hash
        self.confirmations = 0
        self.status = TransactionStatus.PENDING_CONFIRMATION

    def increment(self, target: int) -> bool:
        if self.status != TransactionStatus.PENDING_CONFIRMATION:
            return False
        self.confirmations += 1
        if self.confirmations >= target:
            self.status = TransactionStatus.CONFIRMED
            return True
        return False

class WithdrawalRequest:
    def __init__(self, user_id: str, amount: float, target_address: str):
        self.id = "WTH_" + str(uuid.uuid4())[:8]
        self.user_id = user_id
        self.amount = amount
        self.target_address = target_address
        self.status = TransactionStatus.PENDING_MANUAL_AUDIT if amount > 1.0 else TransactionStatus.PENDING_CONFIRMATION

class ExchangeWalletSystem:
    def __init__(self, hot_balance: float = 2.0, cold_balance: float = 98.0, hot_cap: float = 10.0):
        self.hot_balance = hot_balance
        self.cold_balance = cold_balance
        self.hot_cap = hot_cap

    def credit_hot(self, amount: float) -> Optional[float]:
        self.hot_balance += amount
        if self.hot_balance > self.hot_cap:
            excess = self.hot_balance - 2.0
            self.hot_balance -= excess
            self.cold_balance += excess
            return excess
        return None

    def debit_hot(self, amount: float) -> bool:
        if self.hot_balance < amount:
            return False
        self.hot_balance -= amount
        return True

    def pull_from_cold(self, amount: float):
        if self.cold_balance < amount:
            raise ValueError("Cold vault liquidity overflow")
        self.cold_balance -= amount
        self.hot_balance += amount

class DepositMonitor:
    def __init__(self, wallet_system: ExchangeWalletSystem):
        self.wallet_system = wallet_system
        self.active_deposits: List[DepositTransaction] = []
        self.seen_tx_hashes: Set[str] = set()
        self.user_balances: Dict[str, float] = {}
        self.target_confirmations = 6

    # Idempotent on tx_hash: a repeat report of the same chain transaction is ignored
    def register_deposit(self, user_id: str, amount: float, tx_hash: str) -> bool:
        if tx_hash in self.seen_tx_hashes:
            return False
        self.seen_tx_hashes.add(tx_hash)
        self.active_deposits.append(DepositTransaction(user_id, amount, tx_hash))
        return True

    def on_new_block_mined(self) -> List[float]:
        sweeps = []
        for tx in self.active_deposits:
            if tx.status == TransactionStatus.PENDING_CONFIRMATION:
                if tx.increment(self.target_confirmations):
                    self.user_balances[tx.user_id] = self.user_balances.get(tx.user_id, 0.0) + tx.amount
                    excess = self.wallet_system.credit_hot(tx.amount)
                    if excess is not None:
                        sweeps.append(excess)
        return sweeps

    def get_user_balance(self, user_id: str) -> float:
        return self.user_balances.get(user_id, 0.0)

class WithdrawalService:
    def __init__(self, wallet_system: ExchangeWalletSystem, user_balances: Dict[str, float]):
        self.wallet_system = wallet_system
        self.user_balances = user_balances
        self.requests: List[WithdrawalRequest] = []

    def request_withdrawal(self, user_id: str, amount: float, target_address: str) -> bool:
        current_bal = self.user_balances.get(user_id, 0.0)
        if current_bal < amount:
            return False
        self.user_balances[user_id] = current_bal - amount
        req = WithdrawalRequest(user_id, amount, target_address)
        self.requests.append(req)
        if req.status == TransactionStatus.PENDING_CONFIRMATION:
            if self.wallet_system.debit_hot(amount):
                req.status = TransactionStatus.COMPLETED
            else:
                req.status = TransactionStatus.PENDING_MANUAL_AUDIT
        return True

    def approve_manual_withdrawal(self, request_id: str) -> bool:
        # Returns True only when the payout was actually debited, otherwise the request stays pending for audit.
        for req in self.requests:
            if req.id == request_id and req.status == TransactionStatus.PENDING_MANUAL_AUDIT:
                paid = self.wallet_system.debit_hot(req.amount)
                if not paid:
                    # Replenish hot wallet from cold storage, then try the debit again
                    self.wallet_system.pull_from_cold(req.amount)
                    paid = self.wallet_system.debit_hot(req.amount)
                if paid:
                    req.status = TransactionStatus.COMPLETED
                return paid
        return False

if __name__ == '__main__':
    wallet_system = ExchangeWalletSystem()
    deposit_monitor = DepositMonitor(wallet_system)
    withdrawal_service = WithdrawalService(wallet_system, deposit_monitor.user_balances)

    print("=== INITIAL BALANCES ===")
    print("Hot Wallet: " + str(wallet_system.hot_balance) + " BTC")
    print("Cold Wallet: " + str(wallet_system.cold_balance) + " BTC")

    print("\\n=== DEPOSIT & BLOCK WATCHING ===")
    deposit_monitor.register_deposit("alice", 9.0, "tx_deposit_xyz")
    duplicate_accepted = deposit_monitor.register_deposit("alice", 9.0, "tx_deposit_xyz")
    print("Same txHash reported again, accepted: " + str(duplicate_accepted))

    for block in range(1, 7):
        sweeps = deposit_monitor.on_new_block_mined()
        for s in sweeps:
            print("Swept " + str(s) + " BTC to Offline Cold custody vault!")
        print("Block " + str(block) + " mined. Alice Balance: " + str(deposit_monitor.get_user_balance("alice")) + " BTC | Hot Wallet: " + str(wallet_system.hot_balance) + " BTC")

    print("\\n=== AUTOMATED WITHDRAWAL ===")
    withdrawal_service.request_withdrawal("alice", 0.5, "address_xyz")
    withdrawal_service.request_withdrawal("alice", 2.5, "address_abc")
    
    for req in withdrawal_service.requests:
        if req.status == TransactionStatus.PENDING_MANUAL_AUDIT:
            paid = withdrawal_service.approve_manual_withdrawal(req.id)
            print("Request Status after audit: " + req.status.value + " | Paid: " + str(paid))

    print("\\n=== FINAL STATE ===")
    print("Alice Balance: " + str(deposit_monitor.get_user_balance("alice")) + " BTC")
    print("Hot Wallet: " + str(wallet_system.hot_balance) + " BTC")
    print("Cold Wallet: " + str(wallet_system.cold_balance) + " BTC")
`;

export const content: ProblemContent = {
  slug: "95-crypto-exchange",
  quickCard: {
    kind: "lld",
    entities: [
      "ExchangeWalletSystem",
      "DepositMonitor",
      "DepositTransaction",
      "WithdrawalService",
      "WithdrawalRequest",
      "TransactionStatus",
    ],
    patterns: [
      { pattern: "Status state machine", where: "`TransactionStatus` drives each lifecycle, and a deposit flips from `PENDING_CONFIRMATION` to `CONFIRMED` at 6 blocks." },
      { pattern: "Idempotent receiver", where: "`registerDeposit()` adds the `txHash` to `seenTxHashes` first and ignores a repeat report." },
      { pattern: "Threshold gate with fallback", where: "Over 1 BTC a `WithdrawalRequest` starts in `PENDING_MANUAL_AUDIT`, and a dry hot wallet sends small ones there too." },
    ],
    keyIdea: "A deposit is not final on arrival because a reorg can orphan it, so hold it pending and credit only at 6 confirmations. Registration is idempotent on `txHash`. Keep a small hot float online and sweep any excess over 10 BTC to cold.",
    hazard: "Spending the same funds twice. `requestWithdrawal()` debits the user balance before any payout is queued, but its read, check and write is not atomic. In Java `debitHotWallet()` is `synchronized`, so the float cannot be overdrawn.",
    extensions: [
      "Per-asset confirmation depth, so each chain gets its own target instead of one `TARGET_CONFIRMATIONS`.",
      "Replace the manual cold pull with a low-water mark that tops up the hot wallet from cold automatically.",
      "Replace the single 1 BTC check with a chain of approval handlers for limits, AML/KYC and multi-sig, each able to stop a payout.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Different coins need different confirmation depths. What do you change?",
        answer: "DepositMonitor has one static TARGET_CONFIRMATIONS and passes it into DepositTransaction.incrementConfirmations. I would add an asset field to DepositTransaction and a small map from asset to depth held by DepositMonitor, then pass the right depth per transaction. The state machine in TransactionStatus stays the same. The cost is that ExchangeWalletSystem also holds a single pair of balances, so a second asset needs a hot and cold pair per asset, otherwise one coin would sweep against another coin's cap.",
        level: "senior",
      },
      {
        question: "Two withdrawals of 6 BTC arrive together for a user holding 9 BTC. What happens and how do you fix it?",
        answer: "requestWithdrawal reads the balance with getOrDefault, checks it, then writes with put, and the method is not synchronized. Both threads read 9 and both store 3, so 12 BTC is promised. A deposit confirming in the gap can also be overwritten by that put. I would replace the three steps with one compute on userBalances that returns the reduced value only when funds suffice, or take a lock per user. The reserve and the request insert would still be two steps, so a crash needs a ledger.",
        level: "staff",
      },
      {
        question: "The same block event is delivered twice or by two threads. What breaks?",
        answer: "registerDeposit is safe because seenTxHashes.add returns false for a repeat. The transition is not safe. onNewBlockMined checks the pending status, calls incrementConfirmations, then asks whether the deposit is confirmed now. A second thread arriving just after the flip also sees CONFIRMED and credits userBalances and the hot wallet again. I would make the transition a compare and set that returns true only for the thread that changed the status, and credit only on true. Duplicate block delivery still needs a block height check.",
        level: "staff",
      },
      {
        question: "approveManualWithdrawal pulls from cold when hot is short. What is wrong with that path?",
        answer: "It runs three wallet calls in a row. debitHotWallet fails, withdrawFromCold moves funds, then debitHotWallet is called again. The method now checks that second result and sets COMPLETED only when it is true, otherwise the request stays PENDING_MANUAL_AUDIT, though the pulled funds remain in the hot wallet. Each call is atomic but the sequence is not, so another thread can spend the pulled liquidity first. Two reviewers can also both pass the pending check. I would add one synchronized method on ExchangeWalletSystem that tops up and debits together.",
        level: "senior",
      },
      {
        question: "How do you test the sweep rule and the cap deterministically?",
        answer: "ExchangeWalletSystem has no clock or threads in the sweep, so the test is pure arithmetic. Start with hot 2.0 and cold 98.0, call creditHotWallet with 9.0, and expect hot 2.0 and cold 107.0 because the excess is balance minus 2.0 and not minus the 10.0 cap. A credit that lands exactly on 10.0 must not sweep, since the check is a strict greater than. For the race, ten threads call debitHotWallet with 0.5 against a 2.0 float and exactly four must succeed.",
        level: "senior",
      },
      {
        question: "Why does the code use double for balances, and what would you change?",
        answer: "userBalances, hotWalletBalance and DepositTransaction.amount are all double, so repeated additions and subtractions drift, and a comparison like hotWalletBalance less than amount can fail by a rounding error. Money should be a long count of satoshis or a BigDecimal. The change touches every class that handles an amount, but the guards in ExchangeWalletSystem stay as they are. The cost is a unit conversion at the boundary, and one wrong scale factor would be a far worse bug than the drift.",
        level: "senior",
      },
      {
        question: "The service restarts or runs on several nodes. What breaks in DepositMonitor?",
        answer: "seenTxHashes and activeDeposits live in memory, so a restart forgets every hash, and a chain scanner that replays old blocks creates fresh deposits that credit users a second time. Two nodes would each keep their own set. I would persist deposits with a unique key on transaction hash and output index, make the move to CONFIRMED a conditional update, and credit only when one row changed. The cost is a database write per block per pending deposit, which batching can reduce.",
        level: "staff",
      },
      {
        question: "Why model withdrawal review as a threshold check and not a chain of handlers?",
        answer: "The blueprint has one rule, over 1 BTC goes to PENDING_MANUAL_AUDIT, plus one fallback when debitHotWallet fails, so the check inside WithdrawalRequest and requestWithdrawal is the simplest thing that works. A chain of handlers for limits, AML and multi signature makes sense once there are three or more independent rules that can each stop a payout. The refactor is to move the check out of the WithdrawalRequest constructor, because a constructor that decides status makes new rules hard to add and to test in isolation.",
        level: "senior",
      },
    ],
  },
  title: "Crypto Exchange",
  order: 95,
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
              <li><strong>Block Confirmation Monitors</strong>: Scans and tracks confirmation heights before crediting deposit values to user accounts.</li>
              <li><strong>Hot/Cold Wallet Storage</strong>: Segregates trade pools into highly-liquid <code>Hot</code> pools (e.g. max 10 BTC) and off-chain vault <code>Cold</code> storages.</li>
              <li><strong>Large-Value Withdrawal Reviews</strong>: Routes transactions exceeding set threshold filters (e.g. &gt; 1 BTC) through dynamic manual audits.</li>
              <li><strong>Hot Pool Sweepers</strong>: Monitors excessive pool capacities and automatically sweeps overflows down to cold vaults.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Exchange Wallet Topology",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A deposit monitor confirms incoming transactions block by block and credits both the user and the hot wallet, while a withdrawal service spends from the hot wallet or escalates to manual audit; the wallet system sweeps excess liquidity to cold storage. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Crypto Exchange  ·  UML Class Diagram
========================================================================================================================

                              ┌─────────────────────────────────────────────────────┐
                              │                ExchangeWalletSystem                 │
                              ├─────────────────────────────────────────────────────┤
                              │ - hotWalletBalance, coldWalletBalance: double       │
                              │ - HOT_WALLETS_CAP: final double                     │
                              ├─────────────────────────────────────────────────────┤
                              │ + creditHotWallet(amount)  «AHA auto-sweep»         │
                              │ + debitHotWallet(amount)  withdrawFromCold(amount)  │
                              └──────────────────────────┬──────────────────────────┘
                                                         │
                         ┌───────────────────────────────┴───────────────────────────────┐
                         │ credits on confirm                                            │ debits / escalates
                         ▼                                                               ▼
  ┌─────────────────────────────────────────────┐          ┌───────────────────────────────────────────────────────────┐
  │               DepositMonitor                │          │                     WithdrawalService                     │
  ├─────────────────────────────────────────────┤          ├───────────────────────────────────────────────────────────┤
  │ - activeDeposits: List<DepositTransaction>  │          │ - userBalances: Map<String, Double>                       │
  │ - seenTxHashes: Set<String>                 │          │ - requests: List<WithdrawalRequest>                       │
  │ - userBalances: Map<String, Double>         │          ├───────────────────────────────────────────────────────────┤
  │ - TARGET_CONFIRMATIONS: final int           │          │ + requestWithdrawal(userId, amount, addr)  «debit first»  │
  ├─────────────────────────────────────────────┤          │ + approveManualWithdrawal(reqId): bool  «AHA»  │
  │ + registerDeposit(userId, amount, txHash)   │          └───────────────────────────────────────────────────────────┘
  │ + onNewBlockMined()  «AHA count confs»      │
  └─────────────────────────────────────────────┘
                                                         deposits & withdrawals move through a shared status lifecycle
                      ┌──────────────────────────────────┴──────────┬──────────────────────────────────────────┐
                      │                                             │                                          │
                      ▼                                             ▼                                          ▼
  ┌───────────────────────────────────────┐     ┌──────────────────────────────────────┐     ┌──────────────────────────────────┐
  │          DepositTransaction           │     │          WithdrawalRequest           │     │               enum               │
  ├───────────────────────────────────────┤     ├──────────────────────────────────────┤     │        TransactionStatus         │
  │ - id, userId, txHash: String          │     │ - id, userId, targetAddress: String  │     ├──────────────────────────────────┤
  │ - amount: double  confirmations: int  │     │ - amount: double                     │     │ PENDING_CONFIRMATION  CONFIRMED  │
  │ - status: TransactionStatus           │     │ - status: TransactionStatus          │     │ PENDING_MANUAL_AUDIT  COMPLETED  │
  ├───────────────────────────────────────┤     └──────────────────────────────────────┘     └──────────────────────────────────┘
  │ + incrementConfirmations(target)      │
  └───────────────────────────────────────┘

  AHA: a deposit is NOT final on arrival (reorg risk). Hold it PENDING and credit only after TARGET_CONFIRMATIONS blocks.
  Keep a tiny HOT float online; on every credit, sweep anything above the cap to the offline COLD vault (bounds theft surface).
  Withdrawals DEBIT the user first; small ones auto-pay from hot, large ones gate on manual audit + pull from cold if hot is thin.

  Legend:   ──▶ association    conf = block confirmation    hot = online float    cold = offline vault    «enum» = states
`} />
          <ul>
            <li><strong>DepositMonitor and DepositTransaction</strong>: Count confirmations per block and settle to the user balance and hot wallet at the target depth.</li>
            <li><strong>ExchangeWalletSystem</strong>: Hold hot and cold balances, debit the hot pool, and auto-sweep anything above the cap into cold custody.</li>
            <li><strong>WithdrawalService and WithdrawalRequest</strong>: Lock funds immediately, auto-pay small amounts from hot, and route large ones through manual audit with cold replenishment.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Confirmation Counting, Hot/Cold Sweep & Withdrawal Gating",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An exchange must credit deposits only when they are irreversible, keep most funds offline where thieves cannot reach them, and still pay out instantly for ordinary amounts. Three mechanisms make that possible.</p>
          <h3>Confirmation Counting</h3>
          <p>A blockchain deposit is not final the instant it appears, because a shallow transaction can be orphaned by a chain reorganization. The monitor therefore holds each deposit as pending and increments its confirmation count on every mined block, crediting the user only once it reaches a target depth such as six. The aha moment is that treating block arrival as an event stream turns reversibility risk into a simple counter threshold.</p>
          <h3>Hot And Cold With Auto-Sweep</h3>
          <p>Keeping all funds in an online hot wallet is convenient and dangerous. The system keeps only a small working float hot and sweeps the rest to an offline cold vault. On every credit it checks the hot balance against a cap, and any excess above a base float is moved to cold automatically. This bounds the amount an attacker could ever drain from the online surface.</p>
          <h3>Withdrawal Gating And Replenishment</h3>
          <p>Withdrawals debit the user balance immediately so the funds are reserved before any payout is attempted. Small amounts pay straight from the hot wallet. Amounts over a threshold are flagged for manual audit, and if the hot float is too thin to cover an approved payout the system pulls liquidity back from cold before dispatching. Deducting first and settling after is what keeps the books consistent even when a payout stalls in review.</p>
          <ol>
            <li>Hold deposits as pending and count confirmations per mined block.</li>
            <li>At the target depth credit the user and the hot wallet.</li>
            <li>Sweep any hot balance above the cap down to cold custody.</li>
            <li>Debit on request, auto-pay small withdrawals, audit and replenish large ones.</li>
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
            <li><strong>Status State Machine (Transaction Lifecycle)</strong>: <code>TransactionStatus</code> holds the lifecycle of both deposits and withdrawals. <code>DepositTransaction.incrementConfirmations()</code> moves a deposit from <code>PENDING_CONFIRMATION</code> to <code>CONFIRMED</code> once the target depth is reached and ignores any deposit that is no longer pending. A withdrawal begins in <code>PENDING_CONFIRMATION</code> or <code>PENDING_MANUAL_AUDIT</code> and ends in <code>COMPLETED</code>. The states are enum values with plain <code>if</code> checks on the transitions, not a set of State classes.</li>
            <li><strong>Idempotent Receiver (Deposit Registration)</strong>: <code>registerDeposit()</code> records the <code>txHash</code> in <code>seenTxHashes</code> before it creates a deposit, so a chain scanner that reports the same transaction twice creates only one record and the second call returns false.</li>
            <li><strong>Threshold Gate with Fallback (Withdrawal Review)</strong>: A <code>WithdrawalRequest</code> for more than 1 BTC starts in <code>PENDING_MANUAL_AUDIT</code>. A smaller one is paid from the hot wallet, and <code>requestWithdrawal()</code> also falls back to manual audit when the hot wallet cannot cover it. This is one threshold check followed by one fallback, not a chain of handlers.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>ExchangeWalletSystem</code> owns the hot and cold balances and the auto-sweep, <code>DepositMonitor</code> owns confirmation counting and user credits, and <code>WithdrawalService</code> owns the payout decision.</li>
            <li><strong>Not used here</strong>: There are no observers, because <code>onNewBlockMined()</code> is a plain loop over the monitor&rsquo;s own pending list that the caller runs once per block, and nothing subscribes to block events. There is also no chain of responsibility, because the withdrawal path has no limit, AML/KYC, or multi-sig handlers. Both are natural extensions.</li>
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
          <h3>Deposit &amp; Sweep Logic</h3>
          <ol>
            <li><strong>Deposit Detection</strong>: Receive blockchain notification. Ignore it if its <code>txHash</code> was already registered, otherwise queue an entry with <code>Confirmations = 0</code>.</li>
            <li><strong>Block Miner Tick</strong>: Every mined block increments confirmation counter.</li>
            <li><strong>Settle Balance</strong>: At 6 confirmations, update matching customer balances, and credit Hot Wallet pool.</li>
            <li><strong>Excess Pool Sweep</strong>: If <code>Hot Wallet balance &gt; 10.0 BTC</code>, sweep variance to Offline Custody vaults.</li>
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
          <p>An exchange mixes slow external events, such as block notifications, with fast user actions, such as withdrawal requests, and both change the same balances. The blueprint is careful with the hot and cold wallet pool but leaves the per user balances and the deposit state machine mostly unguarded. This section separates the two so the guarantees are stated honestly.</p>
          <h3>Shared Mutable State</h3>
          <p>There are four pieces of shared state. The hot and cold balances inside <code>ExchangeWalletSystem</code> are one pair for the whole exchange. The <code>userBalances</code> map is shared by reference between <code>DepositMonitor</code>, which adds to it, and <code>WithdrawalService</code>, which subtracts from it. Each <code>DepositTransaction</code> carries a <code>confirmations</code> counter and a <code>status</code>, and each <code>WithdrawalRequest</code> carries a <code>status</code>. Finally the lists of deposits and requests grow while other code reads them.</p>
          <h3>The Races</h3>
          <ul>
            <li><strong>Double spend of one balance</strong>: Alice holds 9 BTC and two withdrawal requests of 6 BTC arrive together. Both read 9, both pass the check, and both store 3. Together they promise 12 BTC against a 9 BTC balance, and approving both would pay out 12.</li>
            <li><strong>Lost deposit</strong>: <code>requestWithdrawal</code> reads Alice's balance and a deposit confirms before it writes back. The write replaces the credit, so confirmed funds vanish from her balance while the hot wallet keeps them.</li>
            <li><strong>Double credit</strong>: two threads handle the same block event, or a notification is delivered twice. Both pass the pending check, then both read the status as confirmed, and both credit the user and the hot wallet.</li>
            <li><strong>Duplicate report</strong>: a chain scanner reports the same transaction twice, or two scanner threads report it together. Without a check on <code>txHash</code> two deposit records exist for one transfer, and each one confirms and credits the user and the hot wallet, so a 9 BTC deposit becomes 18 BTC.</li>
            <li><strong>Overdrawn float</strong>: the hot wallet holds 2 BTC and two automatic payouts of 1.5 BTC run together. Without an atomic check and subtract, both pass and the float goes negative.</li>
            <li><strong>Double approval</strong>: two reviewers approve the same flagged request, both see it pending, and each draws on the hot wallet, so it is paid twice.</li>
          </ul>
          <h3>The Guard in Each Language</h3>
          <ul>
            <li><strong>Java</strong>: <code>creditHotWallet</code>, <code>debitHotWallet</code> and <code>withdrawFromCold</code> are <code>synchronized</code> on the one <code>ExchangeWalletSystem</code>, so the float check and the subtraction are a single step and two 1.5 BTC payouts against 2 BTC let exactly one through. The sweep is a private method called only from inside <code>creditHotWallet</code>, so a credit and its sweep happen under one lock hold. No path holds two locks at once, so there is no lock ordering problem and no deadlock. The pool is one shared resource, so one lock is the right grain and each hold lasts a few arithmetic steps. On the deposit side, <code>activeDeposits</code> is a <code>CopyOnWriteArrayList</code>, so a block scan walks a snapshot and a deposit registered meanwhile cannot cause a <code>ConcurrentModificationException</code> and is simply seen on the next block. The deposit credit uses <code>merge</code> on a <code>ConcurrentHashMap</code>, so concurrent credits never lose an increment. <code>registerDeposit</code> is idempotent on <code>txHash</code>. It calls <code>add</code> on a concurrent key set before it creates the record, and <code>add</code> returns false for a hash it has already seen, so when two threads report the same transaction together exactly one registers a deposit and the other gets false back.</li>
            <li><strong>TypeScript</strong>: there are no locks. Every method is synchronous, so the event loop finishes one before it starts the next, which makes <code>debitHot</code>, <code>requestWithdrawal</code>, <code>registerDeposit</code> and <code>onNewBlockMined</code> each atomic inside one process. The <code>txHash</code> check and the insert into the seen set are one synchronous step, so a duplicate report is always rejected. That ends the moment any method awaits something, such as a chain call or a database call, because every race above comes back. A second process would also hold its own copy of every balance.</li>
            <li><strong>Python</strong>: there is no lock. <code>debit_hot</code>, <code>credit_hot</code>, <code>request_withdrawal</code>, <code>register_deposit</code> and <code>on_new_block_mined</code> are each a read, a check and a write that threads can interleave, so every race above is reachable. That includes the duplicate report, because <code>register_deposit</code> tests the seen set and adds to it as two separate steps, so two threads can both pass the test. The check catches a repeat that arrives later, but a lock is needed to catch one that arrives at the same moment. The blueprint is safe only when one thread drives it, as its demo does. A <code>threading.Lock</code> around the wallet system and another per user balance is the smallest fix.</li>
          </ul>
          <h3>What the Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>The debit first rule is an ordering rule, not a lock</strong>: <code>requestWithdrawal</code> reduces the user balance before any payout is queued, so a later sequential request sees less money. But the debit is a read, a check and a write on <code>userBalances</code>, and the method is not synchronized in any language, so the double spend and lost deposit races stay open. Closing them needs an atomic reserve, such as <code>compute</code> on the Java <code>ConcurrentHashMap</code> or a lock per user.</li>
            <li><strong>The deposit transition is unguarded</strong>: <code>confirmations</code> and <code>status</code> are plain fields and <code>onNewBlockMined</code> is not synchronized. In Java the check after <code>incrementConfirmations</code> asks whether the deposit is confirmed now, not whether this thread confirmed it, so a second thread arriving just after the flip also credits. The <code>txHash</code> check stops a repeated report from creating a second deposit, but it does not guard this transition. It also keys on the hash alone, where a real chain transaction can pay several outputs, and the seen set lives in memory and is never pruned, so a restart forgets every hash and the set grows without bound.</li>
            <li><strong>Approval is three separate steps</strong>: <code>approveManualWithdrawal</code> checks the request is pending, debits the hot wallet, and if the float is short pulls from cold and debits again. Each wallet call is atomic but the sequence is not, so another thread can take the pulled liquidity first. The result of the second debit is now checked, so the request is marked completed only when the payout was debited, and it otherwise stays pending for audit. Two approvals of one request can also both pass the status check.</li>
            <li><strong>Updates that must agree are separate calls</strong>: on confirmation the user balance is credited and then the hot wallet is credited, and in <code>requestWithdrawal</code> the balance debit and the request insert are two steps. A crash between them leaves the books inconsistent. In the gap a user can hold funds the hot wallet does not yet have, so an instant withdrawal falls back to manual audit.</li>
            <li><strong>Plain reads</strong>: <code>getHotWalletBalance()</code> and <code>getColdWalletBalance()</code> are not synchronized and the fields are not volatile, so a reader can see a stale number. That is fine for display and wrong for a decision.</li>
          </ul>
          <h3>Hardening for Production</h3>
          <p>A production exchange keeps these rules in a database ledger. Each balance change is an append-only ledger row written in the same transaction as the state change that caused it, so the debit and the withdrawal request commit together, as in the <Link prefetch={false} href="/machine-coding/problems/103-banking-ledger" className="content-internal-link">Banking Ledger</Link> problem. The reserve is a conditional update such as <code>UPDATE balance SET available = available - :x WHERE user_id = :u AND available &gt;= :x</code> that must change exactly one row. Deposits carry a unique key on transaction hash and output index, so a duplicate report is a no-op that survives a restart, which is the durable version of the blueprint's seen set, and the move from pending to confirmed is a compare and set update guarded by <code>WHERE status = 'PENDING_CONFIRMATION'</code> that credits only when one row changed. Approval uses the same compare and set from audit to approved, and the payout worker carries an idempotency key so the chain broadcast happens once, as explained in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>. The hot wallet is usually owned by one signing service, so every payout queues through a single writer.</p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>Give the hot wallet 2.0 BTC, then start 10 threads released together by a <code>CountDownLatch</code>, each calling <code>debitHotWallet(0.5)</code>. Assert that exactly 4 calls return true and that the hot balance ends at 0.0. Remove <code>synchronized</code> and the check and subtraction interleave, so more than 4 calls succeed or the balance drifts. Run the same shape against <code>requestWithdrawal</code>, with Alice at 9 BTC and two 6 BTC requests repeated many times, and it fails some of the time, which is the unguarded gap described above.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating blockchain monitoring, automatic sweeps, block tracking, and manual reviews in Java, TypeScript, and Python.</p>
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
          <p>A crypto exchange tracks block confirmations, splits custody between hot and cold wallets, and gates large withdrawals, so it connects to wallet, FX, and ledger designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet (Advanced)</Link> shares balance accounting and secure transfers.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/93-multi-currency" className="content-internal-link">Multi-Currency Wallet</Link> shares multi-asset holdings and conversion.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/103-banking-ledger" className="content-internal-link">Banking Ledger</Link> shares auditable fund movement and reconciliation.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> is what you would add to push each mined block to pluggable subscribers. The blueprint does not use it, because <code>onNewBlockMined()</code> loops over its own pending deposits.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> is how the single 1 BTC check could grow into limit, AML/KYC, and multi-sig stages. The blueprint keeps one threshold check instead.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimDeposit {
  id: string;
  userId: string;
  amount: number;
  txHash: string;
  confirmations: number;
  status: "PENDING" | "CONFIRMED";
}

interface SimWithdrawal {
  id: string;
  userId: string;
  amount: number;
  address: string;
  status: "PENDING_AUDIT" | "COMPLETED";
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  // Exchange Wallet Balances
  const [hotBalance, setHotBalance] = useState<number>(3.50);
  const [coldBalance, setColdBalance] = useState<number>(96.50);
  const hotCap = 10.0;

  // Alice's personal account balances
  const [userBalance, setUserBalance] = useState<number>(1.25); // In BTC

  const [deposits, setDeposits] = useState<SimDeposit[]>([
    { id: "DEP_901", userId: "Alice", amount: 0.85, txHash: "0x3afb2c...", confirmations: 3, status: "PENDING" }
  ]);

  const [withdrawals, setWithdrawals] = useState<SimWithdrawal[]>([
    { id: "WTH_201", userId: "Alice", amount: 2.50, address: "bc1qxy...", status: "PENDING_AUDIT" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Deposit scanner online. Awaiting block updates.", type: "info" }
  ]);

  // Form states
  const [depAmount, setDepAmount] = useState<number>(1.5);
  const [withAmount, setWithAmount] = useState<number>(0.8);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Mine Block helper
  const handleMineBlock = () => {
    addLog("Mining next Bitcoin block on network...", "info");

    setDeposits(prev =>
      prev.map(tx => {
        if (tx.status === "PENDING") {
          const nextConf = tx.confirmations + 1;
          const isConfirmed = nextConf >= 6;

          if (isConfirmed) {
            addLog(`Deposit [${tx.id}] reached 6 block confirmations. Crediting user account!`, "success");

            // Credit Alice Account balance
            setUserBalance(b => Number((b + tx.amount).toFixed(4)));

            // Settle Hot Wallet liquidity
            setHotBalance(h => {
              const nextHot = h + tx.amount;
              if (nextHot > hotCap) {
                const excess = nextHot - 2.0; // Leave 2.0 BTC base liquidity in hot
                addLog(`🚨 Hot Wallet exceeded capacity (${nextHot.toFixed(2)} BTC). Auto-sweeping ${excess.toFixed(2)} BTC to cold custody vaults.`, "warn");
                setColdBalance(c => Number((c + excess).toFixed(4)));
                return 2.0;
              }
              return Number(nextHot.toFixed(4));
            });

            return { ...tx, confirmations: 6, status: "CONFIRMED" };
          }

          addLog(`Deposit [${tx.id}] confirmations updated: ${nextConf}/6`, "info");
          return { ...tx, confirmations: nextConf };
        }
        return tx;
      })
    );
  };

  // Register deposit
  const handleDeposit = () => {
    const hash = "0x" + Math.random().toString(16).substring(2, 8) + "...";
    const depId = `DEP_${Math.floor(1000 + Math.random() * 9000)}`;

    const newDep: SimDeposit = {
      id: depId,
      userId: "Alice",
      amount: depAmount,
      txHash: hash,
      confirmations: 0,
      status: "PENDING"
    };

    setDeposits(prev => [newDep, ...prev]);
    addLog(`Broadcast deposit tx [${depId}]: Alice sent ${depAmount} BTC. Status: Pending confirmations.`, "info");
  };

  // Register Withdrawal
  const handleWithdrawal = () => {
    if (userBalance < withAmount) {
      addLog("Withdrawal failed: Insufficient user exchange account balance.", "warn");
      return;
    }

    const withId = `WTH_${Math.floor(1000 + Math.random() * 9000)}`;
    const needsAudit = withAmount > 1.0;

    // Deduct user balance immediately
    setUserBalance(prev => Number((prev - withAmount).toFixed(4)));

    const newWithdrawal: SimWithdrawal = {
      id: withId,
      userId: "Alice",
      amount: withAmount,
      address: "bc1qxy...",
      status: needsAudit ? "PENDING_AUDIT" : "COMPLETED"
    };

    setWithdrawals(prev => [newWithdrawal, ...prev]);
    addLog(`Requested withdrawal of ${withAmount} BTC.`, "info");

    if (needsAudit) {
      addLog(`⚠️ Large withdrawal [${withId}] exceeding 1.0 BTC flagged! Routed to admin checklist manual audit.`, "warn");
    } else {
      // Auto debit hot wallet
      setHotBalance(prev => {
        if (prev >= withAmount) {
          addLog(`✓ Automated withdrawal approved! Dispatched from Hot Wallet liquidity pool.`, "success");
          return Number((prev - withAmount).toFixed(4));
        } else {
          addLog("Hot wallet liquidity low. Routing automated withdrawal to manual replenish queue.", "warn");
          // Fallback to pending manual
          newWithdrawal.status = "PENDING_AUDIT";
          return prev;
        }
      });
    }
  };

  // Approve manual audit withdrawal
  const handleApproveAudit = (id: string) => {
    const target = withdrawals.find(w => w.id === id);
    if (!target) return;

    setWithdrawals(prev => prev.map(w => w.id === id ? { ...w, status: "COMPLETED" } : w));

    // Debit hot wallet or pull cold first
    setHotBalance(prev => {
      if (prev >= target.amount) {
        addLog(`✓ Manual Audit Succeeded: Dispatched ${target.amount} BTC from Hot pool.`, "success");
        return Number((prev - target.amount).toFixed(4));
      } else {
        // pull from cold first
        const replenishment = target.amount + 1.0; // pull extra base liquidity too
        addLog(`Replenishing Hot Wallet from Cold Custody vaults: pulling +${replenishment} BTC...`, "info");
        setColdBalance(c => Number((c - replenishment).toFixed(4)));
        addLog(`✓ Manual Audit Succeeded: Dispatched ${target.amount} BTC post replenishment.`, "success");
        return Number((prev + replenishment - target.amount).toFixed(4));
      }
    });
  };

  const handleReset = () => {
    setHotBalance(3.50);
    setColdBalance(96.50);
    setUserBalance(1.25);
    setDeposits([{ id: "DEP_901", userId: "Alice", amount: 0.85, txHash: "0x3afb2c...", confirmations: 3, status: "PENDING" }]);
    setWithdrawals([{ id: "WTH_201", userId: "Alice", amount: 2.50, address: "bc1qxy...", status: "PENDING_AUDIT" }]);
    setLogs([{ time: "13:50:00", message: "Deposit scanner online. Awaiting block updates.", type: "info" }]);
  };

  const ratioHot = (hotBalance / (hotBalance + coldBalance)) * 100;
  const ratioCold = (coldBalance / (hotBalance + coldBalance)) * 100;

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
            <span style={{ color: "#fbbf24" }}>❖</span> Institutional Custody Crypto Exchange
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Block confirmation trackers, hot/cold liquidity ratios, and automated excess-to-cold pool sweeps.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleMineBlock} style={{
            background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#000", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>⛏ Mine Next Block</button>
          <button onClick={handleReset} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Exchange</button>
        </div>
      </div>

      {/* Vault Custody Balances Ratio */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.95rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>🔐 Custody Liquidity Split Ratio (Target: 95% Cold / 5% Hot)</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>

          <div style={{ background: "rgba(255,255,255,0.01)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8" }}>
              <span>🔥 Online Hot Wallet Liquidity Pool:</span>
              <span style={{ color: "#ef4444", fontWeight: "bold" }}>{hotBalance.toFixed(4)} BTC ({ratioHot.toFixed(1)}%)</span>
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "8px", overflow: "hidden" }}>
              <div style={{ width: `${ratioHot}%`, height: "100%", background: "#ef4444" }}></div>
            </div>
          </div>

          <div style={{ background: "rgba(255,255,255,0.01)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8" }}>
              <span>🔒 Offline Cold Custody Vault:</span>
              <span style={{ color: "#10b981", fontWeight: "bold" }}>{coldBalance.toFixed(4)} BTC ({ratioCold.toFixed(1)}%)</span>
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "8px", overflow: "hidden" }}>
              <div style={{ width: `${ratioCold}%`, height: "100%", background: "#10b981" }}></div>
            </div>
          </div>

        </div>
      </div>

      {/* Main interaction grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Left Side: Operations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* User Account Portfolio */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}>
            <div>
              <span style={{ fontSize: "0.8rem", color: "#64748b" }}>User Profile: Alice Exchange Account</span>
              <h3 style={{ margin: "4px 0 0 0", fontSize: "1.2rem", color: "#fff" }}>{userBalance.toFixed(4)} BTC</h3>
            </div>
            <span style={{
              background: "rgba(16, 185, 129, 0.12)", color: "#10b981", padding: "4px 10px", borderRadius: "6px", fontSize: "0.8rem", fontWeight: "bold"
            }}>Verified KYC</span>
          </div>

          {/* Form Actions (Deposit / Withdraw) */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

            {/* Deposit Box */}
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>📥 Deposit BTC to Exchange</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Deposit Amount (BTC):</label>
                <input type="number" value={depAmount} onChange={(e) => setDepAmount(Math.max(0.1, parseFloat(e.target.value) || 0))} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
                <button onClick={handleDeposit} style={{
                  background: "#10b981", border: "none", color: "#000", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer"
                }}>Broadcast Deposit</button>
              </div>
            </div>

            {/* Withdraw Box */}
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.9rem", color: "#ef4444", margin: "0 0 12px 0", fontWeight: 650 }}>📤 Withdraw BTC from Exchange</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Withdraw Amount (BTC):</label>
                <input type="number" value={withAmount} onChange={(e) => setWithAmount(Math.max(0.1, parseFloat(e.target.value) || 0))} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
                <button onClick={handleWithdrawal} style={{
                  background: "#ef4444", border: "none", color: "#fff", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer"
                }}>Submit Withdrawal</button>
              </div>
            </div>

          </div>

          {/* Pending blockchain deposit tracker */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>⏳ Blockchain Deposit Confirmation Tracker</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {deposits.map(tx => (
                <div key={tx.id} style={{
                  background: "rgba(0,0,0,0.2)",
                  border: "1px solid rgba(255,255,255,0.04)",
                  padding: "10px",
                  borderRadius: "8px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ fontWeight: "bold", fontSize: "0.8rem", color: "#fff" }}>{tx.id}</span>
                    <span style={{ color: "#64748b", fontSize: "0.7rem", marginLeft: "6px" }}>hash: {tx.txHash}</span>
                    <div style={{ color: "#94a3b8", fontSize: "0.75rem", marginTop: "2px" }}>Amount: {tx.amount} BTC</div>
                  </div>

                  <div>
                    <span style={{
                      background: tx.status === "CONFIRMED" ? "rgba(16, 185, 129, 0.12)" : "rgba(234, 179, 8, 0.12)",
                      color: tx.status === "CONFIRMED" ? "#4ade80" : "#fbbf24",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: "bold"
                    }}>
                      {tx.status === "CONFIRMED" ? "CONFIRMED" : `${tx.confirmations}/6 confs`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Side: Manual Audit Reviews & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Withdrawal Manual Audits */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            maxHeight: "220px",
            overflowY: "auto"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 10px 0", fontWeight: 650 }}>📋 Manual Audit Checkpoints</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {withdrawals.filter(w => w.status === "PENDING_AUDIT").length === 0 ? (
                <div style={{ color: "#64748b", fontSize: "0.75rem", textAlign: "center", padding: "15px 0" }}>No pending manual audits currently.</div>
              ) : (
                withdrawals.filter(w => w.status === "PENDING_AUDIT").map(w => (
                  <div key={w.id} style={{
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
                      <span style={{ fontWeight: "bold", color: "#fbbf24" }}>{w.id}</span>
                      <div style={{ color: "#94a3b8", marginTop: "2px" }}>Amount: {w.amount} BTC</div>
                    </div>
                    <button onClick={() => handleApproveAudit(w.id)} style={{
                      background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", color: "#4ade80", padding: "4px 8px", borderRadius: "6px", cursor: "pointer", fontWeight: "bold"
                    }}>Approve &amp; Send</button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Terminal Daemon Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "220px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Custody Sweep Daemon Logs</span>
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
                  color: log.type === "success" ? "#4ade80" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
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
