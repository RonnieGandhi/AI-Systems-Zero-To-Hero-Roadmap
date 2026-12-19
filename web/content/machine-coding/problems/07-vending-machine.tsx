import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Vending Machine";
export const summary = "Design a vending machine that accepts coins/notes, dispenses products, handles insufficient funds, gives change, and supports admin restocking.";
export const category = "Utility";
export const difficulty = 3;
export const keyFocus = "State Pattern (Idle/Dispense)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

enum Coin {
    NICKEL(0.05), DIME(0.10), QUARTER(0.25), DOLLAR(1.00);
    private final double value;
    Coin(double value) { this.value = value; }
    public double getValue() { return value; }
}

interface State {
    void insertCoin(Coin coin);
    void selectProduct(String productCode);
    void dispense();
    void cancel();
}

class Product {
    private final String code;
    private final double price;
    private int quantity;

    public Product(String code, double price, int quantity) {
        this.code = code;
        this.price = price;
        this.quantity = quantity;
    }
    public String getCode() { return code; }
    public double getPrice() { return price; }
    public synchronized int getQuantity() { return quantity; }
    public synchronized void decrement() { quantity--; }
    public synchronized void restock(int qty) { quantity += qty; }
}

class VendingMachine {
    private final Map<String, Product> inventory = new ConcurrentHashMap<>();
    private final Map<Coin, Integer> coinInventory = new ConcurrentHashMap<>();
    private final Map<Coin, Integer> insertedCoins = new EnumMap<>(Coin.class);
    private double currentBalance = 0.0;
    private State currentState;
    private String selectedProductCode;
    private final ReentrantLock lock = new ReentrantLock();

    private final State idleState;
    private final State hasMoneyState;
    private final State dispensingState;
    private final State outOfStockState;

    public VendingMachine() {
        idleState = new IdleState(this);
        hasMoneyState = new HasMoneyState(this);
        dispensingState = new DispensingState(this);
        outOfStockState = new OutOfStockState(this);
        currentState = idleState;

        // Populate initial change coins
        coinInventory.put(Coin.NICKEL, 20);
        coinInventory.put(Coin.DIME, 10);
        coinInventory.put(Coin.QUARTER, 10);
        coinInventory.put(Coin.DOLLAR, 5);
    }

    public void addProduct(Product p) { inventory.put(p.getCode(), p); }
    public Product getProduct(String code) { return inventory.get(code); }
    public Collection<Product> getAllProducts() { return inventory.values(); }
    
    public ReentrantLock getLock() { return lock; }
    public void setState(State state) { this.currentState = state; }
    public double getBalance() { return currentBalance; }
    public void addBalance(double amt) { currentBalance = Math.round((currentBalance + amt) * 100.0) / 100.0; }
    public void clearBalance() { currentBalance = 0.0; insertedCoins.clear(); }
    public int getCoinCount(Coin coin) { return coinInventory.getOrDefault(coin, 0); }

    // The coin joins the box at once so later change can use it, and is remembered for an exact refund.
    public void acceptCoin(Coin coin) {
        addBalance(coin.getValue());
        insertedCoins.merge(coin, 1, Integer::sum);
        coinInventory.merge(coin, 1, Integer::sum);
    }

    // Always possible: the inserted coins are still in the box because a failed returnChange deducts nothing.
    public void refundInserted() {
        for (Map.Entry<Coin, Integer> entry : insertedCoins.entrySet()) {
            coinInventory.merge(entry.getKey(), -entry.getValue(), Integer::sum);
            System.out.println("Refunded coin: " + entry.getKey() + " x" + entry.getValue());
        }
        insertedCoins.clear();
    }

    public State getIdleState() { return idleState; }
    public State getHasMoneyState() { return hasMoneyState; }
    public State getDispensingState() { return dispensingState; }
    public State getOutOfStockState() { return outOfStockState; }

    public void setSelectedProduct(String code) { this.selectedProductCode = code; }
    public String getSelectedProduct() { return selectedProductCode; }

    public void insertCoin(Coin coin) {
        lock.lock();
        try {
            currentState.insertCoin(coin);
        } finally {
            lock.unlock();
        }
    }

    public void selectProduct(String productCode) {
        lock.lock();
        try {
            currentState.selectProduct(productCode);
        } finally {
            lock.unlock();
        }
    }

    void dispenseInternal() {
        currentState.dispense();
    }

    public void dispense() {
        lock.lock();
        try {
            dispenseInternal();
        } finally {
            lock.unlock();
        }
    }

    public void cancel() {
        lock.lock();
        try {
            currentState.cancel();
        } finally {
            lock.unlock();
        }
    }

    public void addCoins(Coin coin, int count) {
        lock.lock();
        try {
            coinInventory.put(coin, coinInventory.getOrDefault(coin, 0) + count);
        } finally {
            lock.unlock();
        }
    }

    // Admin restock: also wakes the machine out of OutOfStockState
    public void restock(String code, int qty) {
        lock.lock();
        try {
            Product p = inventory.get(code);
            if (p == null) return;
            p.restock(qty);
            if (currentState == outOfStockState) currentState = idleState;
        } finally {
            lock.unlock();
        }
    }

