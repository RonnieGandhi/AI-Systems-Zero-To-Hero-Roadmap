import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Liskov Substitution Principle (LSP)";
export const summary = "The Liskov Substitution Principle says a subtype must work anywhere its base type is expected, without the caller noticing a difference or breaking a promise the base type made. Reach for it whenever you design an inheritance hierarchy or an interface with several implementations, and treat a subtype that throws UnsupportedOperationException as the warning sign.";

export const content: ProblemContent = {
  slug: "liskovsubstitution",
  title: "Liskov Substitution Principle (LSP)",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "Core Idea",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Subtypes must be substitutable for their base type without altering the correctness of the program. Code written against the base type has to keep working when it is handed any subtype, so a subtype may add behavior but it may not break a promise that the base type makes.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Suppose a <code>Vehicle</code> base class declares <code>refuel()</code>. An <code>ElectricScooter</code> inherits it but has no tank, so its only options are to do nothing or to throw. Any caller that loops over vehicles and refuels each one now crashes or silently skips the scooter, which is exactly the surprise the principle forbids.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "LSP Rules for Interviews",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A subtype keeps its promise to callers when it follows four rules. Each one has a typical way of being broken.</p>
          <ContentTable
            headers={[ "Rule", "Meaning", "Violation Example" ]}
            rows={[
            {
              "Rule": "**Preconditions cannot be stronger**",
              "Meaning": "Child method accepts narrower input than parent",
              "Violation Example": "Parent accepts any ID, child only accepts UUID format"
            },
            {
              "Rule": "**Postconditions cannot be weaker**",
              "Meaning": "Child returns weaker guarantee than parent",
              "Violation Example": "Parent returns non-null, child returns null"
            },
            {
              "Rule": "**Exceptions cannot be broader**",
              "Meaning": "Child throws exception types the parent does not declare",
              "Violation Example": "Parent throws IOException, child throws Exception"
            },
            {
              "Rule": "**Invariants must be preserved**",
              "Meaning": "Base class constraints hold in subtype",
              "Violation Example": "Base ensures `speed >= 0`, child returns negative speed"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Interview Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Four habits keep an interview design on the safe side of the principle.</p>
          <ol>
            <li>Start with capability interfaces and avoid deep inheritance.</li>
            <li>Never throw <code>UnsupportedOperationException</code> in a subtype, because it is the clearest sign of an LSP violation.</li>
            <li>Prefer composition, so a <code>Car</code> has an <code>Engine</code> instead of extending <code>Vehicle</code> with no-op methods.</li>
            <li>When an is-a relationship breaks an assumption of the base type, extract focused interfaces.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where This Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Each of these problems passes objects of several subtypes to code that was written against one base type. The table names the contract of that base type and says why substitution holds in the Java blueprint. The last row shows a place where it strains.</p>
          <ContentTable
            headers={[ "Problem", "Base Type and Its Contract", "Why Substitution Holds" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link>,
              "Base Type and Its Contract": "`Vehicle` exposes only `getLicensePlate()` and `getType()`. `Payment` declares `process()`, which reports whether the payment succeeded",
              "Why Substitution Holds": "`Motorcycle`, `Car` and `Truck` add nothing and break nothing, and an operation like `refuel()` is left out of `Vehicle` because not every vehicle could honor it. `CashPayment`, `CardPayment` and `UPIPayment` all honor `process()`, so checkout calls it without asking which one it holds"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link>,
              "Base Type and Its Contract": "`Piece` declares one method, `isValidMove(targetRow, targetCol, grid)`",
              "Why Substitution Holds": "`Rook`, `Bishop`, `Knight` and `King` each implement it, and the game calls it on any piece when it validates a move and when it scans for an attacker of the king, without testing the piece type. Adding something like `castle()` to `Piece` would force `Bishop` and `Knight` to implement an operation that means nothing to them"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">File System (Unix-like)</Link>,
              "Base Type and Its Contract": "`FileSystemNode` declares `isDirectory()` and `getSize()` only",
              "Why Substitution Holds": "Both make sense for a `File` and for a `Directory`, so `Directory.getSize()` sums its children by calling `getSize()` on each without asking what kind of node it is. `read()` and `write()` exist only on `File`, and `addChild` and `getChildren` only on `Directory`, so no node has to fake an operation it cannot do"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/26-coffee-machine" className="content-internal-link">Coffee Machine</Link>,
              "Base Type and Its Contract": "`Beverage` declares `getCost()` and `getDescription()`",
              "Why Substitution Holds": "`Espresso`, `Americano` and every decorator (`MilkDecorator`, `SugarDecorator` and `SyrupDecorator`) honor both, and a decorator always returns the wrapped drink's value plus its own. A plain drink and a heavily customized one can therefore go to the same code"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link>,
              "Base Type and Its Contract": "`ExpenseSplitStrategy` declares `calculateAndValidate(List<Split> splits, double totalAmount)`",
              "Why Substitution Holds": "Mostly it does, but `PercentSplitStrategy` throws if any element is not a `PercentSplit`. That is a stronger precondition than the interface states, so the caller must pair each strategy with the right split type, which is the first rule in the table above"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "The Fix",
      icon: "💻",
      content: (
        <>
        <div className="stack-md">
          <p>Split capabilities into focused interfaces. In the code below the fixed scooter implements <code>Rechargeable</code> instead of inheriting a no-op <code>refuel()</code>, and <code>GarageService</code> works with anything that is <code>Startable</code>. Splitting a wide contract into small ones is also the idea behind the <Link prefetch={false} href="/machine-coding/design-patterns/interfacesegregation" className="content-internal-link">Interface Segregation Principle</Link>.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A vehicle model where every type can be used wherever its contract is
// expected, shown first as a violation and then as a fix.
//
// WHERE THE PRINCIPLE FITS IN:
// The bad design has ElectricScooter extend Vehicle and throw from refuel(),
// so a Scooter cannot stand in for a Vehicle. The fix splits the contract into
// Startable, Refuelable and Rechargeable. PetrolCar and ElectricScooterFixed
// implement only what they really do, so GarageService can take any Startable
// without a surprise exception.
// ────────────────────────────────────────────────────────────────────────────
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
        // refuel or charge is not assumed, it is checked by capability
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
        garage.service(scooter);  // charges, no crash
    }
}`
              }
            ]}
          />
        </div>
        </>
      ),
    }
  ],
};
