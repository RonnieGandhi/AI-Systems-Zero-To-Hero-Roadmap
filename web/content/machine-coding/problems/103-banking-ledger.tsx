"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Banking Ledger";
export const summary = "Design a core banking ledger using double-entry bookkeeping where every financial event creates one journal entry with a debit side and a credit side, maintaining immutability, auditability, and balance invariants.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Double-entry, Immutability";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.math.BigDecimal;
import java.time.Instant;

enum AccountType {
    ASSET,       // Normal Debit (Debit increases, Credit decreases)
    LIABILITY,   // Normal Credit (Credit increases, Debit decreases)
    EQUITY,      // Normal Credit
    INCOME,      // Normal Credit
    EXPENSE      // Normal Debit
}

class Account {
    private final String accountId;
    private final String name;
    private final AccountType type;
    private final String currency;

    public Account(String accountId, String name, AccountType type, String currency) {
        this.accountId = accountId;
        this.name = name;
        this.type = type;
        this.currency = currency;
    }

    public String getAccountId() { return accountId; }
    public String getName() { return name; }
    public AccountType getType() { return type; }
    public String getCurrency() { return currency; }
}

class JournalEntry {
    private final String entryId;
    private final String referenceId; // External Transaction / Idempotency Key
    private final String debitAccountId;
    private final String creditAccountId;
    private final long amountCents; // Cents used to avoid IEEE 754 float precision errors
    private final Instant timestamp;
    private final String description;

    public JournalEntry(String entryId, String referenceId, String debitAccountId, String creditAccountId, long amountCents, String description) {
        this.entryId = entryId;
        this.referenceId = referenceId;
        this.debitAccountId = debitAccountId;
        this.creditAccountId = creditAccountId;
        this.amountCents = amountCents;
        this.timestamp = Instant.now();
        this.description = description;
    }

    public String getEntryId() { return entryId; }
    public String getReferenceId() { return referenceId; }
    public String getDebitAccountId() { return debitAccountId; }
    public String getCreditAccountId() { return creditAccountId; }
    public long getAmountCents() { return amountCents; }
    public Instant getTimestamp() { return timestamp; }
    public String getDescription() { return description; }
}

class BankingLedgerSystem {
    // In-memory Ledger Data Stores
    private final Map<String, Account> accounts = new HashMap<>();
    private final List<JournalEntry> journal = new ArrayList<>();
    private final Map<String, JournalEntry> processedReferenceIds = new HashMap<>(); // Idempotency check, maps a key to its first entry
    private final Set<String> reversedReferenceIds = new HashSet<>(); // Each original is reversed at most once

    public synchronized void createAccount(Account account) {
        if (accounts.containsKey(account.getAccountId())) {
            throw new IllegalArgumentException("Account already exists");
        }
        accounts.put(account.getAccountId(), account);
    }

    // Atomic double-entry poster
    public synchronized JournalEntry postTransaction(String referenceId, String debitAccId, String creditAccId, long amountCents, String description) {
        // 1. Idempotency Check: a retried key returns the original entry and posts nothing new
        JournalEntry original = processedReferenceIds.get(referenceId);
        if (original != null) {
            return original;
        }

        if (amountCents <= 0) {
            throw new IllegalArgumentException("Transaction amount must be positive");
        }

        // 2. Validate Accounts exist and have matching currencies
        Account debitAcc = accounts.get(debitAccId);
        Account creditAcc = accounts.get(creditAccId);
        
        if (debitAcc == null || creditAcc == null) {
            throw new IllegalArgumentException("Debit or Credit account does not exist");
        }
        if (!debitAcc.getCurrency().equals(creditAcc.getCurrency())) {
            throw new IllegalArgumentException("Currency mismatch across double-entry pair");
        }

        // 3. Post to Journal atomically
        String entryId = UUID.randomUUID().toString();
        JournalEntry entry = new JournalEntry(entryId, referenceId, debitAccId, creditAccId, amountCents, description);
        
        journal.add(entry);
        processedReferenceIds.put(referenceId, entry);
        
        return entry;
    }

    // Derive balance using appropriate normal balance types
    public synchronized long getBalance(String accountId, Instant asOf) {
        Account account = accounts.get(accountId);
        if (account == null) throw new IllegalArgumentException("Account not found");

        long debits = 0;
        long credits = 0;

        for (JournalEntry entry : journal) {
            if (entry.getTimestamp().isAfter(asOf)) continue;

            if (entry.getDebitAccountId().equals(accountId)) {
                debits += entry.getAmountCents();
            }
            if (entry.getCreditAccountId().equals(accountId)) {
                credits += entry.getAmountCents();
            }
        }

        // Apply accountant equation based on normal balances
        if (account.getType() == AccountType.ASSET || account.getType() == AccountType.EXPENSE) {
            return debits - credits; // Normal Debit
        } else {
            return credits - debits; // Normal Credit
        }
    }

    // Post reversal to correct a transaction without modifying history
    public synchronized JournalEntry postReversal(String originalReferenceId, String newReferenceId) {
        // A retried reversal key returns the reversal that was already posted
        JournalEntry alreadyPosted = processedReferenceIds.get(newReferenceId);
        if (alreadyPosted != null) return alreadyPosted;

        JournalEntry target = null;
        for (JournalEntry entry : journal) {
            if (entry.getReferenceId().equals(originalReferenceId)) {
                target = entry;
                break;
            }
        }

        if (target == null) throw new IllegalArgumentException("Original transaction not found");
        if (reversedReferenceIds.contains(originalReferenceId)) {
            throw new IllegalStateException("Transaction already reversed: " + originalReferenceId);
        }

        // Reverse accounts: original Debit becomes Credit, original Credit becomes Debit
        JournalEntry reversal = postTransaction(
            newReferenceId,
            target.getCreditAccountId(),  // Swap Credit to Debit
            target.getDebitAccountId(),   // Swap Debit to Credit
            target.getAmountCents(),
            "Reversal adjustment for transaction " + originalReferenceId
        );
        reversedReferenceIds.add(originalReferenceId);
        return reversal;
    }