    public boolean returnChange(double changeAmount) {
        double remaining = Math.round(changeAmount * 100.0) / 100.0;
        if (remaining == 0.0) return true;

        Map<Coin, Integer> dispensed = new HashMap<>();
        Coin[] denominations = {Coin.DOLLAR, Coin.QUARTER, Coin.DIME, Coin.NICKEL};

        for (Coin c : denominations) {
            int needed = (int) (remaining / c.getValue() + 1e-9); // epsilon: 0.7 / 0.1 is 6.999...
            if (needed > 0) {
                int available = coinInventory.getOrDefault(c, 0);
                int take = Math.min(needed, available);
                if (take > 0) {
                    dispensed.put(c, take);
                    remaining = Math.round((remaining - take * c.getValue()) * 100.0) / 100.0;
                }
            }
        }

        if (remaining > 0.0) {
            System.out.println("System Alert: Insufficient physical coins to return change!");
            return false;
        }

        // Deduct from inventory
        for (Map.Entry<Coin, Integer> entry : dispensed.entrySet()) {
            coinInventory.put(entry.getKey(), coinInventory.get(entry.getKey()) - entry.getValue());
            System.out.println("Returned change coin: " + entry.getKey() + " x" + entry.getValue());
        }
        return true;
    }
}

class IdleState implements State {
    private final VendingMachine machine;
    public IdleState(VendingMachine machine) { this.machine = machine; }

    public void insertCoin(Coin coin) {
        machine.acceptCoin(coin);
        System.out.println("Inserted coin " + coin + ". Balance: $" + machine.getBalance());
        machine.setState(machine.getHasMoneyState());
    }
    public void selectProduct(String code) { System.out.println("Insert coins first before choosing a product."); }
    public void dispense() { System.out.println("No coins loaded."); }
    public void cancel() { System.out.println("No transactional balance to cancel."); }
}

class HasMoneyState implements State {
    private final VendingMachine machine;
    public HasMoneyState(VendingMachine machine) { this.machine = machine; }

    public void insertCoin(Coin coin) {
        machine.acceptCoin(coin);
        System.out.println("Inserted another coin " + coin + ". Balance: $" + machine.getBalance());
    }
    public void selectProduct(String code) {
        Product p = machine.getProduct(code);
        if (p == null || p.getQuantity() <= 0) {
            System.out.println("Product " + code + " is out of stock.");
            return;
        }
        if (machine.getBalance() < p.getPrice()) {
            System.out.println("Insufficient funds! Needs $" + p.getPrice() + ", current: $" + machine.getBalance());
            return;
        }
        machine.setSelectedProduct(code);
        machine.setState(machine.getDispensingState());
        System.out.println("Product " + p.getCode() + " selected. Transitioning to dispensing.");
        machine.dispenseInternal(); // Auto-dispense upon valid selection
    }
    public void dispense() { System.out.println("Select a product to initiate dispense."); }
    public void cancel() {
        double change = machine.getBalance();
        System.out.println("Transaction cancelled. Returning change: $" + change);
        machine.refundInserted();
        machine.clearBalance();
        machine.setState(machine.getIdleState());
    }
}

class DispensingState implements State {
    private final VendingMachine machine;
    public DispensingState(VendingMachine machine) { this.machine = machine; }

    public void insertCoin(Coin coin) { System.out.println("Currently dispensing, please wait."); }
    public void selectProduct(String code) { System.out.println("Currently dispensing, please wait."); }
    public void dispense() {
        Product p = machine.getProduct(machine.getSelectedProduct());
        p.decrement();
        double change = Math.round((machine.getBalance() - p.getPrice()) * 100.0) / 100.0;
        System.out.println("Dispensing product " + p.getCode() + " ($" + p.getPrice() + ")");
        if (change > 0) {
            System.out.println("Change due: $" + change);
            boolean success = machine.returnChange(change);
            if (!success) {
                System.out.println("Refunding complete amount...");
                machine.refundInserted();
                p.restock(1); // rollback
            }
        }
        machine.clearBalance();
        machine.setSelectedProduct(null);

        // Check overall machine stock
        boolean allOut = true;
        for (Product prod : machine.getAllProducts()) {
            if (prod.getQuantity() > 0) {
                allOut = false;
                break;
            }
        }
        machine.setState(allOut ? machine.getOutOfStockState() : machine.getIdleState());
    }
    public void cancel() { System.out.println("Cannot cancel while dispensing is in progress."); }
}

class OutOfStockState implements State {
    private final VendingMachine machine;
    public OutOfStockState(VendingMachine machine) { this.machine = machine; }

    public void insertCoin(Coin coin) { System.out.println("Machine is completely Out of Stock."); }
    public void selectProduct(String code) { System.out.println("Machine is completely Out of Stock."); }
    public void dispense() { System.out.println("Nothing to dispense."); }
    public void cancel() { System.out.println("Nothing to cancel."); }
}

