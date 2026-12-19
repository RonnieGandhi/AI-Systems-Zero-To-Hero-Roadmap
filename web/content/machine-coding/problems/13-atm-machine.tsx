import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "ATM Machine";
export const summary = "Design an ATM system supporting authentication, balance inquiry, cash withdrawal, and deposit with concurrent account access safety.";
export const category = "Fintech";
export const difficulty = 3;
export const keyFocus = "Chain of Responsibility & State Pattern";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface ATMState {
    void insertCard(ATMMachine atm, String accountNumber);
    void enterPin(ATMMachine atm, String pin);
    void withdraw(ATMMachine atm, int amount);
    void cancel(ATMMachine atm);
}

class IdleState implements ATMState {
    @Override
    public void insertCard(ATMMachine atm, String accountNumber) {
        Account acc = atm.getAccount(accountNumber);
        if (acc != null) {
            atm.setActiveAccount(acc);
            atm.setState(new CardInsertedState());
            System.out.println("[ATM State] Card inserted successfully for: " + accountNumber);
        } else {
            System.out.println("[ATM State] Invalid Card: Account not found.");
        }
    }
    @Override public void enterPin(ATMMachine atm, String pin) { System.out.println("[ATM ERROR] Please insert card first."); }
    @Override public void withdraw(ATMMachine atm, int amount) { System.out.println("[ATM ERROR] Please insert card first."); }
    @Override public void cancel(ATMMachine atm) { System.out.println("[ATM ERROR] No active session to cancel."); }
}

class CardInsertedState implements ATMState {
    @Override public void insertCard(ATMMachine atm, String accountNumber) { System.out.println("[ATM ERROR] Card already inside."); }
    @Override
    public void enterPin(ATMMachine atm, String pin) {
        if (atm.getActiveAccount().verifyPin(pin)) {
            atm.setState(new PinVerifiedState());
            System.out.println("[ATM State] PIN Verified. Welcome back!");
        } else {
            System.out.println("[ATM State] Incorrect PIN. Session terminated.");
            atm.cancel();
        }
    }
    @Override public void withdraw(ATMMachine atm, int amount) { System.out.println("[ATM ERROR] Please enter PIN first."); }
    @Override
    public void cancel(ATMMachine atm) {
        System.out.println("[ATM State] Session cancelled. Card returned.");
        atm.setActiveAccount(null);
        atm.setState(new IdleState());
    }
}

class PinVerifiedState implements ATMState {
    @Override public void insertCard(ATMMachine atm, String accountNumber) { System.out.println("[ATM ERROR] Card already inside."); }
    @Override public void enterPin(ATMMachine atm, String pin) { System.out.println("[ATM ERROR] PIN already verified."); }
    @Override
    public void withdraw(ATMMachine atm, int amount) {
        if (amount <= 0) {
            System.out.println("[ATM ERROR] Withdrawal amount must be positive.");
            return;
        }
        atm.setState(new DispensingState());
        System.out.println("[ATM State] Processing withdrawal of $" + amount + "...");
        atm.dispenseCash(amount);
    }
    @Override
    public void cancel(ATMMachine atm) {
        System.out.println("[ATM State] Ejecting card. Session completed.");
        atm.setActiveAccount(null);
        atm.setState(new IdleState());
    }
}

class DispensingState implements ATMState {
    @Override public void insertCard(ATMMachine atm, String accNum) { System.out.println("[ATM ERROR] Please wait, currently dispensing."); }
    @Override public void enterPin(ATMMachine atm, String pin) { System.out.println("[ATM ERROR] Please wait, currently dispensing."); }
    @Override public void withdraw(ATMMachine atm, int amount) { System.out.println("[ATM ERROR] Please wait, currently dispensing."); }
    @Override public void cancel(ATMMachine atm) { System.out.println("[ATM ERROR] Cannot cancel while dispensing cash."); }
}

interface CashDispenseChain {
    void setNext(CashDispenseChain next);
    boolean dispense(int amount, Map<Integer, Integer> dispensedNotes, Map<Integer, Integer> inventory);
}

class NoteDispenser implements CashDispenseChain {
    private final int denomination;
    private CashDispenseChain next;

    public NoteDispenser(int denomination) {
        this.denomination = denomination;
    }

    @Override
    public void setNext(CashDispenseChain next) {
        this.next = next;
    }

    @Override
    public boolean dispense(int amount, Map<Integer, Integer> dispensedNotes, Map<Integer, Integer> inventory) {
        if (amount <= 0) return true;
        int available = inventory.getOrDefault(denomination, 0);
        int needed = amount / denomination;
        int actual = Math.min(needed, available);

        if (actual > 0) {
            dispensedNotes.put(denomination, actual);
            amount -= actual * denomination;
        }

        if (amount > 0) {
            if (next != null) {
                return next.dispense(amount, dispensedNotes, inventory);
            }
            return false;
        }
        return true;
    }
}

class CashDispenser {
    private final Map<Integer, Integer> noteInventory = new ConcurrentHashMap<>();
    private final CashDispenseChain chain;
    private final ReentrantLock lock = new ReentrantLock();
    private static final int[] DENOMS = {100, 50, 20};