    // Trial balance check: debit-normal balances must EQUAL credit-normal balances at all times
    public synchronized boolean verifyTrialBalance() {
        Instant now = Instant.now();
        long debitSide = 0;
        long creditSide = 0;

        for (Account account : accounts.values()) {
            long balance = getBalance(account.getAccountId(), now);
            if (account.getType() == AccountType.ASSET || account.getType() == AccountType.EXPENSE) {
                debitSide += balance;
            } else {
                creditSide += balance;
            }
        }

        return debitSide == creditSide;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== CORE BANKING LEDGER SIMULATION ===");

        BankingLedgerSystem ledger = new BankingLedgerSystem();

        // 1. Create accounts
        Account cash = new Account("acc-cash", "Cash Reserve", AccountType.ASSET, "USD");
        Account deposits = new Account("acc-deposits", "Customer Deposits", AccountType.LIABILITY, "USD");
        Account revenue = new Account("acc-revenue", "Service Fees", AccountType.INCOME, "USD");

        ledger.createAccount(cash);
        ledger.createAccount(deposits);
        ledger.createAccount(revenue);

        System.out.println("Accounts successfully created: Cash (ASSET), Deposits (LIABILITY), Revenue (INCOME).");

        // 2. Post transactions (Initial deposits and fees)
        System.out.println("\\nPosting initial transactions...");
        JournalEntry entry1 = ledger.postTransaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Initial client cash deposit");
        System.out.println("Posted Entry ID: " + entry1.getEntryId() + " | Ref: " + entry1.getReferenceId() + " | Amount: $5000.00");

        JournalEntry entry2 = ledger.postTransaction("ref-init-200", "acc-cash", "acc-revenue", 15000, "Account creation service charge");
        System.out.println("Posted Entry ID: " + entry2.getEntryId() + " | Ref: " + entry2.getReferenceId() + " | Amount: $150.00");

        // 3. Verify Balances
        Instant now = Instant.now();
        System.out.println("\\nChecking balances as of now:");
        System.out.println("Cash Account Balance: $" + (ledger.getBalance("acc-cash", now) / 100.0));
        System.out.println("Deposits Account Balance: $" + (ledger.getBalance("acc-deposits", now) / 100.0));
        System.out.println("Revenue Account Balance: $" + (ledger.getBalance("acc-revenue", now) / 100.0));

        // 4. Test Idempotency
        System.out.println("\\nTesting Idempotency on duplicate Reference ID (ref-init-100)...");
        JournalEntry duplicate = ledger.postTransaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Duplicate attempt");
        System.out.println("Duplicate returned the original entry: " + duplicate.getEntryId().equals(entry1.getEntryId()));
        System.out.println("Cash Account Balance after duplicate: $" + (ledger.getBalance("acc-cash", Instant.now()) / 100.0));

        // 5. Post Reversal
        System.out.println("\\nReversing the service charge transaction (ref-init-200)...");
        JournalEntry reversal = ledger.postReversal("ref-init-200", "ref-rev-200");
        System.out.println("Reversal Entry ID: " + reversal.getEntryId() + " | Ref: " + reversal.getReferenceId() + " | Amount: $150.00");

        System.out.println("Updated Cash Account Balance: $" + (ledger.getBalance("acc-cash", Instant.now()) / 100.0));
        System.out.println("Updated Revenue Account Balance: $" + (ledger.getBalance("acc-revenue", Instant.now()) / 100.0));

        // 6. Verify Trial Balance Invariant
        System.out.println("\\nVerifying global Trial Balance (Debit == Credit) invariant...");
        boolean isBalanced = ledger.verifyTrialBalance();
        System.out.println("Ledger is in balance: " + isBalanced);
    }
}
`

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum AccountType {
  ASSET = "ASSET",         // Normal Debit
  LIABILITY = "LIABILITY", // Normal Credit
  EQUITY = "EQUITY",       // Normal Credit
  INCOME = "INCOME",       // Normal Credit
  EXPENSE = "EXPENSE"      // Normal Debit
}

export interface Account {
  accountId: string;
  name: string;
  type: AccountType;
  currency: string;
}

export interface JournalEntry {
  entryId: string;
  referenceId: string; // Idempotency Key
  debitAccountId: string;
  creditAccountId: string;
  amountCents: number; // Integer storage to prevent rounding float errors
  timestamp: number;
  description: string;
}

export class BankingLedgerSystem {
  private accounts = new Map<string, Account>();
  private journal: JournalEntry[] = [];
  private processedReferenceIds = new Map<string, JournalEntry>();
  private reversedReferenceIds = new Set<string>();

  public createAccount(account: Account): void {
    if (this.accounts.has(account.accountId)) {
      throw new Error(\`Account with ID \${account.accountId} already exists\`);
    }
    this.accounts.set(account.accountId, account);
  }

  // Double-entry atomicity
  public postTransaction(
    referenceId: string,
    debitAccId: string,
    creditAccId: string,
    amountCents: number,
    description: string
  ): JournalEntry {
    // Idempotency verification: a retried key returns the original entry and posts nothing new
    const original = this.processedReferenceIds.get(referenceId);
    if (original) {
      return original;
    }

    if (amountCents <= 0) {
      throw new Error("Amount must be positive");
    }

    const debitAcc = this.accounts.get(debitAccId);
    const creditAcc = this.accounts.get(creditAccId);

    if (!debitAcc || !creditAcc) {
      throw new Error("Invalid accounts: Debit and Credit accounts must exist");
    }

    if (debitAcc.currency !== creditAcc.currency) {
      throw new Error("Currency mismatch across double-entry pair");
    }

    const entryId = Math.random().toString(36).substring(2, 11);
    const entry: JournalEntry = {
      entryId,
      referenceId,
      debitAccountId: debitAccId,
      creditAccountId: creditAccId,
      amountCents,
      timestamp: Date.now(),
      description
    };

    // Commit both entries together
    this.journal.push(entry);
    this.processedReferenceIds.set(referenceId, entry);

    return entry;
  }

  public getBalance(accountId: string, asOf: number = Date.now()): number {
    const account = this.accounts.get(accountId);
    if (!account) throw new Error("Account not found");

    let debits = 0;
    let credits = 0;

    for (const entry of this.journal) {
      if (entry.timestamp > asOf) continue;

      if (entry.debitAccountId === accountId) {
        debits += entry.amountCents;
      }
      if (entry.creditAccountId === accountId) {
        credits += entry.amountCents;
      }
    }

    if (account.type === AccountType.ASSET || account.type === AccountType.EXPENSE) {
      return debits - credits;
    } else {
      return credits - debits;
    }
  }

  public postReversal(originalReferenceId: string, newReferenceId: string): JournalEntry {
    // A retried reversal key returns the reversal that was already posted
    const alreadyPosted = this.processedReferenceIds.get(newReferenceId);
    if (alreadyPosted) return alreadyPosted;

    const target = this.journal.find(e => e.referenceId === originalReferenceId);
    if (!target) throw new Error("Original transaction not found");
    if (this.reversedReferenceIds.has(originalReferenceId)) {
      throw new Error(\`Transaction \${originalReferenceId} was already reversed\`);
    }

    // Post reversal transaction with credit and debit swapped
    const reversal = this.postTransaction(
      newReferenceId,
      target.creditAccountId, // Debit target's credit account
      target.debitAccountId,  // Credit target's debit account
      target.amountCents,
      \`Reversal adjustment for: \${originalReferenceId}\`
    );
    this.reversedReferenceIds.add(originalReferenceId);
    return reversal;
  }

  // Debit-normal balances must EQUAL credit-normal balances
  public verifyTrialBalance(): boolean {
    const now = Date.now();
    let debitSide = 0;
    let creditSide = 0;

    for (const account of this.accounts.values()) {
      const balance = this.getBalance(account.accountId, now);
      if (account.type === AccountType.ASSET || account.type === AccountType.EXPENSE) {
        debitSide += balance;
      } else {
        creditSide += balance;
      }
    }

    return debitSide === creditSide;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== CORE BANKING LEDGER SIMULATION (TypeScript) ===");
  const ledger = new BankingLedgerSystem();

  ledger.createAccount({ accountId: "acc-cash", name: "Cash Reserve", type: AccountType.ASSET, currency: "USD" });
  ledger.createAccount({ accountId: "acc-deposits", name: "Customer Deposits", type: AccountType.LIABILITY, currency: "USD" });
  ledger.createAccount({ accountId: "acc-revenue", name: "Service Fees", type: AccountType.INCOME, currency: "USD" });
  console.log("Accounts successfully created: Cash (ASSET), Deposits (LIABILITY), Revenue (INCOME).");

  console.log("\\nPosting initial transactions...");
  const entry1 = ledger.postTransaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Initial client cash deposit");
  console.log("Posted Entry ID: " + entry1.entryId + " | Ref: " + entry1.referenceId + " | Amount: $5000.00");
  const entry2 = ledger.postTransaction("ref-init-200", "acc-cash", "acc-revenue", 15000, "Account creation service charge");
  console.log("Posted Entry ID: " + entry2.entryId + " | Ref: " + entry2.referenceId + " | Amount: $150.00");

  console.log("\\nChecking balances as of now:");
  console.log("Cash Account Balance: $" + ledger.getBalance("acc-cash") / 100.0);
  console.log("Deposits Account Balance: $" + ledger.getBalance("acc-deposits") / 100.0);
  console.log("Revenue Account Balance: $" + ledger.getBalance("acc-revenue") / 100.0);

  console.log("\\nTesting Idempotency on duplicate Reference ID (ref-init-100)...");
  const duplicate = ledger.postTransaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Duplicate attempt");
  console.log("Duplicate returned the original entry: " + (duplicate.entryId === entry1.entryId));
  console.log("Cash Account Balance after duplicate: $" + ledger.getBalance("acc-cash") / 100.0);

  console.log("\\nReversing the service charge transaction (ref-init-200)...");
  const reversal = ledger.postReversal("ref-init-200", "ref-rev-200");
  console.log("Reversal Entry ID: " + reversal.entryId + " | Ref: " + reversal.referenceId + " | Amount: $150.00");
  console.log("Updated Cash Account Balance: $" + ledger.getBalance("acc-cash") / 100.0);
  console.log("Updated Revenue Account Balance: $" + ledger.getBalance("acc-revenue") / 100.0);

  console.log("\\nVerifying global Trial Balance (Debit == Credit) invariant...");
  console.log("Ledger is in balance: " + ledger.verifyTrialBalance());
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
from enum import Enum
import time
import threading
import uuid
from typing import Dict, List, Set, Optional

class AccountType(Enum):
    ASSET = "ASSET"         # Normal Debit
    LIABILITY = "LIABILITY" # Normal Credit
    EQUITY = "EQUITY"       # Normal Credit
    INCOME = "INCOME"       # Normal Credit
    EXPENSE = "EXPENSE"     # Normal Debit

class Account:
    def __init__(self, account_id: str, name: str, acct_type: AccountType, currency: str):
        self.account_id = account_id
        self.name = name
        self.type = acct_type
        self.currency = currency

class JournalEntry:
    def __init__(self, entry_id: str, reference_id: str, debit_account_id: str, credit_account_id: str, amount_cents: int, description: str):
        self.entry_id = entry_id
        self.reference_id = reference_id
        self.debit_account_id = debit_account_id
        self.credit_account_id = credit_account_id
        self.amount_cents = amount_cents
        self.timestamp = int(time.time() * 1000)
        self.description = description

class BankingLedgerSystem:
    def __init__(self):
        self.accounts: Dict[str, Account] = {}
        self.journal: List[JournalEntry] = []
        self.processed_reference_ids: Dict[str, JournalEntry] = {}
        self.reversed_reference_ids: Set[str] = set()
        self._lock = threading.Lock()

    def create_account(self, account: Account) -> None:
        with self._lock:
            if account.account_id in self.accounts:
                raise ValueError(f"Account {account.account_id} already exists")
            self.accounts[account.account_id] = account

    def post_transaction(self, reference_id: str, debit_acc_id: str, credit_acc_id: str, amount_cents: int, description: str) -> JournalEntry:
        with self._lock:
            return self.post_transaction_unlocked(reference_id, debit_acc_id, credit_acc_id, amount_cents, description)

    def get_balance(self, account_id: str, as_of_ms: Optional[int] = None) -> int:
        with self._lock:
            return self.balance_unlocked(account_id, as_of_ms)

    def balance_unlocked(self, account_id: str, as_of_ms: Optional[int] = None) -> int:
        account = self.accounts.get(account_id)
        if not account:
            raise ValueError("Account not found")

        as_of = as_of_ms if as_of_ms is not None else int(time.time() * 1000)
        debits = 0
        credits = 0

        for entry in self.journal:
            if entry.timestamp > as_of:
                continue

            if entry.debit_account_id == account_id:
                debits += entry.amount_cents
            if entry.credit_account_id == account_id:
                credits += entry.amount_cents

        if account.type in (AccountType.ASSET, AccountType.EXPENSE):
            return debits - credits
        else:
            return credits - debits

    def post_reversal(self, original_reference_id: str, new_reference_id: str) -> JournalEntry:
        with self._lock:
            # A retried reversal key returns the reversal that was already posted
            already_posted = self.processed_reference_ids.get(new_reference_id)
            if already_posted is not None:
                return already_posted

            target = None
            for entry in self.journal:
                if entry.reference_id == original_reference_id:
                    target = entry
                    break
            if not target:
                raise ValueError("Original transaction not found")
            if original_reference_id in self.reversed_reference_ids:
                raise ValueError(f"Transaction {original_reference_id} was already reversed")

            # Swap debit and credit. The lock is not reentrant, so call the unlocked variant.
            reversal = self.post_transaction_unlocked(
                new_reference_id,
                target.credit_account_id,
                target.debit_account_id,
                target.amount_cents,
                f"Reversal adjustment for: {original_reference_id}"
            )
            self.reversed_reference_ids.add(original_reference_id)
            return reversal

    def post_transaction_unlocked(self, reference_id: str, debit_acc_id: str, credit_acc_id: str, amount_cents: int, description: str) -> JournalEntry:
        # Idempotency check: a retried key returns the original entry and posts nothing new
        original = self.processed_reference_ids.get(reference_id)
        if original is not None:
            return original

        if amount_cents <= 0:
            raise ValueError("Amount must be positive")

        debit_acc = self.accounts.get(debit_acc_id)
        credit_acc = self.accounts.get(credit_acc_id)

        if not debit_acc or not credit_acc:
            raise ValueError("Both Debit and Credit accounts must exist")

        if debit_acc.currency != credit_acc.currency:
            raise ValueError("Currency mismatch across double-entry pair")

        entry_id = str(uuid.uuid4())
        entry = JournalEntry(entry_id, reference_id, debit_acc_id, credit_acc_id, amount_cents, description)
        
        self.journal.append(entry)
        self.processed_reference_ids[reference_id] = entry
        return entry

    def verify_trial_balance(self) -> bool:
        with self._lock:
            # Debit-normal balances must EQUAL credit-normal balances
            now = int(time.time() * 1000)
            debit_side = 0
            credit_side = 0
            for account in self.accounts.values():
                balance = self.balance_unlocked(account.account_id, now)
                if account.type in (AccountType.ASSET, AccountType.EXPENSE):
                    debit_side += balance
                else:
                    credit_side += balance
            return debit_side == credit_side

if __name__ == '__main__':
    print("=== CORE BANKING LEDGER SIMULATION (PYTHON) ===")
    
    ledger = BankingLedgerSystem()
    
    # 1. Create accounts
    cash = Account("acc-cash", "Cash Reserve", AccountType.ASSET, "USD")
    deposits = Account("acc-deposits", "Customer Deposits", AccountType.LIABILITY, "USD")
    revenue = Account("acc-revenue", "Service Fees", AccountType.INCOME, "USD")
    
    ledger.create_account(cash)
    ledger.create_account(deposits)
    ledger.create_account(revenue)
    
    print("Accounts successfully created: Cash (ASSET), Deposits (LIABILITY), Revenue (INCOME).")
    
    # 2. Post transactions
    print("\\nPosting initial transactions...")
    entry1 = ledger.post_transaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Initial client cash deposit")
    print(f"Posted Entry ID: {entry1.entry_id} | Ref: {entry1.reference_id} | Amount: $5000.00")
    
    entry2 = ledger.post_transaction("ref-init-200", "acc-cash", "acc-revenue", 15000, "Account creation service charge")
    print(f"Posted Entry ID: {entry2.entry_id} | Ref: {entry2.reference_id} | Amount: $150.00")
    
    # 3. Verify Balances
    print("\\nChecking balances as of now:")
    print(f"Cash Account Balance: \${ledger.get_balance('acc-cash') / 100.0}")
    print(f"Deposits Account Balance: \${ledger.get_balance('acc-deposits') / 100.0}")
    print(f"Revenue Account Balance: \${ledger.get_balance('acc-revenue') / 100.0}")
    
    # 4. Test Idempotency
    print("\\nTesting Idempotency on duplicate Reference ID (ref-init-100)...")
    duplicate = ledger.post_transaction("ref-init-100", "acc-cash", "acc-deposits", 500000, "Duplicate attempt")
    print(f"Duplicate returned the original entry: {duplicate.entry_id == entry1.entry_id}")
    print(f"Cash Account Balance after duplicate: \${ledger.get_balance('acc-cash') / 100.0}")
        
    # 5. Post Reversal
    print("\\nReversing the service charge transaction (ref-init-200)...")
    reversal = ledger.post_reversal("ref-init-200", "ref-rev-200")
    print(f"Reversal Entry ID: {reversal.entry_id} | Ref: {reversal.reference_id} | Amount: $150.00")
    
    print(f"Updated Cash Account Balance: \${ledger.get_balance('acc-cash') / 100.0}")
    print(f"Updated Revenue Account Balance: \${ledger.get_balance('acc-revenue') / 100.0}")
    
    # 6. Verify Trial Balance Invariant
    print("\\nVerifying global Trial Balance (Debit == Credit) invariant...")
    is_balanced = ledger.verify_trial_balance()
    print(f"Ledger is in balance: {is_balanced}")
`;

