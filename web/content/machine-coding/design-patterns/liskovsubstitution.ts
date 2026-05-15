export const title = "Liskov Substitution Principle (LSP)";
export const summary = "| | |";
export const content = `# Liskov Substitution Principle (LSP)

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — matters when inheritance hierarchies are deep |
| **Appears in** | Parking Lot (vehicle hierarchy), Chess (piece hierarchy), Vending Machine (item types), File System, Ecommerce (product categories) |

## Core Idea

Subtypes must be substitutable for their base type without altering the correctness of the program.

## Why It Matters in Interviews

Inheritance is common in LLD models — Vehicle → Car/Bike, ChessPiece → Pawn/King, FileSystemNode → File/Directory. LSP violations cause subtle runtime bugs: \`ElectricCar\` extends \`Car\`, but calling \`refuel()\` throws. The interviewer will notice. The fix: prefer capability interfaces (\`Refuelable\`, \`Rechargeable\`) over deep inheritance that forces no-op methods.

## The Violation

A \`Vehicle\` base class assumes \`refuel()\`. \`ElectricScooter\` inherits it but cannot satisfy the contract.

## The Fix

Split capabilities into focused interfaces. \`ElectricScooter\` implements \`Rechargeable\` instead of forcing a no-op \`refuel()\`.

<!-- @tabs -->
// @java
// --- Bad: LSP violation ---
abstract class Vehicle {
    abstract void start();
    abstract void refuel();  // Violation: not all vehicles refuel
}

class ElectricScooter extends Vehicle {
    void start() { System.out.println("  Scooter started silently"); }
    void refuel() { throw new UnsupportedOperationException("Scooters don't refuel"); }
    // ^ LSP violation: caller can't substitute Scooter where Vehicle is expected
}

// --- Good: LSP-safe design with capability interfaces ---
interface Startable { void start(); }
interface Refuelable { void refuel(); }
interface Rechargeable { void charge(); }

class PetrolCar implements Startable, Refuelable {
    public void start() { System.out.println("  [Car] Engine started"); }
    public void refuel() { System.out.println("  [Car] Tank filled"); }
}

class ElectricScooterFixed implements Startable, Rechargeable {
    public void start() { System.out.println("  [Scooter] Motor engaged silently"); }
    public void charge() { System.out.println("  [Scooter] Battery charging at 50kW"); }
}

// --- Client that works with any Startable ---
class GarageService {
    public void service(Startable vehicle) {
        System.out.println("  Starting service...");
        vehicle.start();
        // refuel/charge is not assumed — it's checked by capability
        if (vehicle instanceof Refuelable r) {
            r.refuel();
        } else if (vehicle instanceof Rechargeable c) {
            c.charge();
        }
        System.out.println("  Service complete");
    }
}

public class Main {
    public static void main(String[] args) {
        GarageService garage = new GarageService();

        Startable car = new PetrolCar();
        Startable scooter = new ElectricScooterFixed();

        garage.service(car);      // refuels
        garage.service(scooter);  // charges — no crash!
    }
}
// @python
from abc import ABC, abstractmethod

# --- Bad: LSP violation ---
class Vehicle(ABC):
    @abstractmethod
    def start(self): pass
    @abstractmethod
    def refuel(self): pass   # Violation

class ElectricScooter(Vehicle):
    def start(self): print("  Scooter started silently")
    def refuel(self): raise NotImplementedError("Scooters don't refuel")

# --- Good: LSP-safe with capability protocols ---
from typing import Protocol

class Startable(Protocol):
    def start(self): ...

class Refuelable(Protocol):
    def refuel(self): ...

class Rechargeable(Protocol):
    def charge(self): ...

class PetrolCar:
    def start(self): print("  [Car] Engine started")
    def refuel(self): print("  [Car] Tank filled")

class ElectricScooterFixed:
    def start(self): print("  [Scooter] Motor engaged silently")
    def charge(self): print("  [Scooter] Battery charging at 50kW")

class GarageService:
    def service(self, vehicle: Startable):
        print("  Starting service...")
        vehicle.start()
        if hasattr(vehicle, 'refuel'):
            vehicle.refuel()
        elif hasattr(vehicle, 'charge'):
            vehicle.charge()
        print("  Service complete")

if __name__ == "__main__":
    garage = GarageService()
    garage.service(PetrolCar())
    garage.service(ElectricScooterFixed())
// @c++
#include <iostream>
#include <memory>

// --- Good: capability interfaces ---
class Startable { public: virtual void start() = 0; virtual ~Startable() = default; };
class Refuelable { public: virtual void refuel() = 0; virtual ~Refuelable() = default; };
class Rechargeable { public: virtual void charge() = 0; virtual ~Rechargeable() = default; };

class PetrolCar : public Startable, public Refuelable {
public:
    void start() override { std::cout << "  [Car] Engine started\n"; }
    void refuel() override { std::cout << "  [Car] Tank filled\n"; }
};

class ElectricScooterFixed : public Startable, public Rechargeable {
public:
    void start() override { std::cout << "  [Scooter] Motor engaged silently\n"; }
    void charge() override { std::cout << "  [Scooter] Battery charging at 50kW\n"; }
};

class GarageService {
public:
    void service(Startable& vehicle) {
        std::cout << "  Starting service...\n";
        vehicle.start();
        auto* r = dynamic_cast<Refuelable*>(&vehicle);
        if (r) { r->refuel(); }
        auto* c = dynamic_cast<Rechargeable*>(&vehicle);
        if (c) { c->charge(); }
        std::cout << "  Service complete\n";
    }
};

int main() {
    GarageService garage;
    PetrolCar car;
    ElectricScooterFixed scooter;
    garage.service(car);
    garage.service(scooter);
    return 0;
}
<!-- @endtabs -->

## LSP Rules for Interviews

| Rule | Meaning | Violation Example |
|---|---|---|
| **Preconditions cannot be stronger** | Child method accepts narrower input than parent | Parent accepts any ID, child only accepts UUID format |
| **Postconditions cannot be weaker** | Child returns weaker guarantee than parent | Parent returns non-null, child returns null |
| **Exceptions cannot be broader** | Child throws more exception types | Parent throws IOException, child throws Exception |
| **Invariants must be preserved** | Base class constraints hold in subtype | Base ensures \`speed >= 0\`, child returns negative speed |

## Interview Checklist

1. Start with capability interfaces (not deep inheritance)
2. Never throw \`UnsupportedOperationException\` in a subtype — that's the #1 LSP signal
3. Prefer composition: \`Car has-an Engine\` instead of \`Car extends Vehicle\` with no-op methods
4. If you see "is-a" that breaks a base assumption, extract focused interfaces

## Where This Appears in LLD Problems

| Problem | Avoid This | Do This Instead |
|---|---|---|
| **Parking Lot** (#1) | \`Vehicle\` with \`refuel()\` — e-scooter can't | \`Startable\`, \`Refuelable\`, \`Rechargeable\` |
| **Chess** (#9) | \`ChessPiece\` with \`enPassant()\` — king can't | \`Promotable\`, \`EnPassantCapable\` interfaces |
| **Vending Machine** (#7) | \`Item\` with \`cook()\` — cold drinks can't | \`Cookable\`, \`Refrigeratable\` capability interfaces |
| **File System** (#20) | \`FileSystemNode\` with \`read()\` — directory can't | \`Readable\` for files, \`Listable\` for directories |

## 3-Minute Revision Card

- LSP: subtype must be usable anywhere parent is, without behavior change
- Red flag: \`throw new UnsupportedOperationException()\` in a subtype
- Fix: capability interfaces instead of deep inheritance
- Prefer composition: "has-a" is safer than "is-a" when contracts diverge
- \`instanceof\` or \`dynamic_cast\` for runtime capability checks is acceptable`;
