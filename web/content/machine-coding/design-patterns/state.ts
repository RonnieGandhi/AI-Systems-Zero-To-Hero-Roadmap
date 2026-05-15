export const title = "State Pattern";
export const summary = "| | |";
export const content = `# State Pattern

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | High — for systems with distinct states and state-dependent behavior |
| **Appears in** | Vending Machine, Elevator, Order State Machine, Chess Game, Parking Lot (entry gate), ATM, Traffic Light |

## What Problem It Solves

An object changes its behavior when its internal state changes. Without State, you get giant if-else chains checking \`state\` in every method. With State, each state is a class with its own behavior. Adding a new state means one new class, not modifying every method.

## The Problem (Without State)

\`\`\`java
class VendingMachine {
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
\`\`\`

## The Pattern

<!-- @tabs -->
// @java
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
        System.out.println("  Coin inserted: \$5");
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
        System.out.println("  Coin already inserted. Balance: \$" + vm.getBalance());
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
}
// @python
from abc import ABC, abstractmethod

class VendingMachineState(ABC):
    @abstractmethod
    def insert_coin(self, vm): pass
    @abstractmethod
    def select_item(self, vm, item: str): pass
    @abstractmethod
    def dispense(self, vm): pass

class VendingMachine:
    def __init__(self):
        self.state = IdleState()
        self.balance = 0

    def set_state(self, state: VendingMachineState):
        print(f"  [State] {type(self.state).__name__} -> {type(state).__name__}")
        self.state = state

    def insert_coin(self): self.state.insert_coin(self)
    def select_item(self, item: str): self.state.select_item(self, item)
    def dispense(self): self.state.dispense(self)

class IdleState(VendingMachineState):
    def insert_coin(self, vm):
        print("  Coin inserted: \$5")
        vm.balance = 5
        vm.set_state(HasMoneyState())
    def select_item(self, vm, item): print("  Insert coin first")
    def dispense(self, vm): print("  Insert coin first")

class HasMoneyState(VendingMachineState):
    def insert_coin(self, vm): print(f"  Already has \${vm.balance}")
    def select_item(self, vm, item):
        print(f"  Selected: {item}")
        if vm.balance >= 5:
            vm.set_state(DispensingState())
    def dispense(self, vm): print("  Select item first")

class DispensingState(VendingMachineState):
    def insert_coin(self, vm): print("  Dispensing...")
    def select_item(self, vm, item): print("  Dispensing...")
    def dispense(self, vm):
        print("  Dispensing... Enjoy!")
        vm.balance = 0
        vm.set_state(IdleState())

if __name__ == "__main__":
    vm = VendingMachine()
    vm.insert_coin()
    vm.select_item("Coke")
    vm.dispense()
    vm.dispense()  # should say "Insert coin first"
// @c++
#include <iostream>
#include <memory>

class VendingMachine;

class VendingMachineState {
public:
    virtual void insertCoin(VendingMachine& vm) = 0;
    virtual void selectItem(VendingMachine& vm, const std::string& item) = 0;
    virtual void dispense(VendingMachine& vm) = 0;
    virtual ~VendingMachineState() = default;
};

class VendingMachine {
    std::unique_ptr<VendingMachineState> state;
    int balance = 0;
public:
    VendingMachine();
    void setState(std::unique_ptr<VendingMachineState> s);
    void insertCoin() { state->insertCoin(*this); }
    void selectItem(const std::string& item) { state->selectItem(*this, item); }
    void dispense() { state->dispense(*this); }
    int getBalance() const { return balance; }
    void setBalance(int b) { balance = b; }
};

class IdleState : public VendingMachineState {
    void insertCoin(VendingMachine& vm) override;
    void selectItem(VendingMachine& vm, const std::string& item) override;
    void dispense(VendingMachine& vm) override;
};

class HasMoneyState : public VendingMachineState {
    void insertCoin(VendingMachine& vm) override;
    void selectItem(VendingMachine& vm, const std::string& item) override;
    void dispense(VendingMachine& vm) override;
};

class DispensingState : public VendingMachineState {
    void insertCoin(VendingMachine& vm) override;
    void selectItem(VendingMachine& vm, const std::string& item) override;
    void dispense(VendingMachine& vm) override;
};

// --- Implementations ---
VendingMachine::VendingMachine() : state(std::make_unique<IdleState>()) {}
void VendingMachine::setState(std::unique_ptr<VendingMachineState> s) { state = std::move(s); }

void IdleState::insertCoin(VendingMachine& vm) {
    std::cout << "  Coin inserted\n"; vm.setBalance(5);
    vm.setState(std::make_unique<HasMoneyState>());
}
void IdleState::selectItem(VendingMachine&, const std::string&) { std::cout << "  Insert coin first\n"; }
void IdleState::dispense(VendingMachine&) { std::cout << "  Insert coin first\n"; }

void HasMoneyState::selectItem(VendingMachine& vm, const std::string& item) {
    std::cout << "  Selected " << item << "\n";
    if (vm.getBalance() >= 5) vm.setState(std::make_unique<DispensingState>());
}
void HasMoneyState::insertCoin(VendingMachine& vm) { std::cout << "  Already has \$" << vm.getBalance() << "\n"; }
void HasMoneyState::dispense(VendingMachine&) { std::cout << "  Select item first\n"; }

void DispensingState::dispense(VendingMachine& vm) {
    std::cout << "  Dispensing... Enjoy!\n";
    vm.setBalance(0);
    vm.setState(std::make_unique<IdleState>());
}
void DispensingState::insertCoin(VendingMachine&) { std::cout << "  Dispensing\n"; }
void DispensingState::selectItem(VendingMachine&, const std::string&) { std::cout << "  Dispensing\n"; }

int main() {
    VendingMachine vm;
    vm.insertCoin();           // Idle -> HasMoney
    vm.selectItem("Coke");     // HasMoney -> Dispensing
    vm.dispense();             // Dispensing -> Idle
    vm.dispense();             // Idle -> "Insert coin first"
    return 0;
}
<!-- @endtabs -->

## State vs Strategy

| | State | Strategy |
|---|---|---|
| **Purpose** | Object behaves differently based on its internal state | Client picks an algorithm |
| **Who changes** | Context transitions automatically | Client chooses explicitly |
| **States share** | They know about each other (transitions) | They're independent |
| **When to use** | Finite state machine (order, vending machine, elevator) | Plugin algorithms (pricing, split, ranking) |

## Where State Appears in LLD Problems

| Problem | Context | States |
|---|---|---|
| **Vending Machine** (#7) | VendingMachine | Idle, HasMoney, Dispensing, SoldOut |
| **Elevator** (#3) | Elevator | Idle, Moving, DoorOpen, Overloaded, Maintenance |
| **Order Management** (#68) | Order | Created, Paid, Processing, Shipped, Delivered, Cancelled |
| **ATM** (#13) | ATMSession | Idle, CardInserted, PinVerified, Transaction, Ejecting |
| **Parking Lot** (#1) | EntryGate | Available, Occupied, Reserved, OutOfService |
| **Chess** (#14) | Game | WhiteTurn, BlackTurn, Check, Checkmate, Draw |

## Common Interview Traps

| Trap | Why | Fix |
|---|---|---|
| Giant \`if/else\` or \`switch\` on state | Hard to extend, easy to miss a transition | Extract each state into its own class |
| Forgetting to define all transitions | Some states have invalid transitions that silently do nothing | Every method in every state should handle its transition explicitly (even if it's a no-op) |
| State classes holding context references | Circular dependency | Pass context as method parameter, not constructor dependency |
| Too few states | "IDLE" and "BUSY" aren't enough for complex workflows | List all meaningful states from requirements |

## 3-Minute Revision Card

- State = object changes behavior when internal state changes. Each state is a class.
- Context delegates to current state. State transitions are defined inside state methods.
- Eliminates if-else chains on state enums. Adding a new state = one new class, no existing code changed.
- LLD: vending machine, elevator, order state machine, ATM, parking lot gate
- "State is Strategy that changes itself."`;