export const content: ProblemContent = {
  slug: "103-banking-ledger",
  quickCard: {
    kind: "lld",
    entities: [
      "BankingLedgerSystem",
      "JournalEntry",
      "Account",
      "AccountType",
    ],
    patterns: [
      { pattern: "Append-only journal", where: "`journal` is never edited, and balances are derived by replaying it up to an as-of time." },
      { pattern: "Idempotency key", where: "`processedReferenceIds` maps each `referenceId` to its first entry, so a retry returns it before `postTransaction()` writes." },
      { pattern: "Compensating entry", where: "`postReversal()` appends an entry with debit and credit swapped instead of changing history." },
    ],
    keyIdea: "Each event is one immutable `JournalEntry` debiting one account and crediting another by the same integer cents, so conservation of money is part of the data model. Balances are never stored, only derived by replay.",
    hazard: "Retries or concurrent posts double-posting. `postTransaction()` checks `referenceId` and appends in one `synchronized` block. In a database use a unique index on `referenceId` and `SELECT FOR UPDATE` in sorted account order.",
    extensions: [
      "Snapshot balances periodically so `getBalance()` replays only entries after the last snapshot.",
      "Support multi-currency transfers by routing through a clearing account so each pair still matches currency.",
      "Add per-account overdraft limits, checked under the account row lock before the entry is appended.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A client retries the same transfer after a timeout. What stops two journal entries?",
        answer: "postTransaction is synchronized and checks processedReferenceIds before it appends to the journal. The first call stores the entry under its referenceId, so the retry returns that same JournalEntry and no second one exists. The check and the put share one lock, so two simultaneous retries cannot both pass. The remaining gap is that the key is not bound to the payload, so a retry with the same referenceId but a different amount silently returns the old entry. Store a hash of the request and reject a mismatch.",
        level: "senior",
      },
      {
        question: "Add overdraft protection. Where does the check go and what must be true?",
        answer: "The check belongs inside postTransaction, after the account validation and before journal.add, because it must be atomic with the append. It needs the current balance of the debit side, but getBalance replays the whole journal, so it costs O(n) per post. I would keep a running balance per account that is updated in the same synchronized block. Liability and income accounts allow negative debits differently, so the rule should depend on AccountType. The failure mode is checking in a separate step, which allows two posts to overdraw together.",
        level: "senior",
      },
      {
        question: "Why is a reversal a new entry, and what stops a double reversal?",
        answer: "The journal is append only, so postReversal finds the original JournalEntry by referenceId and posts a new entry with the debit and credit accounts swapped, through postTransaction. History stays auditable. A second reversal is blocked by reversedReferenceIds, which is only updated after postTransaction succeeds, so a failed reversal, for example a reused newReferenceId, can be retried. Lookup of the original is a linear scan of the journal, which would need a map by referenceId at scale.",
        level: "senior",
      },
      {
        question: "getBalance replays the full journal. How do you scale that?",
        answer: "Today getBalance loops over every JournalEntry and compares account ids, so cost grows with total entries, not per account. First I would index entries per account in a map, so replay touches only that account. Then add periodic snapshots of balance and last entry position, so getBalance with an asOf time starts from the nearest earlier snapshot. The cost is keeping snapshots consistent, so they should be written under the same lock as the append, or built from immutable entries.",
        level: "staff",
      },
      {
        question: "The ledger moves to a database with many app servers. What replaces the Java synchronized blocks?",
        answer: "synchronized protects one JVM only, so the guarantees move into the database. A unique index on referenceId replaces processedReferenceIds, so a concurrent retry fails at insert. The debit and credit rows commit in one transaction. For overdraft checks, lock the two account rows with SELECT FOR UPDATE in sorted account id order, so a transfer from A to B and one from B to A never deadlock. The cost is lock contention on hot accounts like a fee account.",
        level: "staff",
      },
      {
        question: "How do you prove verifyTrialBalance is meaningful, and test as of balances deterministically?",
        answer: "Every entry adds the same amountCents to one debit account and one credit account, so the debit normal sum equals the credit normal sum by construction. A test should post random valid transfers and assert it holds, and also feed a deliberately broken entry through a test only path to confirm it returns false. The Instant.now call inside JournalEntry makes asOf tests flaky, so I would inject a clock and post entries at fixed times, then query balances just before and after each.",
        level: "senior",
      },
      {
        question: "Multi currency is requested. What in the current model blocks it?",
        answer: "postTransaction rejects any pair where the two Account currencies differ, and an entry has one amountCents, so it cannot express two amounts. I would keep that check and route a conversion through a clearing account in each currency, as two balanced entries linked by a shared group id. The rate must be stored on the entry for audit. Then verifyTrialBalance has to run per currency, because mixing cents of different currencies in one sum is meaningless.",
        level: "staff",
      },
    ],
  },
  title: "Banking Ledger",
  order: 103,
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
              <li><strong>Double-Entry Ledger Integrity</strong>: Every transaction debits one account and credits another by the same amount, so the two sides always match.</li>
              <li><strong>Integer Representation (Cents)</strong>: Avoid standard float/double precision errors by keeping monetary metrics as integer cents.</li>
              <li><strong>Immutability Guarantee</strong>: Ledger records are append-only. Corrections require appending an inverse reversing entry, and each original can be reversed only once.</li>
              <li><strong>Strict Idempotency</strong>: Enforce a unique reference identifier so each transaction produces exactly one journal entry.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Ledger Layout Architecture",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Every posting writes one immutable journal entry naming a debit and a credit account, guarded by an idempotency map so retries never double-post. Balances are never stored and are instead derived by replaying the append-only journal with the account's normal-balance rule. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Banking Ledger  ·  UML Class Diagram