// ─── DRIVER CLASS ──────────────────────────────────────────────────────────
public class VendingMachineDriver {
    public static void main(String[] args) {
        System.out.println("=== VENDING MACHINE STATE PATTERN DRIVER ===");
        VendingMachine machine = new VendingMachine();

        machine.addProduct(new Product("Coke", 1.25, 2));
        machine.addProduct(new Product("Chips", 0.75, 1));

        // Scenario 1: Standard Purchase Chips
        System.out.println("\\n--- Scenario 1: Buying Chips ($0.75) ---");
        machine.insertCoin(Coin.QUARTER);
        machine.insertCoin(Coin.DOLLAR); // balance = 1.25
        machine.selectProduct("Chips");
        // Both inserted coins joined the box, and the 0.50 change used two quarters from it.
        System.out.println("Box after sale: QUARTER=" + machine.getCoinCount(Coin.QUARTER) + " DOLLAR=" + machine.getCoinCount(Coin.DOLLAR));

        // Scenario 2: Insufficient funds & Cancel refund
        System.out.println("\\n--- Scenario 2: Buying Coke ($1.25) with Insufficient Funds, then Cancel ---");
        machine.insertCoin(Coin.QUARTER);
        machine.insertCoin(Coin.DIME); // balance = 0.35
        machine.selectProduct("Coke"); // should reject
        machine.cancel(); // should return $0.35

        // Scenario 3: Successful Purchase Coke & out of stock transition
        System.out.println("\\n--- Scenario 3: Successful Coke Purchase & Restock Flow ---");
        machine.insertCoin(Coin.DOLLAR);
        machine.insertCoin(Coin.QUARTER); // balance = 1.25
        machine.selectProduct("Coke");

        System.out.println("\\n--- Restocking admin simulation ---");
        Product coke = machine.getProduct("Coke");
        System.out.println("Coke qty: " + coke.getQuantity());
        machine.restock("Coke", 5);
        System.out.println("Coke qty after restock: " + coke.getQuantity());
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum Coin {
  NICKEL = 0.05,
  DIME = 0.10,
  QUARTER = 0.25,
  DOLLAR = 1.00
}

export interface State {
  insertCoin(coin: Coin): void;
  selectProduct(productCode: string): void;
  dispense(): void;
  cancel(): void;
}

export class Product {
  constructor(
    public readonly code: string,
    public readonly price: number,
    public quantity: number
  ) {}

  public decrement(): void { this.quantity--; }
  public restock(qty: number): void { this.quantity += qty; }
}

export class VendingMachine {
  private inventory: Map<string, Product> = new Map();
  private coinInventory: Map<Coin, number> = new Map();
  private insertedCoins: Map<Coin, number> = new Map();
  public balance = 0.0;
  public selectedProductCode: string | null = null;

  public idleState: State;
  public hasMoneyState: State;
  public dispensingState: State;
  public outOfStockState: State;
  public currentState: State;

  constructor() {
    this.idleState = new IdleState(this);
    this.hasMoneyState = new HasMoneyState(this);
    this.dispensingState = new DispensingState(this);
    this.outOfStockState = new OutOfStockState(this);
    this.currentState = this.idleState;

    this.coinInventory.set(Coin.NICKEL, 20);
    this.coinInventory.set(Coin.DIME, 10);
    this.coinInventory.set(Coin.QUARTER, 10);
    this.coinInventory.set(Coin.DOLLAR, 5);
  }

  public addProduct(p: Product): void { this.inventory.set(p.code, p); }
  public getProduct(code: string): Product | undefined { return this.inventory.get(code); }
  public getAllProducts(): Product[] { return Array.from(this.inventory.values()); }

  public setState(state: State): void { this.currentState = state; }
  
  public addBalance(amt: number): void {
    this.balance = Math.round((this.balance + amt) * 100) / 100;
  }
  public clearBalance(): void { this.balance = 0.0; this.insertedCoins.clear(); }
  public getCoinCount(coin: Coin): number { return this.coinInventory.get(coin) || 0; }

  // The coin joins the box at once so later change can use it, and is remembered for an exact refund.
  public acceptCoin(coin: Coin): void {
    this.addBalance(coin);
    this.insertedCoins.set(coin, (this.insertedCoins.get(coin) || 0) + 1);
    this.coinInventory.set(coin, (this.coinInventory.get(coin) || 0) + 1);
  }

  // Always possible: the inserted coins are still in the box because a failed returnChange deducts nothing.
  public refundInserted(): void {
    this.insertedCoins.forEach((count, coin) => {
      this.coinInventory.set(coin, (this.coinInventory.get(coin) || 0) - count);
      console.log("Refunded coin: " + coin + " x" + count);
    });
    this.insertedCoins.clear();
  }

  public insertCoin(coin: Coin): void { this.currentState.insertCoin(coin); }
  public selectProduct(productCode: string): void { this.currentState.selectProduct(productCode); }
  public dispenseInternal(): void { this.currentState.dispense(); }
  public dispense(): void { this.dispenseInternal(); }
  public cancel(): void { this.currentState.cancel(); }

  // Admin restock: also wakes the machine out of OutOfStockState
  public restock(code: string, qty: number): void {
    const p = this.inventory.get(code);
    if (!p) return;
    p.restock(qty);
    if (this.currentState === this.outOfStockState) this.currentState = this.idleState;
  }

  public returnChange(changeAmount: number): boolean {
    let remaining = Math.round(changeAmount * 100) / 100;
    if (remaining === 0) return true;

    const dispensed: Map<Coin, number> = new Map();
    const denominations = [Coin.DOLLAR, Coin.QUARTER, Coin.DIME, Coin.NICKEL];

    for (const c of denominations) {
      const needed = Math.floor(remaining / c + 1e-9); // epsilon: 0.7 / 0.1 is 6.999...
      if (needed > 0) {
        const available = this.coinInventory.get(c) || 0;
        const take = Math.min(needed, available);
        if (take > 0) {
          dispensed.set(c, take);
          remaining = Math.round((remaining - take * c) * 100) / 100;
        }
      }
    }

    if (remaining > 0) {
      console.log("Alert: Insufficient physical coins in coin inventory!");
      return false;
    }

    dispensed.forEach((count, coin) => {
      this.coinInventory.set(coin, (this.coinInventory.get(coin) || 0) - count);
      console.log("Returned change coin: " + coin + " x" + count);
    });
    return true;
  }
}

class IdleState implements State {
  constructor(private machine: VendingMachine) {}

  insertCoin(coin: Coin): void {
    this.machine.acceptCoin(coin);
    console.log("Inserted coin: " + coin + ". Balance: $" + this.machine.balance);
    this.machine.setState(this.machine.hasMoneyState);
  }
  selectProduct(): void { console.log("Insert coins first before choosing a product."); }
  dispense(): void { console.log("No coins loaded."); }
  cancel(): void { console.log("No transactional balance to cancel."); }
}

class HasMoneyState implements State {
  constructor(private machine: VendingMachine) {}

  insertCoin(coin: Coin): void {
    this.machine.acceptCoin(coin);
    console.log("Inserted coin: " + coin + ". Balance: $" + this.machine.balance);
  }
  selectProduct(code: string): void {
    const p = this.machine.getProduct(code);
    if (!p || p.quantity <= 0) {
      console.log("Product " + code + " is out of stock.");
      return;
    }
    if (this.machine.balance < p.price) {
      console.log("Insufficient funds! Price: $" + p.price + ", Current: $" + this.machine.balance);
      return;
    }
    this.machine.selectedProductCode = code;
    this.machine.setState(this.machine.dispensingState);
    console.log("Product selected: " + p.code + ". Dispensing...");
    this.machine.dispenseInternal();
  }
  dispense(): void { console.log("Choose a product first."); }
  cancel(): void {
    const change = this.machine.balance;
    console.log("Transaction cancelled. Refunding balance: $" + change);
    this.machine.refundInserted();
    this.machine.clearBalance();
    this.machine.setState(this.machine.idleState);
  }
}

class DispensingState implements State {
  constructor(private machine: VendingMachine) {}

  insertCoin(): void { console.log("Currently dispensing, please wait."); }
  selectProduct(): void { console.log("Currently dispensing, please wait."); }
  dispense(): void {
    const p = this.machine.getProduct(this.machine.selectedProductCode!)!;
    p.decrement();
    const change = Math.round((this.machine.balance - p.price) * 100) / 100;
    console.log("Dispensed product: " + p.code + " ($" + p.price + ")");
    if (change > 0) {
      console.log("Change due: $" + change);
      if (!this.machine.returnChange(change)) {
        console.log("Refunding complete amount...");
        this.machine.refundInserted();
        p.restock(1); // rollback
      }
    }
    this.machine.clearBalance();
    this.machine.selectedProductCode = null;

    const allOut = this.machine.getAllProducts().every((prod) => prod.quantity <= 0);
    this.machine.setState(allOut ? this.machine.outOfStockState : this.machine.idleState);
  }
  cancel(): void { console.log("Cannot cancel while dispensing is in progress."); }
}

class OutOfStockState implements State {
  constructor(private machine: VendingMachine) {}

  insertCoin(): void { console.log("Machine is Out of Stock."); }
  selectProduct(): void { console.log("Machine is Out of Stock."); }
  dispense(): void { console.log("Nothing to dispense."); }
  cancel(): void { console.log("Nothing to cancel."); }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== VENDING MACHINE DRIVER ===");
  const machine = new VendingMachine();
  machine.addProduct(new Product("Coke", 1.25, 2));
  machine.addProduct(new Product("Chips", 0.75, 1));

  console.log("Scenario 1: Buying Chips ($0.75)");
  machine.insertCoin(Coin.QUARTER);
  machine.insertCoin(Coin.DOLLAR);
  machine.selectProduct("Chips");
  // Both inserted coins joined the box, and the 0.50 change used two quarters from it.
  console.log("Box after sale: QUARTER=" + machine.getCoinCount(Coin.QUARTER) + " DOLLAR=" + machine.getCoinCount(Coin.DOLLAR));

  console.log("Scenario 2: Insufficient funds coke check");
  machine.insertCoin(Coin.QUARTER);
  machine.selectProduct("Coke");
  machine.cancel();

  console.log("Scenario 3: Restock");
  machine.restock("Coke", 5);
  console.log("Coke qty after restock: " + machine.getProduct("Coke")!.quantity);
}




// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from abc import ABC, abstractmethod
from enum import Enum

class Coin(Enum):
    NICKEL = 0.05
    DIME = 0.10
    QUARTER = 0.25
    DOLLAR = 1.00

class State(ABC):
    @abstractmethod
    def insert_coin(self, coin: Coin):
        pass

    @abstractmethod
    def select_product(self, product_code: str):
        pass

    @abstractmethod
    def dispense(self):
        pass

    @abstractmethod
    def cancel(self):
        pass

class Product:
    def __init__(self, code: str, price: float, quantity: int):
        self.code = code
        self.price = price
        self.quantity = quantity
        self.lock = threading.Lock()

    def decrement(self):
        with self.lock:
            self.quantity -= 1

    def restock(self, qty: int):
        with self.lock:
            self.quantity += qty

class VendingMachine:
    def __init__(self):
        self.inventory = {}
        self.coin_inventory = {
            Coin.NICKEL: 20,
            Coin.DIME: 10,
            Coin.QUARTER: 10,
            Coin.DOLLAR: 5
        }
        self.inserted_coins = {}
        self.balance = 0.0
        self.selected_product_code = None
        self.lock = threading.Lock()

        self.idle_state = IdleState(self)
        self.has_money_state = HasMoneyState(self)
        self.dispensing_state = DispensingState(self)
        self.out_of_stock_state = OutOfStockState(self)
        self.current_state = self.idle_state

    def add_product(self, p: Product):
        self.inventory[p.code] = p

    def get_product(self, code: str) -> Product:
        return self.inventory.get(code)

    def get_all_products(self) -> list[Product]:
        return list(self.inventory.values())

    def set_state(self, state: State):
        self.current_state = state

    def add_balance(self, amt: float):
        self.balance = round(self.balance + amt, 2)

    def clear_balance(self):
        self.balance = 0.0
        self.inserted_coins.clear()

    def get_coin_count(self, coin: Coin) -> int:
        return self.coin_inventory.get(coin, 0)

    def accept_coin(self, coin: Coin):
        # The coin joins the box at once so later change can use it, and is remembered for an exact refund.
        self.add_balance(coin.value)
        self.inserted_coins[coin] = self.inserted_coins.get(coin, 0) + 1
        self.coin_inventory[coin] = self.coin_inventory.get(coin, 0) + 1

    def refund_inserted(self):
        # Always possible: the inserted coins are still in the box because a failed return_change deducts nothing.
        for coin, count in self.inserted_coins.items():
            self.coin_inventory[coin] -= count
            print(f"Refunded coin: {coin.name} x{count}")
        self.inserted_coins.clear()

    def insert_coin(self, coin: Coin):
        with self.lock:
            self.current_state.insert_coin(coin)

    def select_product(self, product_code: str):
        with self.lock:
            self.current_state.select_product(product_code)

    def _dispense_internal(self):
        self.current_state.dispense()

    def dispense(self):
        with self.lock:
            self._dispense_internal()

    def cancel(self):
        with self.lock:
            self.current_state.cancel()

    def restock(self, code: str, qty: int):
        # Admin restock: also wakes the machine out of OutOfStockState
        with self.lock:
            p = self.inventory.get(code)
            if p is None:
                return
            p.restock(qty)
            if self.current_state is self.out_of_stock_state:
                self.current_state = self.idle_state

    def return_change(self, change_amount: float) -> bool:
        remaining = round(change_amount, 2)
        if remaining == 0.0:
            return True

        dispensed = {}
        denominations = [Coin.DOLLAR, Coin.QUARTER, Coin.DIME, Coin.NICKEL]

        for c in denominations:
            needed = int(remaining / c.value + 1e-9)  # epsilon: 0.7 / 0.1 is 6.999...
            if needed > 0:
                available = self.coin_inventory.get(c, 0)
                take = min(needed, available)
                if take > 0:
                    dispensed[c] = take
                    remaining = round(remaining - take * c.value, 2)

        if remaining > 0.0:
            print("System Alert: Insufficient physical coins to return change!")
            return False

        for coin, count in dispensed.items():
            self.coin_inventory[coin] -= count
            print(f"Returned change coin: {coin.name} x{count}")
        return True

class IdleState(State):
    def __init__(self, machine: VendingMachine):
        self.machine = machine

    def insert_coin(self, coin: Coin):
        self.machine.accept_coin(coin)
        print(f"Inserted coin {coin.name}. Balance: \${self.machine.balance}")
        self.machine.set_state(self.machine.has_money_state)

    def select_product(self, product_code: str):
        print("Insert coins first before choosing a product.")

    def dispense(self):
        print("No coins loaded.")

    def cancel(self):
        print("No transactional balance to cancel.")

class HasMoneyState(State):
    def __init__(self, machine: VendingMachine):
        self.machine = machine

    def insert_coin(self, coin: Coin):
        self.machine.accept_coin(coin)
        print(f"Inserted coin {coin.name}. Balance: \${self.machine.balance}")

    def select_product(self, product_code: str):
        p = self.machine.get_product(product_code)
        if not p or p.quantity <= 0:
            print(f"Product {product_code} is out of stock.")
            return
        if self.machine.balance < p.price:
            print(f"Insufficient funds! Needs \${p.price}, current: \${self.machine.balance}")
            return
        self.machine.selected_product_code = product_code
        self.machine.set_state(self.machine.dispensing_state)
        print(f"Selected product {p.code}. Dispensing...")
        self.machine._dispense_internal()

    def dispense(self):
        print("Select a product to initiate dispense.")

    def cancel(self):
        change = self.machine.balance
        print(f"Transaction cancelled. Refunding balance: \${change}")
        self.machine.refund_inserted()
        self.machine.clear_balance()
        self.machine.set_state(self.machine.idle_state)

class DispensingState(State):
    def __init__(self, machine: VendingMachine):
        self.machine = machine

    def insert_coin(self, coin: Coin):
        print("Currently dispensing, please wait.")

    def select_product(self, product_code: str):
        print("Currently dispensing, please wait.")

    def dispense(self):
        p = self.machine.get_product(self.machine.selected_product_code)
        p.decrement()
        change = round(self.machine.balance - p.price, 2)
        print(f"Dispensed product {p.code} (\${p.price})")
        if change > 0:
            print(f"Change due: \${change}")
            if not self.machine.return_change(change):
                print("Refunding complete amount...")
                self.machine.refund_inserted()
                p.restock(1)  # rollback
        self.machine.clear_balance()
        self.machine.selected_product_code = None

        all_out = all(prod.quantity <= 0 for prod in self.machine.get_all_products())
        self.machine.set_state(self.machine.out_of_stock_state if all_out else self.machine.idle_state)

    def cancel(self):
        print("Cannot cancel while dispensing is in progress.")

class OutOfStockState(State):
    def __init__(self, machine: VendingMachine):
        self.machine = machine

    def insert_coin(self, coin: Coin):
        print("Machine is Out of Stock.")

    def select_product(self, product_code: str):
        print("Machine is Out of Stock.")

    def dispense(self):
        print("Nothing to dispense.")

    def cancel(self):
        print("Nothing to cancel.")

if __name__ == "__main__":
    print("=== RUNNING VENDING MACHINE PYTHON DRIVER ===")
    vm = VendingMachine()
    vm.add_product(Product("Coke", 1.25, 2))
    vm.add_product(Product("Chips", 0.75, 1))

    print("\\n--- Buying Chips ---")
    vm.insert_coin(Coin.QUARTER)
    vm.insert_coin(Coin.DOLLAR)
    vm.select_product("Chips")
    # Both inserted coins joined the box, and the 0.50 change used two quarters from it.
    print(f"Box after sale: QUARTER={vm.get_coin_count(Coin.QUARTER)} DOLLAR={vm.get_coin_count(Coin.DOLLAR)}")

    print("\\n--- Refunding check ---")
    vm.insert_coin(Coin.QUARTER)
    vm.cancel()

    print("\\n--- Restock ---")
    vm.restock("Coke", 5)
    print(f"Coke qty after restock: {vm.get_product('Coke').quantity}")
`;

export const content: ProblemContent = {
  slug: "07-vending-machine",
  quickCard: {
    kind: "lld",
    entities: [
      "VendingMachine",
      "State",
      "IdleState",
      "HasMoneyState",
      "DispensingState",
      "OutOfStockState",
      "Product",
      "Coin",
    ],
    patterns: [
      { pattern: "State", where: "`VendingMachine` forwards insert, select, dispense and cancel to `currentState`, and each state picks the next one, so no nested if-else." },
      { pattern: "Monitor Object", where: "`VendingMachine` takes one `ReentrantLock` in every public operation, and `Product` uses `synchronized` methods, so callers are serialized." },
    ],
    keyIdea: "The machine is the state context. Inserted coins join `coinInventory` so later change can use them. Change is committed only if the remainder reaches zero, else the exact inserted coins are refunded and `DispensingState` rolls the product back.",
    hazard: "Parallel coin inserts and selections corrupt state. Every public entry point takes the machine lock, and locked methods call internal helpers such as `_dispense_internal()` so a non-reentrant lock never deadlocks on itself.",
    extensions: [
      "A maintenance state is one new `State` class and needs no edits to the existing four.",
      "Odd coin sets like 1, 3 and 4 break the greedy walk in `returnChange()`, so exact change needs a dynamic programming pass over the amount.",
      "An exact-change-only mode when `coinInventory` runs low, refusing purchases that need change.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add a maintenance mode that blocks purchases. Which classes change?",
        answer: "I add MaintenanceState implementing State, where insertCoin(), selectProduct() and dispense() print a refusal, plus a getMaintenanceState() accessor and an admin method on VendingMachine that takes the lock and calls setState(). IdleState, HasMoneyState and DispensingState are untouched. The risk is entering maintenance while a balance is held. The admin method must first refund through refundInserted() and clearBalance(), or the customer's money is stranded.",
        level: "senior",
      },
      {
        question: "Why does HasMoneyState.selectProduct() call dispenseInternal() and not dispense()?",
        answer: "selectProduct() runs while VendingMachine.selectProduct() already holds the ReentrantLock. Java's lock is reentrant, so calling dispense() would work here, but the Python blueprint uses a plain Lock, which would deadlock on itself. dispenseInternal() skips the lock, so the same state code is safe in every language. The rule is that public methods lock and states only call internal helpers, never the public entry points.",
        level: "senior",
      },
      {
        question: "The machine cannot make change. Walk through exactly what DispensingState.dispense() does.",
        answer: "It decrements the product, computes change, and calls returnChange(change). That method plans coins greedily against coinInventory and deducts nothing unless the remainder reaches zero, so a failure leaves the coins untouched. Then dispense() calls refundInserted(), which hands back the exact coins recorded in insertedCoins, and p.restock(1) puts the item back. The refund cannot fail because those coins are still in the box. The remaining gap is that it returns the same coins, not a minimal set.",
        level: "senior",
      },
      {
        question: "How would you test the out of stock transition deterministically?",
        answer: "The machine has no clock or threads in the path, so a plain test works. Add one Product with quantity 1, insert coins with insertCoin(), call selectProduct(), then assert the current state is the OutOfStockState and that insertCoin() is refused. Then call restock(code, 5) and assert the state is IdleState again. For change failures use a fresh machine with coinInventory emptied through the constructor or a test hook, and check the refund path.",
        level: "senior",
      },
      {
        question: "The change planner is greedy. When does returnChange() give a wrong answer?",
        answer: "With dollar, quarter, dime and nickel the greedy walk is exact when stock is unlimited, but with limited stock it can fail even when a valid combination exists. Needing 0.30 with no quarters is fine, but 0.30 with one quarter and no nickels leaves 0.05 stuck, while 3 dimes would work if present. Greedy takes the quarter first and fails. A bounded dynamic programming pass over coinInventory would find it, at the cost of more code.",
        level: "staff",
      },
      {
        question: "Do coins that customers insert become available for later change, and what edge remains?",
        answer: "Yes. IdleState and HasMoneyState call acceptCoin(), which adds to the balance, records the coin in insertedCoins and increments coinInventory at once. Later change in returnChange() can therefore use it. One edge remains. A coin inserted in the current transaction can be handed back as change in that same sale, which real machines usually avoid by holding inserted coins in a separate escrow until the sale commits.",
        level: "staff",
      },
      {
        question: "Why money as double with Math.round, and what would you change?",
        answer: "addBalance() and returnChange() round to cents after every operation and use a 1e-9 epsilon to survive 0.7 divided by 0.1 giving 6.999. It works but is fragile. I would give Coin an int cents value and keep currentBalance, Product price and change as int cents. Then the epsilon and the Math.round calls disappear and the needed count is plain integer division. The cost is changing Product, Coin and every printed amount.",
        level: "staff",
      },
      {
        question: "Why the State Pattern here instead of a switch on an enum in VendingMachine?",
        answer: "With four states and four operations a switch would hold sixteen cases inside VendingMachine, mixed with locking and coin logic. State classes let each class answer only what is valid for it, so IdleState.selectProduct() just prints a hint. New behavior such as maintenance is one class. The cost is that transitions are spread across classes and a wrong setState() call is hard to see, so I would test each transition.",
        level: "staff",
      },
    ],
  },
  title: "Vending Machine",
  order: 7,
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
              <li><strong>Denomination Ingestion</strong>: Accept dynamic values (Nickel, Dime, Quarter, Dollar) and accumulate balance safely.</li>
              <li><strong>Dynamic Product Dispense</strong>: Manage stocks, dispense items, and update physical amounts on successful purchases.</li>
              <li><strong>Greedy Change Dispensation</strong>: Provide change return capabilities checking physical cash enums availability.</li>
              <li><strong>Restocking Administration</strong>: Support administrative reloading routines that allow thread-safe item restocks.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Hardware / Physical Sensor Interfacing</strong>: Modeled purely using robust software classes.</li>
              <li><strong>No Long-term Credit Ledger</strong>: Session based transactions only, clearing balance once items are released.</li>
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
          <p>The machine is the state context: it holds references to all four state objects and forwards every user action to the current one. Each concrete state implements the same interface and decides which transition to take, while product and coin data stay in their own small classes. The diagram lists the main fields and operations rather than every getter.</p>
          <AsciiDiagram diagram={`
Vending Machine  ·  UML Class Diagram
================================================================================================

                                        ┌──────────────────────────────────────┐
                                        │            VendingMachine            │
                                        ├──────────────────────────────────────┤
                                        │ - inventory: Map<String, Product>    │
                                        │ - coinInventory: Map<Coin, Integer>  │
                                        │ - currentBalance: double             │
                                        │ - currentState: State                │
                                        │ - selectedProductCode: String        │
                                        │ - lock: ReentrantLock                │
                                        ├──────────────────────────────────────┤
                                        │ + insertCoin(coin): void  «sync»     │
                                        │ + selectProduct(code): void  «sync»  │
                                        │ + dispense(): void  «sync»           │
                                        │ + cancel(): void  «sync»             │
                                        │ + restock(code, qty): void  «sync»   │
                                        │ + returnChange(amt): bool            │
                                        │ + setState(s): void                  │
                                        └───────────────────┬──────────────────┘
                                                            │
                  ┌─────────────────────────────────────────┼───────────────────────────────────┐
                  │                                         │                                   │
                  ▼                                         ▼                                   ▼
  ┌──────────────────────────────┐          ┌───────────────────────────────┐          ┌─────────────────┐
  │         «interface»          │          │            Product            │          │     «enum»      │
  │            State             │          ├───────────────────────────────┤          │      Coin       │
  ├──────────────────────────────┤          │ - code: String                │          ├─────────────────┤
  │ + insertCoin(coin): void     │          │ - price: double               │          │ NICKEL (0.05)   │
  │ + selectProduct(code): void  │          │ - quantity: int               │          │ DIME (0.10)     │
  │ + dispense(): void           │          ├───────────────────────────────┤          │ QUARTER (0.25)  │
  │ + cancel(): void             │          │ + decrement(): void  «sync»   │          │ DOLLAR (1.00)   │
  └───────────────△──────────────┘          │ + restock(qty): void  «sync»  │          └─────────────────┘
                  ┊                         └───────────────────────────────┘
                  ┊  implements (State pattern)
                  ┊
                  ┊
                  ┊
                  ┼──────────────────────────────────┬──────────────────────────────────┬──────────────────────────────────┐
                  ┊                                  ┊                                  ┊                                  ┊
   ┌──────────────┴─────────────┐     ┌──────────────┴─────────────┐     ┌──────────────┴─────────────┐     ┌──────────────┴─────────────┐
   │         IdleState          │     │       HasMoneyState        │     │      DispensingState       │     │      OutOfStockState       │
   ├────────────────────────────┤     ├────────────────────────────┤     ├────────────────────────────┤     ├────────────────────────────┤
   │ - machine: VendingMachine  │     │ - machine: VendingMachine  │     │ - machine: VendingMachine  │     │ - machine: VendingMachine  │
   └────────────────────────────┘     └────────────────────────────┘     └────────────────────────────┘     └────────────────────────────┘

  AHA: VendingMachine is the context and forwards every action to currentState,
  which decides the next state. returnChange() is greedy high-to-low over real coin
  stock that already includes inserted coins, and the dispense is refunded with the exact
  inserted coins and rolled back if exact change is impossible.

  Legend:   ◆── context holds states    ┄▶ uses    △── implements    ·· depends on enum

  VendingMachine tracks Product (inventory) and Coin (coinInventory + change).
`} />
          <ul>
            <li><strong>State context</strong>: <code>VendingMachine</code> keeps one active <code>State</code> and delegates insert, select, dispense, and cancel to it, so the sprawling if-else logic vanishes into focused classes.</li>
            <li><strong>Polymorphic transitions</strong>: each of the four states handles the same four actions and knows only its own valid next step, which makes adding a maintenance state a localized change.</li>
            <li><strong>Self-contained inventory</strong>: <code>Product</code> guards its own quantity, so restocking and dispensing never corrupt the count.</li>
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
            <li><strong>State Pattern (Vending Cycle)</strong>:
              Polymorphic states represent different machine lifecycles, separating code blocks and eliminating nested conditional checks.
            </li>
            <li><strong>Greedy Algorithm (Change Return)</strong>:
              <code>returnChange()</code> is a plain greedy method, not a Strategy pattern, because there is no swappable interface. It walks the denominations high to low against the real coin counts.
            </li>
            <li><strong>Monitor Object (Thread Safety)</strong>:
              <code>VendingMachine</code> serializes every public operation behind one lock, and <code>Product</code> guards its own quantity with synchronized methods.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              Each state class handles only its own phase of the lifecycle, so adding a state such as maintenance is a localized change.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Greedy Change Making",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Returning change with the fewest coins</h3>
          <p>
            After a purchase the machine owes the difference between money inserted and the price. It walks the denominations from largest to smallest, takes as many of each as both the remaining change and the physical coin stock allow, and subtracts what it dispenses. Working high to low hands back the fewest coins for the standard currency set, which is why real machines are stocked with canonical denominations.
          </p>
          <ol>
            <li>Round the change to whole cents to kill floating point drift.</li>
            <li>For each denomination from dollar down to nickel, take <code>min(needed, inStock)</code> coins and reduce the remainder.</li>
            <li>If anything is still owed after the smallest coin, the machine cannot make exact change.</li>
          </ol>
          <h3>Why greedy is not always right, and why it works here</h3>
          <p>
            Greedy change making is only optimal for canonical coin systems like the US set. With an odd system, say coins of one, three, and four, greedy can miss the best answer, and exact change then needs a dynamic programming pass over the amount. For the standard denominations in this machine, greedy is both optimal and far cheaper, so it is the right call.
          </p>
          <h3>Failing safely when coins run out</h3>
          <p>
            A machine can owe change it physically cannot give. The routine first computes the full plan against real coin counts and only commits the deduction when the remainder reaches zero. If it cannot, it refuses the dispense and refunds the exact coins the customer inserted, which are always still in the box, and the dispensing state rolls the product count back so stock and cash stay consistent.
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
          <h3>Vending State Traversal</h3>
          <ol>
            <li>Machine initializes in <code>IdleState</code>.</li>
            <li>User inserts coins:
              <ol type="a">
                <li><code>IdleState</code> adds coin amounts, transitioning to <code>HasMoneyState</code>.</li>
              </ol>
            </li>
            <li>User selects item:
              <ol type="a">
                <li>If stock is valid and balance is sufficient, transition to <code>DispensingState</code>.</li>
              </ol>
            </li>
            <li>Item Dispense Tick:
              <ol type="a">
                <li>Decrement product inventory.</li>
                <li>Plan change greedily against the coin box. If exact change is impossible, refund the exact inserted coins and restock the product. Inserted coins join the coin box on arrival.</li>
                <li>Clear active session balances, resetting back to <code>IdleState</code> (or <code>OutOfStockState</code> if completely out).</li>
              </ol>
            </li>
            <li>Admin restock: <code>restock(code, qty)</code> adds stock and moves the machine from <code>OutOfStockState</code> back to <code>IdleState</code>.</li>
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
            Vending machines must act as single-user entry terminals. Concurrent coin insertion and product selection from parallel threads can corrupt state, so the blueprints guard it as follows.
          </p>
          <ul>
            <li><strong>Exclusive Lock Synchronization</strong>: Wrap all outer entry methods (insert coin, select product, dispense, cancel, restock) inside exclusive lock blocks, guaranteeing consistent transactions.</li>
            <li><strong>Internal Helper Decoupling (Deadlock Prevention)</strong>: Avoid calling public lock-protected API methods (like <code>dispense()</code>) from within other locked methods (like <code>selectProduct()</code>). Use internal, non-locking helper functions (e.g., <code>_dispense_internal()</code>) to eliminate potential deadlock conditions on non-reentrant locks (such as Python's standard <code>Lock</code>).</li>
            <li><strong>Atomic Stock Modification</strong>: Selection and dispensing both run under the machine lock, so two threads cannot buy the last item. <code>Product</code> also guards its own count with <code>synchronized</code> in Java and a per-product lock in Python.</li>
            <li><strong>Documented Limitations</strong>: The TypeScript blueprint has no lock because JavaScript runs one thread. Read-only getters such as <code>getBalance()</code> are not locked, so callers should treat them as snapshots.</li>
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
          <p>Clean reference designs showing state transitions, greedy change making, and inventory updates in Java, TypeScript, and Python.</p>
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
          <p>The vending machine is the textbook State pattern problem, paired with a greedy change-making algorithm. Both ideas carry directly into other device and workflow designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link> is the close cousin: a cash-dispensing state machine with the same change-making concern.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link> models another physical device as a state machine with direction transitions.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic-Tac-Toe</Link> drives gameplay through explicit turn and win states.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> replaces nested conditionals with one class per machine phase.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> isolates the change-making policy behind a swappable seam.</li>
          </ul>
        </div>
      ),
    },
  ],
};

