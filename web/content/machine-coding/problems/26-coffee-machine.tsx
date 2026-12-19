import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Coffee Machine";
export const summary = "Design a smart Coffee Machine implementing the Decorator Pattern for modular beverage add-ons, alongside the State Design Pattern to govern machine cycles and ingredient inventories.";
export const category = "Utility";
export const difficulty = 3;
export const keyFocus = "Decorator Pattern, State Pattern, Inventory Checks, Atomic Ingredient Consumption";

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
    void cancel(CoffeeMachine machine);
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
    @Override
    public void cancel(CoffeeMachine machine) {
        System.out.println("Nothing to cancel.");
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
    @Override
    public void cancel(CoffeeMachine machine) {
        System.out.println(String.format("Cancelled. Refunding: $%.2f", machine.getInsertedCash()));
        machine.resetCash();
        machine.setSelectedBeverage(null);
        machine.setState(new IdleState());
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
        if (machine.tryConsumeIngredients()) {
            System.out.println("Brewing " + bev.getDescription() + "...");
            double change = machine.getInsertedCash() - bev.getCost();
            if (change > 0) {
                System.out.println(String.format("Dispensing change: $%.2f", change));
            }
            machine.resetCash();
            machine.setSelectedBeverage(null);
            machine.setState(new IdleState());
            System.out.println("Enjoy your premium coffee!");
        } else {
            System.out.println(String.format("Insufficient ingredients! Refunding: $%.2f", machine.getInsertedCash()));
            machine.resetCash();
            machine.setSelectedBeverage(null);
            machine.setState(new IdleState());
        }
    }
    @Override
    public void cancel(CoffeeMachine machine) {
        System.out.println("Cannot cancel while brewing.");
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

    // Check and consume in one locked step, so two brews cannot both take the last bean.
    public boolean tryConsumeIngredients() {
        lock.lock();
        try {
            if (coffeeBeans <= 0) return false;
            coffeeBeans--;
            return true;
        } finally {
            lock.unlock();
        }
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
    public void cancel() { state.cancel(this); }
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

        // Customer changes their mind after paying part of the price
        System.out.println("--- Order 3: Cancel after a partial payment ---");
        machine.selectBeverage(new Espresso());
        machine.insertCoin(1.00);
        machine.cancel(); // refunds $1.00 and returns to idle
        machine.cancel(); // nothing to cancel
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
  cancel(machine: CoffeeMachine): void;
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
  public cancel(machine: CoffeeMachine): void {
    console.log("Nothing to cancel.");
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
  public cancel(machine: CoffeeMachine): void {
    console.log(\`Cancelled. Refunding: $\${machine.getInsertedCash().toFixed(2)}\`);
    machine.resetCash();
    machine.setSelectedBeverage(null);
    machine.setState(new IdleState());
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
    if (machine.tryConsumeIngredients()) {
      console.log(\`Brewing \${bev.getDescription()}...\`);
      const change = machine.getInsertedCash() - bev.getCost();
      if (change > 0) {
        console.log(\`Dispensing change: $\${change.toFixed(2)}\`);
      }
      machine.resetCash();
      machine.setSelectedBeverage(null);
      machine.setState(new IdleState());
      console.log("Enjoy your premium coffee!");
    } else {
      console.log(\`Out of ingredients! Refunding: $\${machine.getInsertedCash().toFixed(2)}\`);
      machine.resetCash();
      machine.setSelectedBeverage(null);
      machine.setState(new IdleState());
    }
  }
  public cancel(machine: CoffeeMachine): void {
    console.log("Cannot cancel while brewing.");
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

  // Check and consume in one step. JavaScript runs this to completion on one thread,
  // so no other call can interleave between the check and the decrement.
  public tryConsumeIngredients(): boolean {
    if (this.coffeeBeans <= 0) return false;
    this.coffeeBeans--;
    return true;
  }

  public selectBeverage(bev: Beverage): void { this.state.selectBeverage(this, bev); }
  public insertCoin(amount: number): void { this.state.insertCoin(this, amount); }
  public brew(): void { this.state.brew(this); }
  public cancel(): void { this.state.cancel(this); }
}

export function runDriver(): void {
  console.log("=== TS Coffee Machine Simulation ===");
  const machine = new CoffeeMachine();
  const customEspresso = new SugarDecorator(new MilkDecorator(new Espresso()));
  machine.selectBeverage(customEspresso);
  machine.insertCoin(3.00);
  machine.brew();

  machine.selectBeverage(new Espresso());
  machine.insertCoin(1.00);
  machine.cancel(); // refunds $1.00 and returns to idle
  machine.cancel(); // nothing to cancel
}


// Run the demo (directly executable).
runDriver();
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
    def cancel(self, machine): pass

class IdleState(CoffeeMachineState):
    def select_beverage(self, machine, beverage: Beverage):
        machine.selected_beverage = beverage
        machine.state = PaymentPendingState()
        print(f"Selected: {beverage.get_description()}. Cost: \${beverage.get_cost():.2f}. Please pay.")
    def insert_coin(self, machine, amount: float):
        print("Select a beverage first before paying.")
    def brew(self, machine):
        print("Select a beverage and insert coins first.")
    def cancel(self, machine):
        print("Nothing to cancel.")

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
    def cancel(self, machine):
        print(f"Cancelled. Refunding: \${machine.inserted_cash:.2f}")
        machine.reset_cash()
        machine.selected_beverage = None
        machine.state = IdleState()

class BrewingState(CoffeeMachineState):
    def select_beverage(self, machine, beverage: Beverage):
        print("Cannot change beverage while brewing.")
    def insert_coin(self, machine, amount: float):
        print("Cannot insert coins while brewing.")
    def brew(self, machine):
        bev = machine.selected_beverage
        if machine.try_consume_ingredients():
            print(f"Brewing {bev.get_description()}...")
            change = machine.inserted_cash - bev.get_cost()
            if change > 0:
                print(f"Dispensing change: \${change:.2f}")
            machine.reset_cash()
            machine.selected_beverage = None
            machine.state = IdleState()
            print("Enjoy your premium coffee!")
        else:
            print(f"Out of ingredients! Refunding: \${machine.inserted_cash:.2f}")
            machine.reset_cash()
            machine.selected_beverage = None
            machine.state = IdleState()
    def cancel(self, machine):
        print("Cannot cancel while brewing.")

class CoffeeMachine:
    def __init__(self):
        self.state = IdleState()
        self.selected_beverage = None
        self.inserted_cash = 0.0
        self.coffee_beans = 10
        self._lock = threading.Lock()

    def try_consume_ingredients(self) -> bool:
        # Check and consume in one locked step, so two brews cannot both take the last bean.
        with self._lock:
            if self.coffee_beans <= 0:
                return False
            self.coffee_beans -= 1
            return True

    def reset_cash(self):
        self.inserted_cash = 0.0

    def select_beverage(self, bev: Beverage): self.state.select_beverage(self, bev)
    def insert_coin(self, amount: float): self.state.insert_coin(self, amount)
    def brew(self): self.state.brew(self)
    def cancel(self): self.state.cancel(self)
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

    # Customer changes their mind after paying part of the price
    print("--- Order 3: Cancel after a partial payment ---")
    machine.select_beverage(Espresso())
    machine.insert_coin(1.00)
    machine.cancel()  # refunds $1.00 and returns to idle
    machine.cancel()  # nothing to cancel
`;

export const content: ProblemContent = {
  slug: "26-coffee-machine",
  quickCard: {
    kind: "lld",
    entities: [
      "CoffeeMachine",
      "CoffeeMachineState",
      "IdleState",
      "PaymentPendingState",
      "BrewingState",
      "Beverage",
      "BeverageDecorator",
      "Espresso",
    ],
    patterns: [
      { pattern: "Decorator", where: "`MilkDecorator`, `SugarDecorator` and `SyrupDecorator` wrap a `Beverage`, so no `EspressoWithMilkAndSugar` class per combination." },
      { pattern: "State", where: "`IdleState`, `PaymentPendingState` and `BrewingState` each allow only the actions valid in that phase." },
    ],
    keyIdea: "Each condiment is a decorator with a fixed cost delta, so `getCost()` recurses down the wrapper chain and the chain sums itself. The machine delegates every call to its current state, so out-of-order actions are rejected by the state, and `cancel()` refunds a partial payment.",
    hazard: "Two brews both taking the last bean. `tryConsumeIngredients()` checks and decrements under the machine lock, so one wins and the other refunds. State, drink and cash are unsynchronised, so serve one customer at a time.",
    extensions: [
      "Add a new drink or condiment as one more `Beverage` or `BeverageDecorator` class with its own cost delta.",
      "Add an out-of-service or cleaning phase as one more `CoffeeMachineState` class.",
      "Track stock per ingredient (milk, sugar, syrup) and let each decorator check its own reserve before brewing.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add per ingredient stock for milk, sugar and syrup. Where does the check live?",
        answer: "Today CoffeeMachine only tracks coffeeBeans in tryConsumeIngredients. Replace it with a map of ingredient to count, and give Beverage a method that returns the ingredients it needs, which each decorator extends by adding its own. Then tryConsumeIngredients checks every needed item and decrements them all inside one lock hold. The failure mode is decrementing the first item and then failing on the second, so verify all before changing any.",
        level: "senior",
      },
      {
        question: "A customer inserts coins and wants to cancel. Where does that live and what does each state do?",
        answer: "CoffeeMachineState has a cancel method and CoffeeMachine proxies it like the other three. PaymentPendingState refunds getInsertedCash, calls resetCash, clears the selected beverage and moves to IdleState. IdleState prints nothing to cancel and BrewingState rejects it, since the ingredients are already committed. Every state class must implement the method, which is the cost of a wider interface. Refunds are printed, not returned, so a real machine needs a payout call.",
        level: "senior",
      },
      {
        question: "Two customers use the machine from two threads. What is protected and what is not?",
        answer: "Only tryConsumeIngredients and restock take the machine lock, so two brews cannot both take the last bean. The state field, selectedBeverage and insertedCash are plain fields, so a select from one thread can interleave with an insertCoin from another, mixing cash across customers. The honest answer is that a real machine serves one person, so serialize the three proxy methods on the machine lock, which also lets setState happen safely.",
        level: "staff",
      },
      {
        question: "Money is a double. What bug can that cause and how do you fix it?",
        answer: "PaymentPendingState.insertCoin compares getInsertedCash against getCost with a double, and the cost is a sum of decorator deltas like 0.20 and 0.60. Binary rounding can leave a total that is a hair under the price even when exact coins were inserted, so the machine never moves to BrewingState. Store money as integer cents in Beverage and CoffeeMachine, and format only when printing. Change then becomes an exact integer subtraction.",
        level: "staff",
      },
      {
        question: "Brewing fails on ingredients. Walk through what the customer gets.",
        answer: "BrewingState.brew calls tryConsumeIngredients. If it returns false, the machine prints the refunded amount, calls resetCash, clears selectedBeverage and moves to IdleState, the same cleanup as the success branch. The next customer therefore starts from a clean machine. What remains is that the refund is only printed, since the cash is just zeroed, so a real device needs a payout interface that can itself fail.",
        level: "senior",
      },
      {
        question: "Why Decorator for add ons and not a list of condiments on one Beverage?",
        answer: "With decorators, getCost and getDescription recurse down the wrapper chain, so a new SyrupDecorator needs no change to Espresso or CoffeeMachine, and order and repeats are natural, like double sugar. A list on Beverage would be simpler to inspect and to ask for ingredients. The cost of decorators is that you cannot read what is inside without extra methods, and the stock check needs the chain walked, so a list is better once you need inventory.",
        level: "staff",
      },
      {
        question: "How do you test the last bean race and the payment flow deterministically?",
        answer: "For payment, drive CoffeeMachine through selectBeverage, insertCoin and brew with SugarDecorator around MilkDecorator around Espresso, and assert the cost is 2.70 within a tolerance and that the state ends in IdleState. For the race, restock down to one bean, release two threads from a latch that both call tryConsumeIngredients, and assert exactly one returns true. The coffeeBeans count is the only shared state under the lock, so the test is small.",
        level: "senior",
      },
    ],
  },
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
              <li><strong>Physical Machine State Cycles (State Pattern)</strong>: Govern lifecycle states (<code>Idle</code>, <code>PaymentPending</code>, <code>Brewing</code>) cleanly, preventing bad operations.</li>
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
          <p>The machine delegates its behaviour to a <code>CoffeeMachineState</code> object so that selecting, paying, and brewing mean different things in each phase. Beverages are modelled with the Decorator pattern: a base coffee is wrapped by condiment decorators that each implement the same <code>Beverage</code> interface. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Coffee Machine  ·  UML Class Diagram
====================================================================================================

                         ┌─────────────────────────────────────────────┐
                         │                CoffeeMachine                │
                         ├─────────────────────────────────────────────┤
                         │ - state: CoffeeMachineState                 │
                         │ - selectedBeverage: Beverage                │
                         │ - insertedCash: double                      │
                         │ - coffeeBeans: int                          │
                         │ - lock: ReentrantLock                       │
                         ├─────────────────────────────────────────────┤
                         │ + selectBeverage(b): void                   │
                         │ + insertCoin(amt): void                     │
                         │ + brew(): void                              │
                         │ + cancel(): void                            │
                         │ + tryConsumeIngredients(): boolean          │
                         │ + restock(): void                           │
                         │ + setState(s): void  ·· delegates to state  │
                         └──────────────────────┬──────────────────────┘
                                                │
                     ┌──────────────────────────┴───────────────────────────┐
                     │ delegates-to                                         │ serves
                     ▼                                                      ▼
  ┌─────────────────────────────────────┐                    ┌─────────────────────────────┐
  │             «interface»             │                    │         «interface»         │
  │         CoffeeMachineState          │                    │          Beverage           │
  ├─────────────────────────────────────┤                    ├─────────────────────────────┤
  │ + selectBeverage(machine, b): void  │                    │ + getCost(): double         │
  │ + insertCoin(machine, amt): void    │                    │ + getDescription(): String  │
  │ + brew(machine): void               │                    └────────────────△────────────┘
  │ + cancel(machine): void             │                                     ┊
  └─────────────────────────────────────┘                                     ┊
                  △                                                           ┊
                  ┊ implements                                                ┊
                  ┼───────────────────────┬────────────────────────┐          ┊
                  ┊                       ┊                        ┊          ┊
  ┌───────────────┴───────┐   ┌───────────┴─────────┐   ┌──────────┴───┐      ┊
  │       IdleState       │   │ PaymentPendingState │   │ BrewingState │      ┊
  ├───────────────────────┤   ├─────────────────────┤   ├──────────────┤      ┊
  │ + selectBeverage(..)  │   │ + insertCoin(..)    │   │ + brew(..)   │      ┊
  └───────────────────────┘   └─────────────────────┘   └──────────────┘      ┊
                                                                              ┊ implements
                                                                              ┼───────────────────────┬────────────────────────┐
                                                                              ┊                       ┊                        ┊
                                                                  ┌────────────────────┐     ┌────────────────────┐     ┌──────────────────────────────┐
                                                                  │      Espresso      │     │     Americano      │     │          «abstract»          │
                                                                  ├────────────────────┤     ├────────────────────┤     │      BeverageDecorator       │
                                                                  │ + getCost(): 2.00  │     │ + getCost(): 2.50  │     ├──────────────────────────────┤
                                                                  └────────────────────┘     └────────────────────┘     │ # wrappedBeverage: Beverage  │
                                                                                                                        └──────────────────────────────┘
                                                                                                                                      △  extends / wraps Beverage (stackable)
                                                                                                                                      ┊ implements
                                                                                    ┌───────────────────────┬─────────────────────────┼
                                                                                    ┊                       ┊                         ┊
                                                                          ┌─────────────────────┐    ┌─────────────────────┐    ┌─────────────────────┐
                                                                          │    MilkDecorator    │    │   SugarDecorator    │    │   SyrupDecorator    │
                                                                          ├─────────────────────┤    ├─────────────────────┤    ├─────────────────────┤
                                                                          │ + getCost(): +0.50  │    │ + getCost(): +0.20  │    │ + getCost(): +0.60  │
                                                                          └─────────────────────┘    └─────────────────────┘    └─────────────────────┘


  AHA: Decorator chain sums itself: sugar.getCost() = +0.20 + milk.getCost() + espresso.
  No EspressoWithMilkAndSugar class explosion. State rejects any out-of-order action.

  Legend:   ◆── owns    ──▶ delegates/serves    △── implements/extends    ·· wraps (decorator)
`} />
          <ul>
            <li><strong>State-guarded operations</strong>: each <code>CoffeeMachineState</code> permits only the actions valid in that phase, so inserting a coin while brewing is rejected by design.</li>
            <li><strong>Stackable decorators</strong>: a <code>BeverageDecorator</code> both implements and wraps a <code>Beverage</code>, so milk, sugar, and syrup compose in any order without new combination classes.</li>
            <li><strong>Uniform cost roll-up</strong>: because decorators and base drinks share the interface, cost and description recurse through the chain with no type checks.</li>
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
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle (LSP)</Link> (Beverage Contract)</strong>:
              Since both decorators and base products implement the exact same <code>Beverage</code> interface, the compiler treats simple and heavily customized orders interchangeably. Every decorator honors <code>getCost()</code> and <code>getDescription()</code> by returning the wrapped drink&rsquo;s value plus its own, so the machine never needs to know how many wrappers a drink has.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Decorator Cost Roll-Up & State Guards",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>This design is really two small algorithms working together: computing the price of an arbitrarily customised drink, and enforcing a legal operating sequence on the machine.</p>
          <h3>Recursive Cost and Description</h3>
          <p>A customised order is a chain of wrappers, for example sugar wrapping milk wrapping espresso. Asking the outermost decorator for its cost returns its own surcharge plus the cost of what it wraps, which recurses down to the base drink. The aha moment is that this avoids a combinatorial explosion of subclasses: instead of an EspressoWithMilkAndSugar class for every permutation, each condiment contributes a fixed delta and the chain sums itself.</p>
          <h3>State-Enforced Operating Sequence</h3>
          <ol>
            <li>In the idle state only selecting a drink is meaningful; it records the selection and advances to payment-pending.</li>
            <li>In payment-pending, inserted coins accumulate and the machine advances to brewing only once the running total meets or exceeds the drink&rsquo;s cost. A cancel here refunds the coins, clears the selection and returns to idle.</li>
            <li>In brewing, the machine checks ingredients, dispenses the drink and any change, resets state, and returns to idle. If ingredients are short, it refunds, clears the selected drink and returns to idle.</li>
          </ol>
          <p>Because every out-of-order action (paying before selecting, brewing before paying) is handled by the current state rejecting it, the machine can never reach an inconsistent condition, and adding a new phase is just one more state class.</p>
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
            <li>Invoke brewing task: <code>brew()</code>. The machine calls <code>tryConsumeIngredients()</code>, which checks the bean count and takes one bean in a single step:
              <ol type="a">
                <li>If a bean was available, dispense coffee, dispense change, reset cash registers, and revert back to <code>IdleState</code>.</li>
                <li>Otherwise, eject refund, clear the selected drink and transition back to <code>IdleState</code>.</li>
              </ol>
            </li>
            <li>At any point in <code>PaymentPendingState</code> the customer can call <code>cancel()</code>, which refunds the inserted cash, clears the selection and returns to <code>IdleState</code>.</li>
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
            For digital kiosks, multiple orders could resolve prices in parallel while the machine consumes a shared bean supply:
          </p>
          <ul>
            <li><strong>Immutable Decorator Chains</strong>: A decorator holds one wrapped drink in a <code>final</code> (Java) or <code>readonly</code> (TypeScript) field and never changes it after construction, so many threads can read the same chain and compute its cost safely.</li>
            <li><strong>Atomic Ingredient Consumption</strong>: The bean counter is the only inventory the blueprint tracks. <code>tryConsumeIngredients()</code> checks the count and decrements it in one step under the machine lock (<code>ReentrantLock</code> in Java, <code>threading.Lock</code> in Python), so two brews can never both take the last bean and drive the count negative. In TypeScript the same check and decrement run to completion on the single event-loop thread. <code>restock()</code> in the Java blueprint takes the same lock.</li>
            <li><strong>What is not guarded</strong>: There is no ingredient reservation at selection time and no per-condiment stock, so milk, sugar, and syrup are never counted. Stock is taken only at <code>brew()</code>, after payment, and a short supply refunds the cash. The state, the selected drink, and the inserted cash are plain fields with no synchronisation, so one machine is designed to serve one customer at a time. To share an instance across threads, wrap each public call in an outer lock or give every customer their own session object.</li>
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
          <p>Clean reference designs demonstrating beverage decorators and machine state guards in Java, TypeScript, and Python.</p>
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
          <p>A coffee machine pairs a state-driven device with composable products, so it connects to other state-machine and decorator-based designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link> is the same coin-and-dispense state machine for packaged goods.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link> shares the strict state-guarded transaction lifecycle.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> uses the same decorator idea to enrich messages.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/decorator" className="content-internal-link">Decorator</Link> composes condiments onto a base beverage.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> governs the machine&rsquo;s operating lifecycle.</li>
          </ul>
        </div>
      ),
    },
  ],
};
