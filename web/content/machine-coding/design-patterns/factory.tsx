import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Factory Pattern";
export const summary = "Walkthrough of the Factory Pattern design pattern.";

export const content: ProblemContent = {
  slug: "factory",
  title: "Factory Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Object creation logic scattered across client code means every new type requires editing multiple call sites. Factory centralizes creation, giving you one place to change when types change.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Naive (Without Factory) — DON'T",
      icon: "✦",
      content: (
        <div className="stack-md">
          <pre className="p-4 rounded bg-[#0c1017] text-[#e2e8f0] overflow-x-auto my-4 font-mono text-sm leading-relaxed">
            <code>{`if (type.equals("CAR")) spot = new CarSpot();
else if (type.equals("BIKE")) spot = new BikeSpot();
else if (type.equals("TRUCK")) spot = new TruckSpot();`}</code>
          </pre>
          <p>Every <code>if-else</code> chain repeated wherever spots are needed.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Simple Factory vs Factory Method",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Aspect", "Simple Factory", "Factory Method" ]}
            rows={[
            {
              "Aspect": "**Structure**",
              "Simple Factory": "One factory class with a switch/registry",
              "Factory Method": "Abstract creator with subclass per product"
            },
            {
              "Aspect": "**When to use**",
              "Simple Factory": "Few product types, stable creation",
              "Factory Method": "Creation varies per product type"
            },
            {
              "Aspect": "**Extension**",
              "Simple Factory": "Add to the switch/registry",
              "Factory Method": "Add a new Creator subclass"
            },
            {
              "Aspect": "**Interview fit**",
              "Simple Factory": "90% of LLD problems",
              "Factory Method": "Use when different types need different setup"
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
              "Trap": "Factory returns `null` on unknown type",
              "Why": "Client forgets null check → NPE",
              "Fix": "Throw explicit exception or return Optional"
            },
            {
              "Trap": "Factory depends on concrete types",
              "Why": "Violates DIP — factory knows all types",
              "Fix": "Registry-based factory avoids switch"
            },
            {
              "Trap": "Factory does too much",
              "Why": "Mixes validation, creation, and caching",
              "Fix": "Factory should only create. Keep it thin."
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Factory Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Product", "Factory" ]}
            rows={[
            {
              "Problem": "**Parking Lot** (#1)",
              "Product": "ParkingSpot",
              "Factory": "`ParkingSpotFactory.createSpot(type, id)`"
            },
            {
              "Problem": "**Chess** (#9)",
              "Product": "ChessPiece",
              "Factory": "`ChessPieceFactory.createPiece(type, color)`"
            },
            {
              "Problem": "**Vending Machine** (#7)",
              "Product": "Product / Payment",
              "Factory": "`ProductFactory`, `PaymentHandlerFactory`"
            },
            {
              "Problem": "**Elevator** (#3)",
              "Product": "Command",
              "Factory": "`CommandFactory.create(type, params)`"
            },
            {
              "Problem": "**Splitwise** (#5)",
              "Product": "Split Strategy",
              "Factory": "`SplitStrategyFactory.create(type, amounts)`"
            },
            {
              "Problem": "**Notification** (#18)",
              "Product": "Channel",
              "Factory": "`NotificationChannelFactory.create(channelType)`"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "With Factory — DO",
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
// A notifications delivery framework routing alerts via Email, SMS, or Push
// channels.
//
// WHERE THE PATTERN FITS IN:
// NotificationFactory acts as the Creator. EmailNotificationFactory and
// SMSNotificationFactory represent Concrete Creators overriding the factory
// method to return matching product subclasses.
// ────────────────────────────────────────────────────────────────────────────
// --- Products ---
interface ParkingSpot {
    String getId();
    double getHourlyRate();
}

class CarSpot implements ParkingSpot {
    private final String id;
    public CarSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 20.0; }
}

class BikeSpot implements ParkingSpot {
    private final String id;
    public BikeSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 10.0; }
}

class TruckSpot implements ParkingSpot {
    private final String id;
    public TruckSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 40.0; }
}

// --- Factory (centralized creation) ---
enum SpotType { CAR, BIKE, TRUCK }

class ParkingSpotFactory {
    public static ParkingSpot createSpot(SpotType type, String id) {
        return switch (type) {
            case CAR -> new CarSpot(id);
            case BIKE -> new BikeSpot(id);
            case TRUCK -> new TruckSpot(id);
        };
    }
}

// --- Client code ---
public class Main {
    public static void main(String[] args) {
        ParkingSpot carSpot = ParkingSpotFactory.createSpot(SpotType.CAR, "A1");
        ParkingSpot bikeSpot = ParkingSpotFactory.createSpot(SpotType.BIKE, "B2");

        System.out.println("Car spot: " + carSpot.getId() + " Rate: " + carSpot.getHourlyRate());
        System.out.println("Bike spot: " + bikeSpot.getId() + " Rate: " + bikeSpot.getHourlyRate());
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: PLUGGABLE LOGGER FACTORY ──────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A pluggable logger factory outputting logs to console or system files.
//
// WHERE THE PATTERN FITS IN:
// LoggerFactory is the Creator declaring createLogger(). ConsoleLoggerFactory
// acts as the Concrete Creator returning a ConsoleLogger product.
// ────────────────────────────────────────────────────────────────────────────
interface Logger { void log(String msg); }

abstract class LoggerFactory {
    public abstract Logger createLogger();
    public void logMessage(String msg) {
        Logger logger = createLogger();
        logger.log(msg);
    }
}

class ConsoleLogger implements Logger {
    public void log(String msg) { System.out.println("Console: " + msg); }
}
class ConsoleLoggerFactory extends LoggerFactory {
    public Logger createLogger() { return new ConsoleLogger(); }
}

public class Main {
    public static void main(String[] args) {
        LoggerFactory factory = new ConsoleLoggerFactory();
        factory.logMessage("Hello from Factory Method!");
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