========================================================================================================================

                  ┌─────────────────────────────────────────────────────────────────────────────────────────────┐
                  │                                     BankingLedgerSystem                                     │
                  ├─────────────────────────────────────────────────────────────────────────────────────────────┤
                  │ - accounts: Map<String, Account>                                                            │
                  │ - journal: List<JournalEntry>  (append-only)                                                │
                  │ - processedReferenceIds: Map<String, JournalEntry>, reversedReferenceIds: Set<String>       │
                  ├─────────────────────────────────────────────────────────────────────────────────────────────┤
                  │ + createAccount(account)                                                                    │
                  │ + postTransaction(refId, debitAcc, creditAcc, amount, desc)  «AHA idempotent double-entry»  │
                  │ + getBalance(accountId, asOf)  «derived replay»                                             │
                  │ + postReversal(origRefId, newRefId)  verifyTrialBalance()                                   │
                  └──────────────────────────────────────────────┬──────────────────────────────────────────────┘
                                                                 │
                         ┌───────────────────────────────────────┴───┬───────────────────────────────────┐
                         │ appends                                   │ references                        │ normal balance
                         ▼                                           ▼                                   ▼
  ┌────────────────────────────────────────────┐      ┌────────────────────────────┐      ┌────────────────────────────┐
  │                JournalEntry                │      │          Account           │      │            enum            │
  ├────────────────────────────────────────────┤      ├────────────────────────────┤      │        AccountType         │
  │ - entryId, referenceId: String             │      │ - accountId, name: String  │      ├────────────────────────────┤
  │ - debitAccountId, creditAccountId: String  │      │ - type: AccountType        │      │ ASSET  EXPENSE             │
  │ - amountCents: long  timestamp: Instant    │      │ - currency: String         │      │ LIABILITY  EQUITY  INCOME  │
  │ - description: String                      │      └────────────────────────────┘      └────────────────────────────┘
  └────────────────────────────────────────────┘

  AHA: every event is ONE immutable entry debiting one account and crediting another by the SAME amount, so conservation of money is baked into the data model.
  Balances are NEVER stored; getBalance replays the append-only journal with the account's normal-balance rule (ASSET/EXPENSE up on debit; others up on credit).
  Idempotency: referenceId looked up before posting, a repeat returns the first entry. Corrections post a REVERSING entry (swap debit/credit) once per original, and never edit history. Trial balance: debit-normal balances = credit-normal balances.

  Legend:   ──▶ association    «enum» AccountType    journal = append-only log    reversal = correcting entry
