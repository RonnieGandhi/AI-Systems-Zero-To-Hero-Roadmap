import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Liskov Substitution Principle (LSP)";
export const summary = "Walkthrough of the Liskov Substitution Principle (LSP) design pattern.";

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
          <p>Subtypes must be substitutable for their base type without altering the correctness of the program.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A <code>Vehicle</code> base class assumes <code>refuel()</code>. <code>ElectricScooter</code> inherits it but cannot satisfy the contract.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "LSP Rules for Interviews",
      icon: "✦",
      content: (
        <div className="stack-md">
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
              "Meaning": "Child throws more exception types",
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
          <ol>
            <li>Start with capability interfaces (not deep inheritance)</li>
            <li>Never throw <code>UnsupportedOperationException</code> in a subtype — that's the #1 LSP signal</li>
            <li>Prefer composition: <code>Car has-an Engine</code> instead of <code>Car extends Vehicle</code> with no-op methods</li>
            <li>If you see "is-a" that breaks a base assumption, extract focused interfaces</li>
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
          <ContentTable
            headers={[ "Problem", "Avoid This", "Do This Instead" ]}
            rows={[
            {
              "Problem": "**Parking Lot** (#1)",
              "Avoid This": "`Vehicle` with `refuel()` — e-scooter can't",
              "Do This Instead": "`Startable`, `Refuelable`, `Rechargeable`"
            },
            {
              "Problem": "**Chess** (#9)",
              "Avoid This": "`ChessPiece` with `enPassant()` — king can't",
              "Do This Instead": "`Promotable`, `EnPassantCapable` interfaces"
            },
            {
              "Problem": "**Vending Machine** (#7)",
              "Avoid This": "`Item` with `cook()` — cold drinks can't",
              "Do This Instead": "`Cookable`, `Refrigeratable` capability interfaces"
            },
            {
              "Problem": "**File System** (#20)",
              "Avoid This": "`FileSystemNode` with `read()` — directory can't",
              "Do This Instead": "`Readable` for files, `Listable` for directories"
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
          <p>Split capabilities into focused interfaces. <code>ElectricScooter</code> implements <code>Rechargeable</code> instead of forcing a no-op <code>refuel()</code>.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// An autonomous vehicle simulator ensuring all subclasses behave safely when
// substituted for parent interfaces.
//
// WHERE THE PRINCIPLE FITS IN:
// The code demonstrates that substituting ElectricCar for Car behaves
// correctly without breaking core interfaces, whereas violations like ToyCar
// throwing exceptions break expectations.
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
