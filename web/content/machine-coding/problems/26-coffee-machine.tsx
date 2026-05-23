import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Coffee Machine";
export const summary = "Design a smart Coffee Machine implementing the Decorator Pattern for modular beverage add-ons, alongside the State Design Pattern to govern machine cycles and ingredient inventories.";
export const category = "Utility";
export const difficulty = 3;
export const keyFocus = "Decorator Pattern, State Pattern, Inventory Checks, Thread-Safe Brewing";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface Beverage {
    double getCost();
    String getDescription();
}

class Espresso implements Beverage {
    @Override
    public double getCost() { return 2.00; }
    @Override
    public String getDescription() { return "Espresso"; }
}

class Americano implements Beverage {
    @Override
    public double getCost() { return 2.50; }
    @Override
    public String getDescription() { return "Americano"; }
}

abstract class BeverageDecorator implements Beverage {
    protected final Beverage wrappedBeverage;

    public BeverageDecorator(Beverage beverage) {
        this.wrappedBeverage = beverage;
    }
}

class MilkDecorator extends BeverageDecorator {
    public MilkDecorator(Beverage beverage) { super(beverage); }
    @Override
    public double getCost() { return wrappedBeverage.getCost() + 0.50; }
    @Override
    public String getDescription() { return wrappedBeverage.getDescription() + ", Milk"; }
}

class SugarDecorator extends BeverageDecorator {
    public SugarDecorator(Beverage beverage) { super(beverage); }
    @Override
    public double getCost() { return wrappedBeverage.getCost() + 0.20; }
    @Override
    public String getDescription() { return wrappedBeverage.getDescription() + ", Sugar"; }
}

class SyrupDecorator extends BeverageDecorator {
    public SyrupDecorator(Beverage beverage) { super(beverage); }
    @Override
    public double getCost() { return wrappedBeverage.getCost() + 0.60; }
    @Override
    public String getDescription() { return wrappedBeverage.getDescription() + ", Caramel Syrup"; }
}

// ─── STATE PATTERN (MACHINE OPERATION) ───────────────────────────────────────
interface CoffeeMachineState {
    void selectBeverage(CoffeeMachine machine, Beverage beverage);
    void insertCoin(CoffeeMachine machine, double amount);
    void brew(CoffeeMachine machine);
}

class IdleState implements CoffeeMachineState {
    @Override
    public void selectBeverage(CoffeeMachine machine, Beverage beverage) {
        machine.setSelectedBeverage(beverage);
        machine.setState(new PaymentPendingState());
        System.out.println("Selected: " + beverage.getDescription() + ". Cost: $" + beverage.getCost() + ". Please pay.");
    }
    @Override
    public void insertCoin(CoffeeMachine machine, double amount) {
        System.out.println("Select a beverage first before inserting coins.");
    }
    @Override
    public void brew(CoffeeMachine machine) {
        System.out.println("Select a beverage and insert coins first.");
    }
}

class PaymentPendingState implements CoffeeMachineState {
    @Override
    public void selectBeverage(CoffeeMachine machine, Beverage beverage) {
        System.out.println("Payment already pending. Complete it or cancel.");
    }
    @Override
    public void insertCoin(CoffeeMachine machine, double amount) {
        machine.addInsertedCash(amount);
        double cost = machine.getSelectedBeverage().getCost();
        System.out.println(String.format("Paid: $%.2f. Total inserted: $%.2f. Required: $%.2f", 
                amount, machine.getInsertedCash(), cost));
        if (machine.getInsertedCash() >= cost) {
            machine.setState(new BrewingState());
        }
    }
    @Override
    public void brew(CoffeeMachine machine) {
        System.out.println("Payment incomplete.");
    }
}

class BrewingState implements CoffeeMachineState {
    @Override
    public void selectBeverage(CoffeeMachine machine, Beverage beverage) {
        System.out.println("Cannot change beverage while brewing.");
    }
    @Override
    public void insertCoin(CoffeeMachine machine, double amount) {
        System.out.println("Cannot insert coins while brewing.");
    }
    @Override
    public void brew(CoffeeMachine machine) {
        Beverage bev = machine.getSelectedBeverage();
        if (machine.hasIngredients()) {
            System.out.println("Brewing " + bev.getDescription() + "...");
            machine.decrementIngredients();
            double change = machine.getInsertedCash() - bev.getCost();
            if (change > 0) {
                System.out.println(String.format("Dispensing change: $%.2f", change));
            }
            machine.resetCash();
            machine.setSelectedBeverage(null);
            machine.setState(new IdleState());
            System.out.println("Enjoy your premium coffee!");
        } else {
            System.out.println("Insufficient ingredients! Refunding cash...");
            machine.resetCash();
            machine.setState(new IdleState());
        }
    }
}