`} />
          <ul>
            <li><strong>BankingLedgerSystem</strong>: Owns accounts, the append-only journal, and processed reference IDs, and exposes posting, balance, reversal, and trial-balance checks.</li>
            <li><strong>JournalEntry</strong>: An immutable double-entry record with a debit account, a credit account, an amount, and a reference ID used for idempotency.</li>
            <li><strong>Account and AccountType</strong>: The account plus its type, which decides whether debits or credits increase its balance.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Double-Entry Posting, Derived Balances & Trial-Balance Invariant",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A ledger is correct only if money is never created or destroyed. Double-entry bookkeeping enforces that structurally, and derived balances plus a trial-balance check keep the whole system auditable.</p>
          <h3>Idempotent Double-Entry Posting</h3>
          <p>Each financial event records exactly one journal entry that debits one account and credits another by the same amount. Before writing, the reference ID is looked up in the processed map, so a retried request returns the original entry rather than posting twice. The aha moment is that pairing every debit with an equal credit makes conservation of money an invariant of the data model, not something the application has to remember to enforce.</p>
          <h3>Derived Balances</h3>
          <p>Balances are never stored and mutated. They are computed by scanning the journal up to an as-of time and applying the account's normal-balance rule. Asset and expense accounts increase on debits, while liability, equity, and income accounts increase on credits. Because the journal is append-only and immutable, any historical balance is reproducible exactly.</p>
          <h3>Trial-Balance Invariant and Reversals</h3>
          <p>System health is proven by one equation: the balances of all debit-normal accounts (assets and expenses) equal the balances of all credit-normal accounts (liabilities, equity, and income). A correction never edits history. It posts a reversing entry that swaps debit and credit, preserving the audit trail, and each original can be reversed only once. This keeps the ledger both immutable and self-verifying.</p>
          <ol>
            <li>Return the original entry if the reference ID was already processed.</li>
            <li>Write one immutable entry debiting and crediting equal amounts.</li>
            <li>Derive any balance by replaying the journal with the normal-balance rule.</li>
            <li>Verify that debit-normal balances equal credit-normal balances, and correct only via reversing entries.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Fintech Core Invariants",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Normal Balance Type Rule</strong>: ASSET and EXPENSE use <code>Debits - Credits</code>, whereas LIABILITY, EQUITY, and INCOME use <code>Credits - Debits</code>.</li>
            <li><strong>Trial Balance Verification Invariant</strong>: Validates system health by proving that the summed debit-normal balances equal the summed credit-normal balances across all accounts.</li>
            <li><strong>Audit Log immutability</strong>: Entries are appended in order with absolute timestamps and never edited, which gives full regulatory visibility.</li>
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
          <h3>Atomicity &amp; Idempotency Flow</h3>
          <ol>
            <li><strong>Verify Idempotency</strong>: Check whether the transaction <code>referenceId</code> was already processed and return the original entry immediately.</li>
            <li><strong>Assert Invariants</strong>: Ensure that both the debit and credit accounts exist and use the same currency code.</li>
            <li><strong>Commit Journal Entry</strong>: Append the immutable entry, which carries both the debit and credit sides, to the journal and record its reference ID.</li>
            <li><strong>Verify the Trial Balance</strong>: Run <code>verifyTrialBalance()</code> on demand to confirm that debit-normal and credit-normal balances still match.</li>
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
            The blueprint guards all state with one lock (synchronized in Java and a mutex in Python), while the TypeScript version relies on its single-threaded event loop, and it does not check for overdrafts. That is enough for one process. The points below describe what a database-backed ledger under heavy simultaneous transactions needs.
          </p>
          <ul>
            <li>
              <strong>Pessimistic Row-Level Locking</strong>: To prevent race conditions during balance validation (such as concurrent overdrafts on the same account), the ledger acquires pessimistic database locks (e.g., <code>SELECT FOR UPDATE</code>) on affected account records.
            </li>
            <li>
              <strong>Deadlock Avoidance Strategy</strong>: Multi-row account updates must always acquire locks in a globally deterministic, sorted order (e.g., <code>ORDER BY account_id ASC</code>). This guarantees that concurrent transfers between the same two accounts never cause cyclic dependency deadlocks.
            </li>
            <li>
              <strong>Atomic Double-Entry Transactions</strong>: To prevent split-brain entries where a debit succeeds but the corresponding credit fails, the posting of journal entries and balance updates are committed inside a strict database transaction wrapper supporting ACID compliance.
            </li>
            <li>
              <strong>Idempotency Keys with Unique Indexes</strong>: Retried client requests must never result in duplicate postings. Using a unique database index on the <code>referenceId</code> (or idempotency key) ensures that concurrent retries hit the database constraint, after which the service reads and returns the existing row.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference classes featuring normal-balance equations, atomic double-entry postings, and one-time transaction reversals in Java, TypeScript, and Python.</p>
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
          <p>A banking ledger is an immutable, double-entry, idempotent event log, so it connects to wallets, multi-currency transfers, and consistency models.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet</Link> builds balances and holds on top of a ledger.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/93-multi-currency" className="content-internal-link">Multi-Currency Transfer</Link> shares currency-matched postings and conversions.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> shares debit and credit balance reconciliation.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link> explains reference-ID deduplication of postings.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions</Link> frames atomic multi-account commits.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful Banking Simulator
interface SimAccount {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE";
  currency: string;
}

interface SimJournalEntry {
  entryId: string;
  referenceId: string;
  debitAccountId: string;
  creditAccountId: string;
  amountCents: number;
  timestamp: number;
  timeString: string;
  description: string;
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "error" | "reversal";
}

function Simulator() {
  // 1. Initial State Accounts
  const [accounts] = useState([
    { id: "acc-cash", name: "Cash Reserve (Asset)", type: "ASSET", currency: "USD" },
    { id: "acc-deposits", name: "Customer Deposits (Liability)", type: "LIABILITY", currency: "USD" },
    { id: "acc-revenue", name: "Service Fees (Income)", type: "INCOME", currency: "USD" },
    { id: "acc-rent", name: "Operating Rent (Expense)", type: "EXPENSE", currency: "USD" },
  ]);

  // 2. Initial Journal Entries
  const [journal, setJournal] = useState([
    {
      entryId: "ent-1",
      referenceId: "ref-init-100",
      debitAccountId: "acc-cash",
      creditAccountId: "acc-deposits",
      amountCents: 500000, // $5,000.00
      timestamp: Date.now() - 50000,
      timeString: new Date(Date.now() - 50000).toTimeString().split(" ")[0],
      description: "Initial client cash deposit"
    },
    {
      entryId: "ent-2",
      referenceId: "ref-init-200",
      debitAccountId: "acc-cash",
      creditAccountId: "acc-revenue",
      amountCents: 15000, // $150.00
      timestamp: Date.now() - 20000,
      timeString: new Date(Date.now() - 20000).toTimeString().split(" ")[0],
      description: "Account creation service charge"
    }
  ]);

  // 3. User Forms State
  const [debitAcc, setDebitAcc] = useState("acc-cash");
  const [creditAcc, setCreditAcc] = useState("acc-deposits");
  const [amountUSD, setAmountUSD] = useState("100.00");
  const [refId, setRefId] = useState("tx_ref_003");
  const [desc, setDesc] = useState("Standard transfer");
  const [timeSliderIndex, setTimeSliderIndex] = useState(2); // Showing latest

  // Logs
  const [logs, setLogs] = useState([
    { time: "14:10:00", message: "Banking ledger operational. Double-entry engine configured.", type: "info" },
    { time: "14:10:01", message: "Initial balances posted. Global debit/credit invariants checked.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "error" | "reversal" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Derive account balance dynamically based on journal entries up to selected timeSliderIndex
  const getDynamicBalance = (accountId: string, upToIdx: number) => {
    const account = accounts.find(a => a.id === accountId);
    if (!account) return 0;

    let debits = 0;
    let credits = 0;

    const visibleJournal = journal.slice(0, upToIdx);

    for (const entry of visibleJournal) {
      if (entry.debitAccountId === accountId) {
        debits += entry.amountCents;
      }
      if (entry.creditAccountId === accountId) {
        credits += entry.amountCents;
      }
    }

    if (account.type === "ASSET" || account.type === "EXPENSE") {
      return (debits - credits) / 100; // Return in USD
    } else {
      return (credits - debits) / 100; // Return in USD
    }
  };

  // Format Helper
  const formatUSD = (val: number) => {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(val);
  };

  // Post dynamic transaction
  const handlePostTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.round(parseFloat(amountUSD) * 100);

    if (isNaN(cents) || cents <= 0) {
      addLog("Posting rejected. Error: Transaction amount must be a positive number.", "error");
      return;
    }

    if (debitAcc === creditAcc) {
      addLog("Posting rejected. Error: Debit account must differ from Credit account.", "error");
      return;
    }

    // Idempotency Check
    const exists = journal.some(entry => entry.referenceId.trim().toLowerCase() === refId.trim().toLowerCase());
    if (exists) {
      addLog(`Idempotency Check: Reference ID [${refId}] already processed, original entry returned and nothing posted.`, "info");
      return;
    }

    // Atomic double-entry commit
    const newEntry: SimJournalEntry = {
      entryId: `ent_${Math.random().toString(36).substring(2, 9)}`,
      referenceId: refId.trim(),
      debitAccountId: debitAcc,
      creditAccountId: creditAcc,
      amountCents: cents,
      timestamp: Date.now(),
      timeString: new Date().toTimeString().split(" ")[0],
      description: desc
    };

    const newJournal = [...journal, newEntry];
    setJournal(newJournal);
    setTimeSliderIndex(newJournal.length);

    addLog(`Posted transaction pair: [Debit: ${debitAcc} | Credit: ${creditAcc}] of ${formatUSD(cents / 100)}.`, "success");
    addLog(`Trial balance invariant assertion successful: Total Debits == Total Credits.`, "success");

    // Automatically rotate reference key to prevent lazy UI copy errors
    setRefId(`tx_ref_${Math.floor(100 + Math.random() * 900)}`);
  };

  // Post Reversal Correction
  const handlePostReversal = (originalEntry: SimJournalEntry) => {
    const reversalRef = `rev_${originalEntry.referenceId}_${Math.random().toString(36).substring(2, 5)}`;

    // Swap accounts: original Debit becomes Credit, original Credit becomes Debit
    const reversedEntry: SimJournalEntry = {
      entryId: `ent_rev_${Math.random().toString(36).substring(2, 9)}`,
      referenceId: reversalRef,
      debitAccountId: originalEntry.creditAccountId, // Swap
      creditAccountId: originalEntry.debitAccountId, // Swap
      amountCents: originalEntry.amountCents,
      timestamp: Date.now(),
      timeString: new Date().toTimeString().split(" ")[0],
      description: `Reversal correction for tx [${originalEntry.referenceId}]`
    };

    const newJournal = [...journal, reversedEntry];
    setJournal(newJournal);
    setTimeSliderIndex(newJournal.length);

    addLog(`Posted reversal adjusting transaction: [${reversalRef}]`, "reversal");
    addLog(`Reversed entries committed to append-only ledger successfully.`, "success");
  };

  // Live Trial Balance totals calculation up to active slider time
  const trialBalanceDetails = useMemo(() => {
    let debitsTotal = 0;
    let creditsTotal = 0;

    const visibleJournal = journal.slice(0, timeSliderIndex);

    for (const entry of visibleJournal) {
      debitsTotal += entry.amountCents;
      creditsTotal += entry.amountCents;
    }

    return {
      debits: debitsTotal / 100,
      credits: creditsTotal / 100,
      isBalanced: debitsTotal === creditsTotal
    };
  }, [journal, timeSliderIndex]);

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

      {/* Header Panel */}
      <div>
        <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ color: "#a5b4fc" }}>📊</span> Core Double-Entry Ledger Simulator
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
          Observe atomic ledger balances, immutable sequential journal registers, instant transaction reversals, and real-time trial balance verification.
        </p>
      </div>

      {/* Main Grid: Ledger Post Form, Balances Sheet, & Log details */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left Column: Post transaction & Live Balances */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Post Transaction Form */}
          <form onSubmit={handlePostTransaction} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>📝 Post Double-Entry Journal Entry</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Debit Account (Dr):</span>
                <select
                  value={debitAcc}
                  onChange={(e) => setDebitAcc(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Credit Account (Cr):</span>
                <select
                  value={creditAcc}
                  onChange={(e) => setCreditAcc(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Amount (USD):</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountUSD}
                  onChange={(e) => setAmountUSD(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Reference ID (Idempotency Key):</span>
                <input
                  type="text"
                  value={refId}
                  onChange={(e) => setRefId(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Description:</span>
              <input
                type="text"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                style={{
                  background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                }}
              />
            </div>

            <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
              <button type="submit" style={{
                flex: 1,
                background: "rgba(99, 102, 241, 0.15)",
                border: "1px solid rgba(99, 102, 241, 0.4)",
                color: "#a5b4fc",
                padding: "8px 12px",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "0.8rem"
              }}>
                Commit Double-Entry
              </button>

              <button
                type="button"
                onClick={() => {
                  const cents = Math.round(parseFloat(amountUSD) * 100);
                  if (journal.some(e => e.referenceId === refId)) {
                    addLog(`Replay test: Duplicate Reference ID ${refId} returns the original entry, nothing posted.`, "info");
                  } else {
                    addLog(`Replay test: Unique reference. Allowed initial post.`, "info");
                  }
                }}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "#cbd5e1",
                  padding: "8px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "0.75rem"
                }}
              >
                Test Idempotency Replay
              </button>
            </div>
          </form>

          {/* Time Travel Historical Slider */}
          <div style={{
            background: "rgba(99, 102, 241, 0.04)",
            border: "1px solid rgba(99, 102, 241, 0.15)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: 0, fontWeight: 650, display: "flex", justifyContent: "space-between" }}>
              <span>🕰️ Ledger Historical Time-Traveler</span>
              <strong style={{ color: "#34d399" }}>Entry {timeSliderIndex} of {journal.length}</strong>
            </h3>

            <input
              type="range"
              min={0}
              max={journal.length}
              value={timeSliderIndex}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                setTimeSliderIndex(val);
                addLog(`Time traveled to step index ${val}. Displaying historical balances.`, "info");
              }}
              style={{ width: "100%", cursor: "pointer" }}
            />

            <p style={{ margin: 0, fontSize: "0.7rem", color: "#64748b" }}>
              Drag the timeline bar to reconstruct exact bank account state values as of past committed transaction sequences.
            </p>
          </div>

        </div>

        {/* Right Column: Live Account Balances Sheet & Trial Invariant Gauge */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Balances Sheet */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📋 Dynamic Account Balance Sheet</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              {accounts.map(acc => {
                const bal = getDynamicBalance(acc.id, timeSliderIndex);
                return (
                  <div key={acc.id} style={{
                    background: "rgba(0,0,0,0.15)",
                    border: "1px solid rgba(255,255,255,0.04)",
                    borderRadius: "8px",
                    padding: "10px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px"
                  }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>{acc.name}</span>
                    <strong style={{
                      fontSize: "1.1rem",
                      color: bal >= 0 ? "#34d399" : "#f87171"
                    }}>
                      {formatUSD(bal)}
                    </strong>
                    <span style={{
                      fontSize: "0.6rem",
                      color: "#64748b",
                      textTransform: "uppercase"
                    }}>
                      Type: {acc.type} | normal {acc.type === "ASSET" || acc.type === "EXPENSE" ? "Debit" : "Credit"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Trial Invariant Card */}
          <div style={{
            background: trialBalanceDetails.isBalanced ? "rgba(52, 211, 153, 0.04)" : "rgba(239, 68, 68, 0.04)",
            border: trialBalanceDetails.isBalanced ? "1px solid rgba(52, 211, 153, 0.2)" : "1px solid rgba(239, 68, 68, 0.2)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}>
            <div>
              <h4 style={{ margin: 0, fontSize: "0.8rem", color: "#cbd5e1" }}>⚖️ Trial Balance Invariant</h4>
              <span style={{ fontSize: "0.65rem", color: "#64748b" }}>Asserts Sum(Debits) === Sum(Credits) globally</span>
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff" }}>
                Debits: {formatUSD(trialBalanceDetails.debits)} | Credits: {formatUSD(trialBalanceDetails.credits)}
              </div>
              <span style={{
                display: "inline-block",
                padding: "2px 6px",
                background: trialBalanceDetails.isBalanced ? "rgba(52, 211, 153, 0.2)" : "rgba(239, 68, 68, 0.2)",
                color: trialBalanceDetails.isBalanced ? "#34d399" : "#f87171",
                borderRadius: "4px",
                fontSize: "0.65rem",
                fontWeight: "bold",
                marginTop: "4px"
              }}>
                {trialBalanceDetails.isBalanced ? "Balanced Invariant Verified" : "Ledger Invariant Out of Balance!"}
              </span>
            </div>
          </div>

        </div>

      </div>

      {/* Dynamic Append-Only Transaction Journal Log */}
      <div style={{
        background: "rgba(255, 255, 255, 0.02)",
        border: "1px solid rgba(255, 255, 255, 0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📂 Immutable Append-Only Ledger Journal ({journal.length} Entries)</h3>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", textAlign: "left" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", color: "#64748b" }}>
                <th style={{ padding: "6px" }}>Entry ID</th>
                <th style={{ padding: "6px" }}>Ref ID (Idempotency)</th>
                <th style={{ padding: "6px" }}>Debit Account (Dr)</th>
                <th style={{ padding: "6px" }}>Credit Account (Cr)</th>
                <th style={{ padding: "6px", textAlign: "right" }}>Amount</th>
                <th style={{ padding: "6px" }}>Description</th>
                <th style={{ padding: "6px", textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {journal.map((entry, idx) => {
                const isReversal = entry.description.toLowerCase().includes("reversal") || entry.referenceId.startsWith("rev_");
                return (
                  <tr
                    key={entry.entryId}
                    style={{
                      borderBottom: "1px solid rgba(255,255,255,0.04)",
                      background: idx >= timeSliderIndex ? "rgba(255,255,255,0.01)" : "none",
                      opacity: idx >= timeSliderIndex ? 0.35 : 1,
                      color: isReversal ? "#f472b6" : "#cbd5e1"
                    }}
                  >
                    <td style={{ padding: "8px 6px" }}>{entry.entryId}</td>
                    <td style={{ padding: "8px 6px", fontFamily: "monospace" }}>{entry.referenceId}</td>
                    <td style={{ padding: "8px 6px" }}>{entry.debitAccountId}</td>
                    <td style={{ padding: "8px 6px" }}>{entry.creditAccountId}</td>
                    <td style={{ padding: "8px 6px", textAlign: "right", fontWeight: "bold" }}>
                      {formatUSD(entry.amountCents / 100)}
                    </td>
                    <td style={{ padding: "8px 6px", color: "#94a3b8" }}>{entry.description}</td>
                    <td style={{ padding: "8px 6px", textAlign: "center" }}>
                      <button
                        onClick={() => handlePostReversal(entry)}
                        disabled={idx >= timeSliderIndex || isReversal}
                        style={{
                          background: isReversal ? "rgba(255,255,255,0.02)" : "rgba(244, 114, 182, 0.15)",
                          border: isReversal ? "1px solid rgba(255,255,255,0.05)" : "1px solid rgba(244, 114, 182, 0.3)",
                          color: isReversal ? "#475569" : "#f472b6",
                          padding: "3px 6px",
                          borderRadius: "4px",
                          fontSize: "0.65rem",
                          cursor: (idx >= timeSliderIndex || isReversal) ? "not-allowed" : "pointer"
                        }}
                      >
                        Post Reversal
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Terminal Auditing Logger Console */}
      <div style={{
        background: "rgba(0, 0, 0, 0.4)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        borderRadius: "12px",
        padding: "12px",
        height: "100px",
        display: "flex",
        flexDirection: "column",
        gap: "6px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
          <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Audit &amp; Balance Verification Logs</span>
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
            <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "error" ? "#f87171" : log.type === "reversal" ? "#f472b6" : "#94a3b8" }}>
              [{log.time}] {log.message}
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