    public CashDispenser() {
        noteInventory.put(100, 20); // $2000
        noteInventory.put(50, 40);  // $2000
        noteInventory.put(20, 100); // $2000

        CashDispenseChain c100 = new NoteDispenser(100);
        CashDispenseChain c50 = new NoteDispenser(50);
        CashDispenseChain c20 = new NoteDispenser(20);

        c100.setNext(c50);
        c50.setNext(c20);
        this.chain = c100;
    }

    public boolean dispense(int amount) {
        lock.lock();
        try {
            Map<Integer, Integer> dispensed = new HashMap<>();
            if (!chain.dispense(amount, dispensed, noteInventory)) {
                // Greedy got stuck, so look for any exact combination within the stock.
                dispensed = new LinkedHashMap<>();
                if (!searchExact(0, amount, dispensed)) dispensed = null;
            }
            if (dispensed != null) {
                for (Map.Entry<Integer, Integer> entry : dispensed.entrySet()) {
                    noteInventory.put(entry.getKey(), noteInventory.get(entry.getKey()) - entry.getValue());
                }
                System.out.println("[Dispenser] Dispensed bills: " + dispensed);
                return true;
            }
            System.out.println("[Dispenser] Cannot dispense requested amount with current bill combinations!");
            return false;
        } finally {
            lock.unlock();
        }
    }

    // Bounded backtracking over at most (stock + 1) counts per denomination, highest note first.
    private boolean searchExact(int idx, int remaining, Map<Integer, Integer> out) {
        if (remaining == 0) return true;
        if (idx == DENOMS.length) return false;
        int d = DENOMS[idx];
        int max = Math.min(remaining / d, noteInventory.getOrDefault(d, 0));
        for (int count = max; count >= 0; count--) {
            if (count > 0) out.put(d, count);
            if (searchExact(idx + 1, remaining - count * d, out)) return true;
            out.remove(d);
        }
        return false;
    }
}

class Account {
    private final String accountNumber;
    private final String pin;
    private double balance;
    private final ReentrantLock lock = new ReentrantLock();

    public Account(String accountNumber, String pin, double initialBalance) {
        this.accountNumber = accountNumber;
        this.pin = pin;
        this.balance = initialBalance;
    }

    public String getAccountNumber() { return accountNumber; }
    public boolean verifyPin(String enteredPin) { return pin.equals(enteredPin); }
    
    public double getBalance() {
        lock.lock();
        try { return balance; } finally { lock.unlock(); }
    }