class CoffeeMachine {
    private CoffeeMachineState state = new IdleState();
    private Beverage selectedBeverage;
    private double insertedCash = 0.0;
    private int coffeeBeans = 10;
    private final ReentrantLock lock = new ReentrantLock();

    public void setState(CoffeeMachineState state) { this.state = state; }
    public CoffeeMachineState getState() { return state; }

    public void setSelectedBeverage(Beverage beverage) { this.selectedBeverage = beverage; }
    public Beverage getSelectedBeverage() { return selectedBeverage; }

    public void addInsertedCash(double amount) { this.insertedCash += amount; }
    public double getInsertedCash() { return insertedCash; }
    public void resetCash() { this.insertedCash = 0.0; }

    public boolean hasIngredients() {
        return coffeeBeans > 0;
    }

    public void decrementIngredients() {
        coffeeBeans--;
    }

    public void restock() {
        lock.lock();
        try {
            coffeeBeans = 10;
            System.out.println("Restocked coffee ingredients successfully.");
        } finally {
            lock.unlock();
        }
    }

    // Proxy State Triggers
    public void selectBeverage(Beverage beverage) { state.selectBeverage(this, beverage); }
    public void insertCoin(double amount) { state.insertCoin(this, amount); }
    public void brew() { state.brew(this); }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Advanced Coffee Machine ===");
        CoffeeMachine machine = new CoffeeMachine();

        // Customer wants Espresso + Milk + Sugar
        System.out.println("--- Order 1: Custom Espresso ---");
        Beverage doubleSweetEspresso = new SugarDecorator(new MilkDecorator(new Espresso()));
        machine.selectBeverage(doubleSweetEspresso);
        machine.insertCoin(1.00);
        machine.insertCoin(2.00); // Exceeds target cost of 2.70
        machine.brew();

