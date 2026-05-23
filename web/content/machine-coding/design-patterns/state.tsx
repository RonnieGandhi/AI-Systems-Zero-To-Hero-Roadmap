import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "State Pattern";
export const summary = "Walkthrough of the State Pattern design pattern.";

export const content: ProblemContent = {
  slug: "state",
  title: "State Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>An object changes its behavior when its internal state changes. Without State, you get giant if-else chains checking <code>state</code> in every method. With State, each state is a class with its own behavior. Adding a new state means one new class, not modifying every method.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Problem (Without State)",
      icon: "✦",
      content: (
        <div className="stack-md">
          <pre className="p-4 rounded bg-[#0c1017] text-[#e2e8f0] overflow-x-auto my-4 font-mono text-sm leading-relaxed">
            <code>{`class VendingMachine {
    String state = "IDLE";

    void insertCoin() {
        if (state.equals("IDLE")) { state = "HAS_MONEY"; }
        else if (state.equals("HAS_MONEY")) { /* already has money */ }
        else if (state.equals("DISPENSING")) { /* wait */ }
    }

    void selectItem(String item) {
        if (state.equals("IDLE")) { /* no money */ }
        else if (state.equals("HAS_MONEY")) { state = "DISPENSING"; }
        else if (state.equals("DISPENSING")) { /* already dispensing */ }
    }

    // Every method needs the same if-else chain.
    // Adding "MAINTENANCE" state means editing every method.
}`}</code>
          </pre>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A vending machine controlling item selection and coin insertion
// transitions.
//
// WHERE THE STATE FITS IN:
// VendingMachineState is the State interface. HasCoinState and NoCoinState
// represent Concrete States. VendingMachine acts as the Context tracking
// states.
// ────────────────────────────────────────────────────────────────────────────
// --- State interface ---
interface VendingMachineState {
    void insertCoin(VendingMachine vm);
    void selectItem(VendingMachine vm, String item);
    void dispense(VendingMachine vm);
}

// --- Context ---
class VendingMachine {
    private VendingMachineState state;
    private int balance = 0;

    public VendingMachine() {
        state = new IdleState();
    }

    void setState(VendingMachineState state) {
        System.out.println("  [State] " + this.state.getClass().getSimpleName() + " -> " + state.getClass().getSimpleName());
        this.state = state;
    }
    void setBalance(int b) { this.balance = b; }
    int getBalance() { return balance; }

    public void insertCoin() { state.insertCoin(this); }
    public void selectItem(String item) { state.selectItem(this, item); }
    public void dispense() { state.dispense(this); }
}

// --- Concrete states ---
class IdleState implements VendingMachineState {
    public void insertCoin(VendingMachine vm) {
        System.out.println("  Coin inserted: $5");
        vm.setBalance(5);
        vm.setState(new HasMoneyState());
    }
    public void selectItem(VendingMachine vm, String item) {
        System.out.println("  Insert coin first");
    }
    public void dispense(VendingMachine vm) {
        System.out.println("  Insert coin first");
    }
}

class HasMoneyState implements VendingMachineState {
    public void insertCoin(VendingMachine vm) {
        System.out.println("  Coin already inserted. Balance: $" + vm.getBalance());
    }
    public void selectItem(VendingMachine vm, String item) {
        System.out.println("  Item selected: " + item);
        if (vm.getBalance() >= 5) {
            vm.setState(new DispensingState());
        } else {
            System.out.println("  Insufficient balance");
        }
    }
    public void dispense(VendingMachine vm) {
        System.out.println("  Select item first");
    }
}

class DispensingState implements VendingMachineState {
    public void insertCoin(VendingMachine vm) {
        System.out.println("  Dispensing in progress");
    }
    public void selectItem(VendingMachine vm, String item) {
        System.out.println("  Dispensing in progress");
    }
    public void dispense(VendingMachine vm) {
        System.out.println("  Dispensing item... Enjoy!");
        vm.setBalance(0);
        vm.setState(new IdleState());
    }
}

public class Main {
    public static void main(String[] args) {
        VendingMachine vm = new VendingMachine();

        // Full flow
        vm.insertCoin();        // Idle -> HasMoney
        vm.selectItem("Coke");  // HasMoney -> Dispensing
        vm.dispense();          // Dispensing -> Idle

        // Edge cases
        vm.dispense();          // Idle -> "Insert coin first"
        vm.selectItem("Chips"); // Idle -> "Insert coin first"
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ORDER PROCESSING STATE ────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// An order processing workflow transitioning orders from Placed to Paid to
// Shipped.
//
// WHERE THE STATE FITS IN:
// OrderState acts as the State interface. PlacedState and PaidState are
// Concrete States. OrderContext acts as the Context.
// ────────────────────────────────────────────────────────────────────────────
interface OrderState { void next(OrderContext ctx); }

class OrderContext {
    private OrderState state;
    public OrderContext(OrderState initial) { this.state = initial; }
    public void setState(OrderState state) { this.state = state; }
    public void proceed() { state.next(this); }
}

class PlacedState implements OrderState {
    public void next(OrderContext ctx) {
        System.out.println("Processing payment...");
        ctx.setState(new PaidState());
    }
}

class PaidState implements OrderState {
    public void next(OrderContext ctx) { System.out.println("Shipping order..."); }
}

public class Main {
    public static void main(String[] args) {
        OrderContext ctx = new OrderContext(new PlacedState());
        ctx.proceed();
        ctx.proceed();
    }
}`
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "State vs Strategy",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Aspect", "State", "Strategy" ]}
            rows={[
            {
              "Aspect": "**Purpose**",
              "State": "Object behaves differently based on its internal state",
              "Strategy": "Client picks an algorithm"
            },
            {
              "Aspect": "**Who changes**",
              "State": "Context transitions automatically",
              "Strategy": "Client chooses explicitly"
            },
            {
              "Aspect": "**States share**",
              "State": "They know about each other (transitions)",
              "Strategy": "They're independent"
            },
            {
              "Aspect": "**When to use**",
              "State": "Finite state machine (order, vending machine, elevator)",
              "Strategy": "Plugin algorithms (pricing, split, ranking)"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where State Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Context", "States" ]}
            rows={[
            {
              "Problem": "**Vending Machine** (#7)",
              "Context": "VendingMachine",
              "States": "Idle, HasMoney, Dispensing, SoldOut"
            },
            {
              "Problem": "**Elevator** (#3)",
              "Context": "Elevator",
              "States": "Idle, Moving, DoorOpen, Overloaded, Maintenance"
            },
            {
              "Problem": "**Order Management** (#68)",
              "Context": "Order",
              "States": "Created, Paid, Processing, Shipped, Delivered, Cancelled"
            },
            {
              "Problem": "**ATM** (#13)",
              "Context": "ATMSession",
              "States": "Idle, CardInserted, PinVerified, Transaction, Ejecting"
            },
            {
              "Problem": "**Parking Lot** (#1)",
              "Context": "EntryGate",
              "States": "Available, Occupied, Reserved, OutOfService"
            },
            {
              "Problem": "**Chess** (#14)",
              "Context": "Game",
              "States": "WhiteTurn, BlackTurn, Check, Checkmate, Draw"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Trap", "Why", "Fix" ]}
            rows={[
            {
              "Trap": "Giant `if/else` or `switch` on state",
              "Why": "Hard to extend, easy to miss a transition",
              "Fix": "Extract each state into its own class"
            },
            {
              "Trap": "Forgetting to define all transitions",
              "Why": "Some states have invalid transitions that silently do nothing",
              "Fix": "Every method in every state should handle its transition explicitly (even if it's a no-op)"
            },
            {
              "Trap": "State classes holding context references",
              "Why": "Circular dependency",
              "Fix": "Pass context as method parameter, not constructor dependency"
            },
            {
              "Trap": "Too few states",
              "Why": "\"IDLE\" and \"BUSY\" aren't enough for complex workflows",
              "Fix": "List all meaningful states from requirements"
            }
            ]}
          />
        </div>
      ),
    }
  ],
};