    public boolean debit(double amount) {
        lock.lock();
        try {
            if (balance >= amount) {
                balance -= amount;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public void credit(double amount) {
        lock.lock();
        try {
            balance += amount;
        } finally {
            lock.unlock();
        }
    }
}

class ATMMachine {
    private ATMState state = new IdleState();
    private Account activeAccount = null;
    private final CashDispenser dispenser = new CashDispenser();
    private final Map<String, Account> accounts = new ConcurrentHashMap<>();
    private final ReentrantLock atmLock = new ReentrantLock();

    public void registerAccount(Account acc) {
        accounts.put(acc.getAccountNumber(), acc);
    }

    public Account getAccount(String accountNumber) {
        return accounts.get(accountNumber);
    }

    public void setState(ATMState state) {
        this.state = state;
    }

    public void setActiveAccount(Account acc) {
        this.activeAccount = acc;
    }

    public Account getActiveAccount() {
        return activeAccount;
    }

    public void insertCard(String accountNumber) {
        atmLock.lock();
        try { state.insertCard(this, accountNumber); } finally { atmLock.unlock(); }
    }

    public void enterPin(String pin) {
        atmLock.lock();
        try { state.enterPin(this, pin); } finally { atmLock.unlock(); }
    }

    public void withdraw(int amount) {
        atmLock.lock();
        try { state.withdraw(this, amount); } finally { atmLock.unlock(); }
    }

    public void cancel() {
        atmLock.lock();
        try { state.cancel(this); } finally { atmLock.unlock(); }
    }

    public void dispenseCash(int amount) {
        if (activeAccount == null) return;
        if (activeAccount.debit(amount)) {
            if (dispenser.dispense(amount)) {
                System.out.println("[ATM Success] Completed withdraw of $" + amount + ". Ejecting card.");
                state = new IdleState();
                activeAccount = null;
            } else {
                System.out.println("[ATM Error] Dispensation error. Restoring account balance.");
                activeAccount.credit(amount);
                state = new PinVerifiedState();
            }
        } else {
            System.out.println("[ATM Error] Insufficient account balance.");
            state = new PinVerifiedState();
        }
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== ATM CONCURRENT SIMULATION DRIVER ===");
        ATMMachine atm = new ATMMachine();
        Account acc = new Account("1234-5678", "4321", 500.00);
        atm.registerAccount(acc);

        System.out.println("Initial Balance: $" + acc.getBalance());
        
        atm.insertCard("1234-5678");
        atm.enterPin("4321");
        // Greedy picks 2x100, 1x50, 1x20 and is left with 10, so the exact search takes over and finds 2x100 + 4x20.
        atm.withdraw(280);

        System.out.println("Final Account Balance: $" + acc.getBalance());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface ATMState {
  insertCard(atm: ATMMachine, accountNumber: string): void;
  enterPin(atm: ATMMachine, pin: string): void;
  withdraw(atm: ATMMachine, amount: number): void;
  cancel(atm: ATMMachine): void;
}

export class IdleState implements ATMState {
  insertCard(atm: ATMMachine, accountNumber: string): void {
    const acc = atm.getAccount(accountNumber);
    if (acc) {
      atm.setActiveAccount(acc);
      atm.setState(new CardInsertedState());
      console.log(\`[ATM State] Card inserted successfully for: \${accountNumber}\`);
    } else {
      console.log("[ATM State] Invalid Card: Account not found.");
    }
  }
  enterPin(): void { console.log("[ATM ERROR] Please insert card first."); }
  withdraw(): void { console.log("[ATM ERROR] Please insert card first."); }
  cancel(): void { console.log("[ATM ERROR] No active session to cancel."); }
}

export class CardInsertedState implements ATMState {
  insertCard(): void { console.log("[ATM ERROR] Card already inside."); }
  enterPin(atm: ATMMachine, pin: string): void {
    if (atm.getActiveAccount()?.verifyPin(pin)) {
      atm.setState(new PinVerifiedState());
      console.log("[ATM State] PIN Verified. Welcome!");
    } else {
      console.log("[ATM State] Incorrect PIN. Session terminated.");
      atm.cancel();
    }
  }
  withdraw(): void { console.log("[ATM ERROR] Please enter PIN first."); }
  cancel(atm: ATMMachine): void {
    console.log("[ATM State] Session cancelled. Card returned.");
    atm.setActiveAccount(null);
    atm.setState(new IdleState());
  }
}

export class PinVerifiedState implements ATMState {
  insertCard(): void { console.log("[ATM ERROR] Card already inside."); }
  enterPin(): void { console.log("[ATM ERROR] PIN already verified."); }
  withdraw(atm: ATMMachine, amount: number): void {
    if (amount <= 0) {
      console.log("[ATM ERROR] Withdrawal amount must be positive.");
      return;
    }
    atm.setState(new DispensingState());
    console.log(\`[ATM State] Processing withdrawal of $\${amount}...\`);
    atm.dispenseCash(amount);
  }
  cancel(atm: ATMMachine): void {
    console.log("[ATM State] Ejecting card. Session completed.");
    atm.setActiveAccount(null);
    atm.setState(new IdleState());
  }
}

export class DispensingState implements ATMState {
  insertCard(): void { console.log("[ATM ERROR] Please wait, currently dispensing."); }
  enterPin(): void { console.log("[ATM ERROR] Please wait, currently dispensing."); }
  withdraw(): void { console.log("[ATM ERROR] Please wait, currently dispensing."); }
  cancel(): void { console.log("[ATM ERROR] Cannot cancel while dispensing cash."); }
}

export interface CashDispenseChain {
  setNext(next: CashDispenseChain): void;
  dispense(amount: number, dispensedNotes: Map<number, number>, inventory: Map<number, number>): boolean;
}

export class NoteDispenser implements CashDispenseChain {
  private next: CashDispenseChain | null = null;
  constructor(private denomination: number) {}

  setNext(next: CashDispenseChain): void {
    this.next = next;
  }

  dispense(amount: number, dispensedNotes: Map<number, number>, inventory: Map<number, number>): boolean {
    if (amount <= 0) return true;
    const available = inventory.get(this.denomination) ?? 0;
    const needed = Math.floor(amount / this.denomination);
    const actual = Math.min(needed, available);

    if (actual > 0) {
      dispensedNotes.set(this.denomination, actual);
      amount -= actual * this.denomination;
    }

    if (amount > 0) {
      if (this.next) {
        return this.next.dispense(amount, dispensedNotes, inventory);
      }
      return false;
    }
    return true;
  }
}

export class CashDispenser {
  private static readonly DENOMS = [100, 50, 20];
  private noteInventory = new Map<number, number>();
  private chain: CashDispenseChain;

  constructor() {
    this.noteInventory.set(100, 20);
    this.noteInventory.set(50, 40);
    this.noteInventory.set(20, 100);

    const c100 = new NoteDispenser(100);
    const c50 = new NoteDispenser(50);
    const c20 = new NoteDispenser(20);

    c100.setNext(c50);
    c50.setNext(c20);
    this.chain = c100;
  }

  public dispense(amount: number): boolean {
    let dispensed: Map<number, number> | null = new Map<number, number>();
    if (!this.chain.dispense(amount, dispensed, this.noteInventory)) {
      // Greedy got stuck, so look for any exact combination within the stock.
      dispensed = new Map<number, number>();
      if (!this.searchExact(0, amount, dispensed)) dispensed = null;
    }
    if (dispensed) {
      dispensed.forEach((qty, denom) => {
        const curr = this.noteInventory.get(denom) ?? 0;
        this.noteInventory.set(denom, curr - qty);
      });
      console.log("[Dispenser] Dispensed bills:", Object.fromEntries(dispensed));
      return true;
    }
    console.log(\`[Dispenser] Cannot dispense requested amount $\${amount} with current note inventory.\`);
    return false;
  }

  // Bounded backtracking over at most (stock + 1) counts per denomination, highest note first.
  private searchExact(idx: number, remaining: number, out: Map<number, number>): boolean {
    if (remaining === 0) return true;
    if (idx === CashDispenser.DENOMS.length) return false;
    const d = CashDispenser.DENOMS[idx];
    const max = Math.min(Math.floor(remaining / d), this.noteInventory.get(d) ?? 0);
    for (let count = max; count >= 0; count--) {
      if (count > 0) out.set(d, count);
      if (this.searchExact(idx + 1, remaining - count * d, out)) return true;
      out.delete(d);
    }
    return false;
  }
}

export class Account {
  constructor(
    public readonly accountNumber: string,
    private readonly pin: string,
    private balance: number
  ) {}

  public verifyPin(enteredPin: string): boolean {
    return this.pin === enteredPin;
  }

  public getBalance(): number {
    return this.balance;
  }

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

export class ATMMachine {
  private state: ATMState = new IdleState();
  private activeAccount: Account | null = null;
  private dispenser = new CashDispenser();
  private accounts = new Map<string, Account>();

  public registerAccount(acc: Account): void {
    this.accounts.set(acc.accountNumber, acc);
  }

  public getAccount(accountNumber: string): Account | undefined {
    return this.accounts.get(accountNumber);
  }

  public setState(state: ATMState): void {
    this.state = state;
  }

  public getActiveAccount(): Account | null {
    return this.activeAccount;
  }

  public setActiveAccount(acc: Account | null): void {
    this.activeAccount = acc;
  }

  public insertCard(accountNumber: string): void {
    this.state.insertCard(this, accountNumber);
  }

  public enterPin(pin: string): void {
    this.state.enterPin(this, pin);
  }

  public withdraw(amount: number): void {
    this.state.withdraw(this, amount);
  }

  public cancel(): void {
    this.state.cancel(this);
  }

  public dispenseCash(amount: number): void {
    if (!this.activeAccount) return;
    if (this.activeAccount.debit(amount)) {
      if (this.dispenser.dispense(amount)) {
        console.log(\`[ATM Success] Ejected card. Withdraw of $\${amount} complete.\`);
        this.state = new IdleState();
        this.activeAccount = null;
      } else {
        console.log("[ATM Error] Dispensing failed! Reverting account balance debit.");
        this.activeAccount.credit(amount);
        this.state = new PinVerifiedState();
      }
    } else {
      console.log("[ATM Error] Insufficient funds.");
      this.state = new PinVerifiedState();
    }
  }
}

// Driver Simulation
export function runDriver() {
  console.log("=== ATM TS DRIVER SIMULATION ===");
  const atm = new ATMMachine();
  const acc = new Account("TS-ATM-123", "9999", 1000);
  atm.registerAccount(acc);

  console.log("Initial Balance:", acc.getBalance());
  atm.insertCard("TS-ATM-123");
  atm.enterPin("9999");
  atm.withdraw(370); // Should yield: 3x$100, 1x$50, 1x$20 = $370
  console.log("Post-withdraw Balance:", acc.getBalance());

  // Greedy takes 2x100, 1x50, 1x20 and is left with 10, so the exact search finds 2x100 + 4x20.
  atm.insertCard("TS-ATM-123");
  atm.enterPin("9999");
  atm.withdraw(280);
  console.log("Final Balance:", acc.getBalance());
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from abc import ABC, abstractmethod

class ATMState(ABC):
    @abstractmethod
    def insert_card(self, atm, account_number: str): pass
    @abstractmethod
    def enter_pin(self, atm, pin: str): pass
    @abstractmethod
    def withdraw(self, atm, amount: int): pass
    @abstractmethod
    def cancel(self, atm): pass

class IdleState(ATMState):
    def insert_card(self, atm, account_number: str):
        acc = atm.get_account(account_number)
        if acc:
            atm.active_account = acc
            atm.state = CardInsertedState()
            print(f"[ATM State] Card inserted successfully for: {account_number}")
        else:
            print("[ATM State] Account not found.")

    def enter_pin(self, atm, pin: str): print("[ATM ERROR] Insert card first.")
    def withdraw(self, atm, amount: int): print("[ATM ERROR] Insert card first.")
    def cancel(self, atm): print("[ATM ERROR] No transaction active.")

class CardInsertedState(ATMState):
    def insert_card(self, atm, account_number: str): print("[ATM ERROR] Card already inside.")
    def enter_pin(self, atm, pin: str):
        if atm.active_account.verify_pin(pin):
            atm.state = PinVerifiedState()
            print("[ATM State] PIN verified. Welcome.")
        else:
            print("[ATM State] Incorrect PIN. Card ejected.")
            atm.cancel()

    def withdraw(self, atm, amount: int): print("[ATM ERROR] Verify PIN first.")
    def cancel(self, atm):
        print("[ATM State] Session cancelled. Card returned.")
        atm.active_account = None
        atm.state = IdleState()

class PinVerifiedState(ATMState):
    def insert_card(self, atm, account_number: str): print("[ATM ERROR] Card already inside.")
    def enter_pin(self, atm, pin: str): print("[ATM ERROR] PIN already verified.")
    def withdraw(self, atm, amount: int):
        if amount <= 0:
            print("[ATM ERROR] Withdrawal amount must be positive.")
            return
        atm.state = DispensingState()
        print(f"[ATM State] Processing withdrawal of \${amount}...")
        atm.dispense_cash(amount)

    def cancel(self, atm):
        print("[ATM State] Card returned. Session finished.")
        atm.active_account = None
        atm.state = IdleState()

class DispensingState(ATMState):
    def insert_card(self, atm, account_number: str): print("[ATM State] Busy dispensing cash.")
    def enter_pin(self, atm, pin: str): print("[ATM State] Busy dispensing cash.")
    def withdraw(self, atm, amount: int): print("[ATM State] Busy dispensing cash.")
    def cancel(self, atm): print("[ATM State] Cannot cancel while dispensing.")

class CashDispenseChain(ABC):
    def __init__(self, denomination: int):
        self.denomination = denomination
        self.next_node = None

    def set_next(self, next_node):
        self.next_node = next_node

    @abstractmethod
    def dispense(self, amount: int, dispensed: dict, inventory: dict) -> bool: pass

class NoteDispenser(CashDispenseChain):
    def dispense(self, amount: int, dispensed: dict, inventory: dict) -> bool:
        if amount <= 0:
            return True
        available = inventory.get(self.denomination, 0)
        needed = amount // self.denomination
        actual = min(needed, available)

        if actual > 0:
            dispensed[self.denomination] = actual
            amount -= actual * self.denomination

        if amount > 0:
            if self.next_node:
                return self.next_node.dispense(amount, dispensed, inventory)
            return False
        return True

class CashDispenser:
    DENOMS = (100, 50, 20)

    def __init__(self):
        self.note_inventory = {100: 20, 50: 40, 20: 100}
        self.chain = NoteDispenser(100)
        c50 = NoteDispenser(50)
        c20 = NoteDispenser(20)
        self.chain.set_next(c50)
        c50.set_next(c20)
        self._lock = threading.Lock()

    def dispense(self, amount: int) -> bool:
        with self._lock:
            dispensed = {}
            if not self.chain.dispense(amount, dispensed, self.note_inventory):
                # Greedy got stuck, so look for any exact combination within the stock.
                dispensed = {}
                if not self._search_exact(0, amount, dispensed):
                    dispensed = None
            if dispensed is not None:
                for denom, qty in dispensed.items():
                    self.note_inventory[denom] -= qty
                print(f"[Dispenser] Dispensed bills: {dispensed}")
                return True
            print(f"[Dispenser] Fails to dispense \${amount} with remaining inventory.")
            return False

    # Bounded backtracking over at most (stock + 1) counts per denomination, highest note first.
    def _search_exact(self, idx: int, remaining: int, out: dict) -> bool:
        if remaining == 0:
            return True
        if idx == len(self.DENOMS):
            return False
        d = self.DENOMS[idx]
        for count in range(min(remaining // d, self.note_inventory.get(d, 0)), -1, -1):
            if count > 0:
                out[d] = count
            if self._search_exact(idx + 1, remaining - count * d, out):
                return True
            out.pop(d, None)
        return False

class Account:
    def __init__(self, account_number: str, pin: str, initial_balance: float):
        self.account_number = account_number
        self._pin = pin
        self._balance = initial_balance
        self._lock = threading.Lock()

    def verify_pin(self, entered_pin: str) -> bool:
        return self._pin == entered_pin

    def get_balance(self) -> float:
        with self._lock:
            return self._balance

    def debit(self, amount: float) -> bool:
        with self._lock:
            if self._balance >= amount:
                self._balance -= amount
                return True
            return False

    def credit(self, amount: float):
        with self._lock:
            self._balance += amount

class ATMMachine:
    def __init__(self):
        self.state = IdleState()
        self.active_account = None
        self.dispenser = CashDispenser()
        self.accounts = {}
        # Reentrant: a wrong PIN calls cancel() from inside enter_pin(), which re-acquires
        # this lock. Java's ReentrantLock behaves the same way.
        self._lock = threading.RLock()

    def register_account(self, acc: Account):
        self.accounts[acc.account_number] = acc

    def get_account(self, account_number: str) -> Account:
        return self.accounts.get(account_number)

    def insert_card(self, account_number: str):
        with self._lock:
            self.state.insert_card(self, account_number)

    def enter_pin(self, pin: str):
        with self._lock:
            self.state.enter_pin(self, pin)

    def withdraw(self, amount: int):
        with self._lock:
            self.state.withdraw(self, amount)

    def cancel(self):
        with self._lock:
            self.state.cancel(self)

    def dispense_cash(self, amount: int):
        if not self.active_account:
            return
        if self.active_account.debit(amount):
            if self.dispenser.dispense(amount):
                print(f"[ATM Success] Withdraw of \${amount} complete. Card returned.")
                self.state = IdleState()
                self.active_account = None
            else:
                print("[ATM Error] Cash dispenser error. Restoring balance.")
                self.active_account.credit(amount)
                self.state = PinVerifiedState()
        else:
            print("[ATM Error] Insufficient funds.")
            self.state = PinVerifiedState()

if __name__ == "__main__":
    print("=== RUNNING ATM PYTHON DRIVER ===")
    atm = ATMMachine()
    acc = Account("PY-ATM-456", "1111", 600.0)
    atm.register_account(acc)

    atm.insert_card("PY-ATM-456")
    atm.enter_pin("1111")
    atm.withdraw(220) # 2x100, 1x20
    print(f"Final Balance: \${acc.get_balance()}")

    # Greedy takes 2x100, 1x50, 1x20 and is left with 10, so the exact search finds 2x100 + 4x20.
    atm.insert_card("PY-ATM-456")
    atm.enter_pin("1111")
    atm.withdraw(280)
    print(f"After 280 Balance: \${acc.get_balance()}")
`;

export const content: ProblemContent = {
  slug: "13-atm-machine",
  quickCard: {
    kind: "lld",
    entities: [
      "ATMMachine",
      "ATMState",
      "CashDispenser",
      "CashDispenseChain",
      "NoteDispenser",
      "Account",
    ],
    patterns: [
      { pattern: "State", where: "Idle, CardInserted, PinVerified and Dispensing states reject out-of-order calls such as withdraw before PIN." },
      { pattern: "Chain of Responsibility", where: "`NoteDispenser` handlers for 100, 50 and 20 notes each take what fits and pass the remainder to the next handler." },
    ],
    keyIdea: "Debit first, then dispense. `Account.debit()` checks and subtracts in one lock, then `CashDispenser.dispense()` runs the chain from the highest note down, and a bounded search if greedy gets stuck. Stock drops only when a plan covers the amount, else the balance is credited back.",
    hazard: "Overselling a balance or the note stock under concurrent withdrawals, or charging for cash never given. `Account` and `CashDispenser` each hold their own `ReentrantLock`, and a failed dispense calls `credit()`.",
    extensions: [
      "Add a 500 note by inserting one more `NoteDispenser` into the chain, with no edits to the other handlers.",
      "Lock the card after three wrong PINs by counting attempts in `CardInsertedState`.",
      "Prefer the plan that uses the fewest notes by comparing candidates in `searchExact` instead of taking the first match.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why debit the account before dispensing cash and not after?",
        answer: "ATMMachine.dispenseCash calls Account.debit first, which checks and subtracts under the account lock. If the money were taken after the cash left, two terminals could both pass a balance check and both hand out notes. With debit first, the worst case is charging for cash that never came out, and the code repairs that with Account.credit when CashDispenser.dispense returns false. The cost is a short window where the balance is too low.",
        level: "senior",
      },
      {
        question: "Lock the card after three wrong PINs. Where does that go?",
        answer: "In CardInsertedState.enterPin today, one wrong PIN calls atm.cancel and the session ends, so there is no memory between sessions. I would add a failed attempt counter on Account, increment it on a wrong PIN, reset it on success, and refuse to leave Idle when it reaches three. The counter must live on Account, not in the state object, because IdleState creates a new CardInsertedState on every insert.",
        level: "senior",
      },
      {
        question: "Add a 500 dollar note. What changes?",
        answer: "In the CashDispenser constructor, add an inventory entry for 500, create one more NoteDispenser, and link it in front of the 100 handler with setNext. NoteDispenser itself takes the denomination as a constructor argument and needs no edit, and neither do the states or ATMMachine. The one hand edit is the chain wiring order, which must stay highest to lowest or the greedy pass will waste large notes on small steps.",
        level: "senior",
      },
      {
        question: "A request for 280 makes the greedy chain stall even though 2 hundreds and 4 twenties cover it. How does the code handle that?",
        answer: "NoteDispenser(100) takes 2, NoteDispenser(50) takes 1, NoteDispenser(20) takes 1, and the remaining 10 cannot be paid, so the chain returns false. CashDispenser.dispense then calls searchExact, a backtracking search over note counts from the highest note down, bounded by the stock of each denomination. It finds 2 hundreds and 4 twenties. It runs under the dispenser lock, so the cost is a small search only on the rare stuck case.",
        level: "staff",
      },
      {
        question: "How do you test the failure path where the debit succeeds but the dispense fails?",
        answer: "Build ATMMachine with a registered Account, insert card, enter PIN, then withdraw an amount the stock cannot form, such as 10. Assert getBalance is back to the starting value and that the state is PinVerifiedState again, so a second withdraw is accepted. The dispenser is constructed inside ATMMachine, so I would inject a CashDispenser to supply a stub that always fails. Then the test does not depend on the note counts or the search.",
        level: "senior",
      },
      {
        question: "What races remain between two terminals that withdraw from the same account at the same time?",
        answer: "Each terminal has its own ATMMachine and atmLock, so that lock gives no help across terminals. Account.debit holds the account lock for the check and subtraction, so the balance cannot go negative. But a debit and the later dispense are separate lock acquisitions, so a reader on another terminal may see the balance after the debit and before a credit repair. Also each machine has its own CashDispenser inventory, so stock is per machine.",
        level: "staff",
      },
      {
        question: "The ATM crashes after Account.debit and before the notes are out. What does the current design do and what would you add?",
        answer: "It loses the transaction. The credit repair only runs when dispense returns false in the same call, and nothing is persisted, so a crash leaves the customer debited with no record. I would write a pending withdrawal record before calling debit, mark it done after the dispenser confirms, and run a reconciliation on restart that credits any record left pending. That needs durable storage that this in-memory blueprint does not have.",
        level: "staff",
      },
      {
        question: "Why a State pattern with four state classes and not an enum and a switch in ATMMachine?",
        answer: "Each of IdleState, CardInsertedState, PinVerifiedState and DispensingState answers insertCard, enterPin, withdraw and cancel in its own way, so the rules for a state sit in one class and a bad call is rejected there. A switch would put all of those branches into ATMMachine and grow with every new step, such as a card locked state. The cost is many small classes, and a new state object is allocated on each transition.",
        level: "staff",
      },
    ],
  },
  title: "ATM Machine",
  order: 13,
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
              <li><strong>State-Driven Terminal Control</strong>: Support distinct step flows (Idle, CardInserted, PINVerified, Dispensing) using structured State Pattern classes.</li>
              <li><strong>Exact Cash Dispensation</strong>: Distribute banknotes with a high-to-low greedy Chain of Responsibility pass, backed by a bounded search for any exact combination when greedy gets stuck.</li>
              <li><strong>Atomic Account Debiting</strong>: Prevent partial payout errors by locking cash and debiting accounts atomically.</li>
              <li><strong>Fail-Safe Banknote Rollbacks</strong>: On failure to dispense requested note patterns, roll back balance subtractions instantly.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Physical Mechanical Hardware Control</strong>: Rollout ignores thermal slip printer APIs, magnetic strip reads and physical deposit vaults.</li>
              <li><strong>No Deposits or Balance Screens</strong>: The blueprint implements card, PIN and withdrawal flows only, and <code>Account.credit</code> is used just for refunds.</li>
              <li><strong>No Central Network Routing Broker</strong>: Assumes direct secure loop connections to bank accounts.</li>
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
          <p>The machine is the state context: it delegates every action to the current ATM state, debits accounts, and asks the dispenser for cash. The dispenser runs a chain of note handlers from the highest denomination down, falls back to an exact search when the chain stalls, and each account guards its own balance. The diagram shows the main fields and methods of the code blueprint.</p>
          <AsciiDiagram diagram={`
ATM Machine  ·  UML Class Diagram
====================================================================================================

                                                  ┌───────────────────────────────────┐
                                                  │            ATMMachine             │
                                                  ├───────────────────────────────────┤
                                                  │ - state: ATMState                 │
                                                  │ - activeAccount: Account          │
                                                  │ - dispenser: CashDispenser        │
                                                  │ - accounts: Map<String, Account>  │
                                                  │ - atmLock: ReentrantLock          │
                                                  ├───────────────────────────────────┤
                                                  │ + insertCard(accNo): void         │
                                                  │ + enterPin(pin): void             │
                                                  │ + withdraw(amount): void          │
                                                  │ + cancel(): void                  │
                                                  │ + dispenseCash(amount): void      │
                                                  └─────────────────┬─────────────────┘
                                                                    │
                   ┌────────────────────────────────────────────────┼───────────────────────────────────────────────┐
                   │                                                │                                               │
                   ▼                                                ▼                                               ▼
  ┌─────────────────────────────────┐          ┌─────────────────────────────────────────┐          ┌──────────────────────────────┐
  │           «interface»           │          │              CashDispenser              │          │           Account            │
  │            ATMState             │          ├─────────────────────────────────────────┤          ├──────────────────────────────┤
  ├─────────────────────────────────┤          │ - noteInventory: Map<Integer, Integer>  │          │ - accountNumber: String      │
  │ + insertCard(atm, accNo): void  │          │ - chain: CashDispenseChain              │          │ - pin: String                │
  │ + enterPin(atm, pin): void      │          │ - lock: ReentrantLock                   │          │ - balance: double            │
  │ + withdraw(atm, amt): void      │          ├─────────────────────────────────────────┤          │ - lock: ReentrantLock        │
  │ + cancel(atm): void             │          │ + dispense(amount): bool  «sync»        │          ├──────────────────────────────┤
  └───────────────△─────────────────┘          └─────────────────────────────────────────┘          │ + verifyPin(pin): bool       │
                  ┊                                                                                 │ + debit(amt): bool  «sync»   │
                  ┊                                                                                 │ + credit(amt): void  «sync»  │
                  ┊                                                                                 └──────────────────────────────┘
                  ┊
                  ┊
                  ┊  implements  (State pattern)
                  ┊
                  ┼───────────────────────┬────────────────────────┬───────────────────────┐
                  ┊                       ┊                        ┊                       ┊
             ┌────┴──────┐    ┌───────────┴───────┐    ┌───────────┴──────┐    ┌───────────┴─────┐
             │ IdleState │    │ CardInsertedState │    │ PinVerifiedState │    │ DispensingState │
             ├───────────┤    ├───────────────────┤    ├──────────────────┤    ├─────────────────┤
             └───────────┘    └───────────────────┘    └──────────────────┘    └─────────────────┘

  CashDispenser.chain points at the first NoteDispenser (the $100 handler).
                                                  ┌──────────────────────────────────┐
                                                  │           «interface»            │
                                                  │        CashDispenseChain         │
                                                  ├──────────────────────────────────┤
                                                  │ + setNext(c): void               │
                                                  │ + dispense(amt, out, inv): bool  │
                                                  └──────────────────────────────────┘
                                                                    △ implements  (Chain of Responsibility: $100 -> $50 -> $20)
                                                                    ┊
                                                                    ┊
                                                  ┌──────────────────────────────────┐
                                                  │          NoteDispenser           │
                                                  ├──────────────────────────────────┤
                                                  │ - denomination: int              │
                                                  │ - next: CashDispenseChain        │
                                                  ├──────────────────────────────────┤
                                                  │ + dispense(amt, out, inv): bool  │
                                                  └──────────────────────────────────┘

  AHA: ATMMachine delegates to the current ATMState (illegal steps are rejected).
  CashDispenser runs a chain of NoteDispensers high-to-low; each takes what fits and
  passes the remainder down. If the chain stalls, searchExact looks for any exact
  combination. Debit happens first; a dispense failure credits it back.

  Legend:   ◆── context / owns    ┄▶ uses    △── implements interface    → chain link
`} />
          <ul>
            <li><strong>State-guarded flow</strong>: <code>ATMState</code> forbids out-of-order actions, so a withdraw before a verified PIN is simply rejected by the current state object.</li>
            <li><strong>Chain of note handlers</strong>: each <code>NoteDispenser</code> handles one denomination and passes the remainder down the chain, which keeps denomination logic additive.</li>
            <li><strong>Atomic debit then dispense</strong>: the account debit and the dispense run under locks, and a dispense failure credits the balance straight back.</li>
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
            <li><strong>State Design Pattern</strong>:
              Encapsulating state rules protects internal logic from illegal API triggers by delegating state actions to concrete classes.
            </li>
            <li><strong>Chain of Responsibility Pattern</strong>:
              ATM banknote dispensing links one handler per denomination, from $100 down to $50 and then $20, and each handler recursively passes the remainder to the next to compute the note distribution.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>CashDispenser</code> manages physical money notes inventory. <code>Account</code> encapsulates user funds. <code>ATMMachine</code> handles overall user sessions.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Chain-of-Responsibility Cash Dispensing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Breaking an amount into notes, one denomination at a time</h3>
          <p>
            Dispensing cash is change-making over banknotes. Rather than a single method that branches on every denomination, each note value is its own small handler linked from highest to lowest. A handler takes as many of its own notes as the request and its stock allow, subtracts that value, and passes whatever is left to the next handler down the chain. The request succeeds only if the remainder reaches zero by the end of the chain.
          </p>
          <ol>
            <li>The hundred handler takes as many hundreds as fit, then hands the remainder to the fifty handler.</li>
            <li>Each handler repeats, capped by its own note stock, until the chain ends.</li>
            <li>If anything is still owed after the last handler, <code>searchExact</code> tries every count of each denomination within stock, highest first.</li>
            <li>If that search also finds nothing, the whole dispense fails cleanly.</li>
          </ol>
          <h3>Why a chain rather than one big function</h3>
          <p>
            Adding a new denomination, say a five hundred note, is just inserting one more handler at the right spot, with no edits to the others. This is the Chain of Responsibility pattern, and it keeps each denomination rule isolated and testable. Because the greedy high-to-low pass can get stuck with awkward stock, such as 280 against a handler that takes one fifty, the dispenser then runs a bounded backtracking search over note counts for any exact combination. It commits a plan only when the full amount is covered.
          </p>
          <h3>Two-phase safety: debit then dispense</h3>
          <p>
            The account is debited first, then the notes are dispensed. If the physical dispense cannot be satisfied from current stock, the debit is reversed immediately so the customer is never charged for cash they did not receive. The account balance and the note inventory each sit behind their own lock, so concurrent withdrawals cannot oversell either one.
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
          <h3>Withdrawal Verification Lifecycle</h3>
          <ol>
            <li>Client inserts card, transitioning context to <code>CARD_INSERTED</code>.</li>
            <li>User submits PIN, transitioning state to <code>PIN_VERIFIED</code> upon validation match.</li>
            <li>User invokes <code>withdraw(amount)</code>. A non-positive amount is rejected, otherwise the state moves to <code>DISPENSING</code>:
              <ol type="a">
                <li>The machine-level lock already serializes the session, then the account lock is taken for the debit.</li>
                <li>Verify balance: <code>balance &gt;= amount</code>.</li>
                <li>Deduct funds (debit phase 1). If the balance is too low, report insufficient funds and return to <code>PIN_VERIFIED</code>.</li>
                <li>Acquire exclusive CashDispenser inventory lock.</li>
                <li>Check note combinations using the Chain of Responsibility, then the exact search if greedy stalls. If both fail, credit the balance back immediately (debit rollback) and return to <code>PIN_VERIFIED</code>.</li>
                <li>If notes are dispensed successfully, eject card and reset back to <code>IDLE</code>.</li>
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
          <p>
            The critical concurrency risk is two threads touching the same account or the same note stock at once, for example two terminals withdrawing from one account or two withdrawals competing for the last notes:
          </p>
          <ul>
            <li><strong>Per-Account Lock</strong>: <code>debit</code>, <code>credit</code> and <code>getBalance</code> run under the account&rsquo;s own lock, so the balance check and subtraction are one atomic step.</li>
            <li><strong>Dispenser Lock</strong>: the chain plan, the exact search and the inventory update run under one dedicated lock, which prevents double allocation of notes.</li>
            <li><strong>Machine Lock</strong>: every ATM action takes <code>atmLock</code>, which is reentrant so a wrong PIN can call <code>cancel()</code> from inside <code>enterPin()</code>. Python uses an <code>RLock</code> for the same reason.</li>
            <li><strong>Known limitation</strong>: the debit and the dispense are separate lock acquisitions, so consistency relies on the compensating credit. The TypeScript blueprint has no locks because it runs on a single-threaded event loop.</li>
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
          <p>Practical reference designs showing ATM state control, chained note dispensing and transaction safety in Java, TypeScript and Python.</p>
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
          <p>The ATM combines a strict state machine with chained cash dispensing over guarded balances. Those building blocks recur across device and money-movement designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link> is the closest sibling: a state machine that also makes change from limited stock.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> applies the same atomic debit-and-credit discipline to balances.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> also needs consistent, lock-guarded updates to account balances.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> enforces the legal order of card, PIN, and withdraw actions.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> composes the per-denomination note handlers.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> keeps a retried withdrawal from debiting twice.</li>
          </ul>
        </div>
      ),
    },
  ],
};