        // Customer wants Americano + Caramel Syrup
        System.out.println("--- Order 2: Americano with Caramel ---");
        Beverage caramelAmericano = new SyrupDecorator(new Americano());
        machine.selectBeverage(caramelAmericano);
        machine.insertCoin(3.10);
        machine.brew();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface Beverage {
  getCost(): number;
  getDescription(): string;
}

export class Espresso implements Beverage {
  public getCost(): number { return 2.00; }
  public getDescription(): string { return "Espresso"; }
}

export class Americano implements Beverage {
  public getCost(): number { return 2.50; }
  public getDescription(): string { return "Americano"; }
}

export abstract class BeverageDecorator implements Beverage {
  constructor(protected readonly wrappedBeverage: Beverage) {}
  public abstract getCost(): number;
  public abstract getDescription(): string;
}

export class MilkDecorator extends BeverageDecorator {
  public getCost(): number { return this.wrappedBeverage.getCost() + 0.50; }
  public getDescription(): string { return this.wrappedBeverage.getDescription() + ", Milk"; }
}

export class SugarDecorator extends BeverageDecorator {
  public getCost(): number { return this.wrappedBeverage.getCost() + 0.20; }
  public getDescription(): string { return this.wrappedBeverage.getDescription() + ", Sugar"; }
}

export class SyrupDecorator extends BeverageDecorator {
  public getCost(): number { return this.wrappedBeverage.getCost() + 0.60; }
  public getDescription(): string { return this.wrappedBeverage.getDescription() + ", Caramel Syrup"; }
}

// ─── STATE PATTERN ────────────────────────────────────────────────────────────
export interface CoffeeMachineState {
  selectBeverage(machine: CoffeeMachine, beverage: Beverage): void;
  insertCoin(machine: CoffeeMachine, amount: number): void;
  brew(machine: CoffeeMachine): void;
}

export class IdleState implements CoffeeMachineState {
  public selectBeverage(machine: CoffeeMachine, beverage: Beverage): void {
    machine.setSelectedBeverage(beverage);
    machine.setState(new PaymentPendingState());
    console.log(\`Selected: \${beverage.getDescription()}. Cost: $\${beverage.getCost().toFixed(2)}. Please pay.\`);
  }
  public insertCoin(machine: CoffeeMachine, amount: number): void {
    console.log("Select a beverage first before paying.");
  }
  public brew(machine: CoffeeMachine): void {
    console.log("Select a beverage and insert coins first.");
  }
}

export class PaymentPendingState implements CoffeeMachineState {
  public selectBeverage(machine: CoffeeMachine, beverage: Beverage): void {
    console.log("Payment already pending.");
  }
  public insertCoin(machine: CoffeeMachine, amount: number): void {
    machine.addInsertedCash(amount);
    const cost = machine.getSelectedBeverage()!.getCost();
    console.log(\`Paid: $\${amount.toFixed(2)}. Total paid: $\${machine.getInsertedCash().toFixed(2)}. Cost: $\${cost.toFixed(2)}\`);
    if (machine.getInsertedCash() >= cost) {
      machine.setState(new BrewingState());
    }
  }
  public brew(machine: CoffeeMachine): void {
    console.log("Payment incomplete.");
  }
}

export class BrewingState implements CoffeeMachineState {
  public selectBeverage(machine: CoffeeMachine, beverage: Beverage): void {
    console.log("Cannot change beverage while brewing.");
  }
  public insertCoin(machine: CoffeeMachine, amount: number): void {
    console.log("Cannot insert coins while brewing.");
  }
  public brew(machine: CoffeeMachine): void {
    const bev = machine.getSelectedBeverage()!;
    if (machine.hasIngredients()) {
      console.log(\`Brewing \${bev.getDescription()}...\`);
      machine.decrementIngredients();
      const change = machine.getInsertedCash() - bev.getCost();
      if (change > 0) {
        console.log(\`Dispensing change: $\${change.toFixed(2)}\`);
      }
      machine.resetCash();
      machine.setSelectedBeverage(null);
      machine.setState(new IdleState());
      console.log("Enjoy your premium coffee!");
    } else {
      console.log("Out of ingredients! Refunding cash...");
      machine.resetCash();
      machine.setState(new IdleState());
    }
  }
}

export class CoffeeMachine {
  private state: CoffeeMachineState = new IdleState();
  private selectedBeverage: Beverage | null = null;
  private insertedCash = 0;
  private coffeeBeans = 10;

  public setState(state: CoffeeMachineState): void { this.state = state; }
  public setSelectedBeverage(bev: Beverage | null): void { this.selectedBeverage = bev; }
  public getSelectedBeverage(): Beverage | null { return this.selectedBeverage; }

  public addInsertedCash(amount: number): void { this.insertedCash += amount; }
  public getInsertedCash(): number { return this.insertedCash; }
  public resetCash(): void { this.insertedCash = 0; }

  public hasIngredients(): boolean { return this.coffeeBeans > 0; }
  public decrementIngredients(): void { this.coffeeBeans--; }

  public selectBeverage(bev: Beverage): void { this.state.selectBeverage(this, bev); }
  public insertCoin(amount: number): void { this.state.insertCoin(this, amount); }
  public brew(): void { this.state.brew(this); }
}

export function runDriver(): void {
  console.log("=== TS Coffee Machine Simulation ===");
  const machine = new CoffeeMachine();
  const customEspresso = new SugarDecorator(new MilkDecorator(new Espresso()));
  machine.selectBeverage(customEspresso);
  machine.insertCoin(3.00);
  machine.brew();
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading

class Beverage:
    def get_cost(self) -> float: pass
    def get_description(self) -> str: pass

class Espresso(Beverage):
    def get_cost(self) -> float: return 2.00
    def get_description(self) -> str: return "Espresso"

class Americano(Beverage):
    def get_cost(self) -> float: return 2.50
    def get_description(self) -> str: return "Americano"

class BeverageDecorator(Beverage):
    def __init__(self, beverage: Beverage):
        self.wrapped_beverage = beverage

class MilkDecorator(BeverageDecorator):
    def get_cost(self) -> float: return self.wrapped_beverage.get_cost() + 0.50
    def get_description(self) -> str: return self.wrapped_beverage.get_description() + ", Milk"

class SugarDecorator(BeverageDecorator):
    def get_cost(self) -> float: return self.wrapped_beverage.get_cost() + 0.20
    def get_description(self) -> str: return self.wrapped_beverage.get_description() + ", Sugar"

class SyrupDecorator(BeverageDecorator):
    def get_cost(self) -> float: return self.wrapped_beverage.get_cost() + 0.60
    def get_description(self) -> str: return self.wrapped_beverage.get_description() + ", Caramel Syrup"

class CoffeeMachineState:
    def select_beverage(self, machine, beverage: Beverage): pass
    def insert_coin(self, machine, amount: float): pass
    def brew(self, machine): pass

class IdleState(CoffeeMachineState):
    def select_beverage(self, machine, beverage: Beverage):
        machine.selected_beverage = beverage
        machine.state = PaymentPendingState()
        print(f"Selected: {beverage.get_description()}. Cost: \${beverage.get_cost():.2f}. Please pay.")
    def insert_coin(self, machine, amount: float):
        print("Select a beverage first before paying.")
    def brew(self, machine):
        print("Select a beverage and insert coins first.")

class PaymentPendingState(CoffeeMachineState):
    def select_beverage(self, machine, beverage: Beverage):
        print("Payment already pending.")
    def insert_coin(self, machine, amount: float):
        machine.inserted_cash += amount
        cost = machine.selected_beverage.get_cost()
        print(f"Paid: \${amount:.2f}. Total paid: \${machine.inserted_cash:.2f}. Cost: \${cost:.2f}")
        if machine.inserted_cash >= cost:
            machine.state = BrewingState()
    def brew(self, machine):
        print("Payment incomplete.")

class BrewingState(CoffeeMachineState):
    def select_beverage(self, machine, beverage: Beverage):
        print("Cannot change beverage while brewing.")
    def insert_coin(self, machine, amount: float):
        print("Cannot insert coins while brewing.")
    def brew(self, machine):
        bev = machine.selected_beverage
        if machine.has_ingredients():
            print(f"Brewing {bev.get_description()}...")
            machine.decrement_ingredients()
            change = machine.inserted_cash - bev.get_cost()
            if change > 0:
                print(f"Dispensing change: \${change:.2f}")
            machine.reset_cash()
            machine.selected_beverage = None
            machine.state = IdleState()
            print("Enjoy your premium coffee!")
        else:
            print("Out of ingredients! Refunding cash...")
            machine.reset_cash()
            machine.state = IdleState()

class CoffeeMachine:
    def __init__(self):
        self.state = IdleState()
        self.selected_beverage = None
        self.inserted_cash = 0.0
        self.coffee_beans = 10
        self._lock = threading.Lock()

    def has_ingredients(self) -> bool:
        return self.coffee_beans > 0

    def decrement_ingredients(self):
        with self._lock:
            self.coffee_beans -= 1

    def reset_cash(self):
        self.inserted_cash = 0.0

    def select_beverage(self, bev: Beverage): self.state.select_beverage(self, bev)
    def insert_coin(self, amount: float): self.state.insert_coin(self, amount)
    def brew(self): self.state.brew(self)
if __name__ == "__main__":
    print("=== Advanced Coffee Machine ===")
    machine = CoffeeMachine()

    # Customer wants Espresso + Milk + Sugar
    print("--- Order 1: Custom Espresso ---")
    double_sweet_espresso = SugarDecorator(MilkDecorator(Espresso()))
    machine.select_beverage(double_sweet_espresso)
    machine.insert_coin(1.00)
    machine.insert_coin(2.00)
    machine.brew()

    # Customer wants Americano + Caramel Syrup
    print("--- Order 2: Americano with Caramel ---")
    caramel_americano = SyrupDecorator(Americano())
    machine.select_beverage(caramel_americano)
    machine.insert_coin(3.10)
    machine.brew()
`;

export const content: ProblemContent = {
  slug: "26-coffee-machine",
  title: "Coffee Machine",
  order: 26,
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
              <li><strong>Modular Condiment Decorators (Decorator Pattern)</strong>: Nest modifiers (Milk, Sugar, Caramel) around core base coffees dynamically.</li>
              <li><strong>Physical Machine State Cycles (State Pattern)</strong>: Govern lifecycle states (`Idle`, `PaymentPending`, `Brewing`) cleanly, preventing bad operations.</li>
              <li><strong>Ingredient Management</strong>: Check inventory thresholds before brewing, refunding insertion balance if replenishment is required.</li>
              <li><strong>Accurate Currency Change Return</strong>: Track cash entries, validating payments, and dispensing remainder change immediately.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Physical Vending Hardware Sockets</strong>: Bypasses raw liquid level valves, boiler temperatures registers, or coin slot scales.</li>
              <li><strong>No Automatic Ingredient Restocking APIs</strong>: Out-of-scope to manage supplier inventory order generation.</li>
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
          <p>Structural layout showing relationships between base items, decorators, and operations states:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                    CoffeeMachine                     │
  ├──────────────────────────────────────────────────────┤
  │ - state: CoffeeMachineState                          │
  │ - selectedBeverage: Beverage                         │
  │ - insertedCash: double                               │
  │ - coffeeBeans: int                                   │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── possesses ──► (1) CoffeeMachineState

  ┌──────────────────────────────────────────────────────┐
  │                  BeverageDecorator                   │
  ├──────────────────────────────────────────────────────┤
  │ - wrappedBeverage: Beverage                          │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] implements Beverage
   ├──► [is-a] inherited by: MilkDecorator, SugarDecorator, SyrupDecorator
   └──► [has-a] 1 ── wraps ──► (1) Beverage

  ┌──────────────────────────────────────────────────────┐
  │                  CoffeeMachineState                  │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: IdleState, PaymentPendingState, BrewingState

  ┌──────────────────────────────────────────────────────┐
  │                       Beverage                       │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: Espresso, Americano, BeverageDecorator

`
          } />
          <ul>
            <li><strong>State Design Pattern Representation</strong>: States are encapsulated in individual strategy objects, preserving SOLID cleanliness.</li>
            <li><strong>Condiment Customizations</strong>: Decoupled decorators stack recursively around target baseline beverages.</li>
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
            <li><strong>Decorator Pattern (Condiments)</strong>:
              Using decorators to append behaviors at runtime prevents class explosion (e.g. creating separate sub-classes for <code>EspressoWithMilk</code>, <code>EspressoWithMilkAndSugar</code>), satisfying OCP and SRP.
            </li>
            <li><strong>State Design Pattern (Operating Lifecycle)</strong>:
              Isolates transaction state guards into discrete classes, ensuring the machine behaves correctly during each step of the ordering and payment flow.
            </li>
            <li><strong>Liskov Substitution Principle (LSP)</strong>:
              Since both decorators and base products implement the exact same <code>Beverage</code> interface, the compiler treats simple and heavily customized orders interchangeably.
            </li>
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
          <h3>Beverage Preparation Lifecycle</h3>
          <ol>
            <li>Caller selects customized latte: <code>selectBeverage(new MilkDecorator(new Espresso()))</code>.</li>
            <li>Machine shifts from <code>IdleState</code> into <code>PaymentPendingState</code> and prints expected cost.</li>
            <li>Customer inserts cash: <code>insertCoin(1.0)</code> and <code>insertCoin(2.0)</code>.</li>
            <li>Upon reaching or exceeding target cost, machine moves into <code>BrewingState</code>.</li>
            <li>Invoke brewing task: <code>brew()</code>. Validate ingredient stock:
              <ol type="a">
                <li>If stock is sufficient, dispense coffee, dispense change, reset cash registers, and revert back to <code>IdleState</code>.</li>
                <li>Otherwise, eject refund and transition back to <code>IdleState</code>.</li>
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
            For digital kiosks, multiple orders could resolve prices in parallel:
          </p>
          <ul>
            <li><strong>Immutable Decorator Chains</strong>: Decorator references are passed strictly as read-only values, avoiding state mutations post construction.</li>
            <li><strong>Thread-Safe Ingredient Registers</strong>: Keep condiment ingredient reserves guarded by standard synchronized locks before dispatching orders.</li>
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
          <p>Clean reference designs demonstrating Beverage Decorators in java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
