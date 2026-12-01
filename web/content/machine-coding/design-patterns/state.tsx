import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "State Pattern";
export const summary = "The State pattern lets an object change its behavior when its internal state changes by moving each state into its own class, so the object stops branching on a status flag. Reach for it when behavior depends on a lifecycle with legal and illegal transitions, such as a vending machine, an ATM or a circuit breaker.";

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
          <p>Some objects behave differently depending on where they are in a lifecycle. Without State, you get giant if-else chains that check a <code>state</code> field in every method. With State, each state is a class with its own behavior, and the object forwards each call to its current state object. Adding a new state means one new class and not an edit to every method.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Problem (Without State)",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>This version keeps the state in a string and checks it in every method, so each new state touches every method.</p>
          <CodeTabs
            tabs={[
              {
                label: "WithoutState.java",
                language: "java",
                code: `class VendingMachine {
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
}

public class Main {
    public static void main(String[] args) {
        VendingMachine machine = new VendingMachine();
        machine.insertCoin();
        machine.selectItem("cola");
        System.out.println("state after coin and selection: " + machine.state);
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
          <p>State and <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> have almost the same class diagram, so interviewers often ask how they differ. The difference is who decides which behavior object is active.</p>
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
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Most State designs go wrong in one of four ways. The table lists each trap with the reason and the fix.</p>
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
              "Why": "Each state object is tied to one context instance and the two classes depend on each other",
              "Fix": "Pass the context as a method parameter, not as a constructor dependency"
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
    },
    {
      type: "additional-considerations",
      title: "Where State Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These six problems each hold a current state object and forward calls to it. The table names the class that plays the context and the state classes that implement the behavior.</p>
          <ContentTable
            headers={[ "Problem", "Context", "States" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link>,
              "Context": "`VendingMachine` holds `currentState` and forwards `insertCoin`, `selectProduct`, `dispense` and `cancel`",
              "States": "`IdleState`, `HasMoneyState`, `DispensingState`, `OutOfStockState`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link>,
              "Context": "`ATMMachine` forwards `insertCard`, `enterPin`, `withdraw` and `cancel`, so withdrawing before the PIN is rejected",
              "States": "`IdleState`, `CardInsertedState`, `PinVerifiedState`, `DispensingState`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/26-coffee-machine" className="content-internal-link">Coffee Machine</Link>,
              "Context": "`CoffeeMachine` forwards `selectBeverage`, `insertCoin` and `brew`",
              "States": "`IdleState`, `PaymentPendingState`, `BrewingState`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner (Jira-lite)</Link>,
              "Context": "`Task` holds a `TaskState` and delegates `transitionTo`, so each state allows only its legal moves",
              "States": "`TodoState`, `InProgressState`, `ReviewState`, `DoneState` (terminal)"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link>,
              "Context": "`CircuitBreaker` asks its state `allowCall`, `recordSuccess` and `recordFailure` and swaps the state with `changeState`",
              "States": "`ClosedState`, `OpenState`, `HalfOpenState`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/106-traffic-signal-controller" className="content-internal-link">Traffic Signal Controller</Link>,
              "Context": "`SignalController` holds the current `PhaseState`, and each state supplies its lights, duration and `next()`",
              "States": "`GreenState`, `YellowState`, `AllRedState`, `PedestrianState`, `EmergencyState`, `FlashingRedState`"
            }
            ]}
          />
          <p>When states carry no behavior of their own, a lookup table of legal transitions is enough. <Link prefetch={false} href="/machine-coding/problems/87-order-manager" className="content-internal-link">Order Manager</Link> does this with <code>OrderStateMachine</code>, which maps each <code>OrderStatus</code> from <code>PLACED</code> through <code>DELIVERED</code> and <code>REFUNDED</code> to the statuses it may move to next. Prefer separate state classes when each state does different work, and a transition table when only the legal moves differ.</p>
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
// A vending machine whose reaction to coin, select and dispense calls depends
// on its current state, with no if-else chains.
//
// WHERE THE STATE FITS IN:
// VendingMachineState is the State interface. IdleState, HasMoneyState and
// DispensingState are the Concrete States. VendingMachine is the Context that
// holds the current state and forwards each call to it.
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
        vm.insertCoin();        // Idle moves to HasMoney
        vm.selectItem("Coke");  // HasMoney moves to Dispensing
        vm.dispense();          // Dispensing moves back to Idle

        // Edge cases
        vm.dispense();          // Idle stays Idle and asks for a coin
        vm.selectItem("Chips"); // Idle stays Idle and asks for a coin
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ORDER PROCESSING STATE ────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// The smallest version of an order workflow. A placed order takes payment and
// moves to paid, and the next step ships it.
//
// WHERE THE STATE FITS IN:
// OrderState is the State interface. PlacedState and PaidState are the
// Concrete States and shipping is only a print in PaidState, with no state of
// its own. OrderContext is the Context whose proceed() forwards to the state.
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
    }
  ],
};
