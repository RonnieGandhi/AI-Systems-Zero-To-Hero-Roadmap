import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Factory Pattern";
export const summary = "A factory centralizes object creation behind one method, so callers ask for a type by name or enum and receive a product that implements a common interface. Reach for it when the concrete class depends on input such as a payment type, channel or strategy, and you do not want the same if-else chain repeated at every call site.";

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
      title: "The Naive Approach Without a Factory",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Without a factory, the code that needs a product decides which class to build. The snippet below shows what that looks like for parking spots, and it is the shape you should avoid.</p>
          <pre className="p-4 rounded bg-[#0c1017] text-[#e2e8f0] overflow-x-auto my-4 font-mono text-sm leading-relaxed">
            <code className="language-java">{`if (type.equals("CAR")) spot = new CarSpot();
else if (type.equals("BIKE")) spot = new BikeSpot();
else if (type.equals("TRUCK")) spot = new TruckSpot();`}</code>
          </pre>
          <p>Every call site that needs a spot repeats this <code>if-else</code> chain, so adding a new vehicle type means finding and editing all of them.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Simple Factory vs Factory Method",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Two forms of the pattern come up in interviews. A simple factory is one class with a creation method, and a factory method pushes creation into subclasses of an abstract creator. The table shows when each one fits.</p>
          <ContentTable
            headers={[ "Aspect", "Simple Factory", "Factory Method" ]}
            rows={[
            {
              "Aspect": "**Structure**",
              "Simple Factory": "One factory class with a switch or registry",
              "Factory Method": "Abstract creator with subclass per product"
            },
            {
              "Aspect": "**When to use**",
              "Simple Factory": "Few product types, stable creation",
              "Factory Method": "Creation varies per product type"
            },
            {
              "Aspect": "**Extension**",
              "Simple Factory": "Add to the switch or registry",
              "Factory Method": "Add a new Creator subclass"
            },
            {
              "Aspect": "**Interview fit**",
              "Simple Factory": "Enough for most LLD problems",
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
          <p>Interviewers look for three mistakes in a factory. Each row names the mistake, why it hurts, and the usual fix.</p>
          <ContentTable
            headers={[ "Trap", "Why", "Fix" ]}
            rows={[
            {
              "Trap": "Factory returns `null` on unknown type",
              "Why": "The client forgets the null check and hits a `NullPointerException` far from the cause",
              "Fix": "Throw an explicit exception or return an `Optional`"
            },
            {
              "Trap": "Factory is a growing `switch`",
              "Why": <>Every new product means editing the factory, which breaks the <Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle</Link></>,
              "Fix": "Use a registry map of creators so a new type is one new entry"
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
          <p>These problems really contain a factory class in their Java blueprint. The table names the product interface the factory returns and the exact factory method, so you can compare each one with the examples below.</p>
          <ContentTable
            headers={[ "Problem", "Product", "Factory" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link>,
              "Product": "`Payment`, built as `CashPayment`, `CardPayment` or `UPIPayment`",
              "Factory": "`PaymentFactory.createPayment(type, amount)`, a `switch` over `PaymentType`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner (Jira-lite)</Link>,
              "Product": "`Task`, built as `BugTask` or `FeatureTask`",
              "Factory": "`TaskFactory.createTask(type, id, title, storyPoints)`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/108-hit-counter" className="content-internal-link">Hit Counter</Link>,
              "Product": "`HitCounter`, built as `QueueHitCounter` or `BucketHitCounter`",
              "Factory": "`HitCounterFactory.create(strategy, windowSeconds, clock)`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link>,
              "Product": "`ExpenseSplitStrategy` for equal, exact or percent splits",
              "Factory": "`ExpenseSplitStrategyFactory.getStrategy(type)`, a registry map keyed by `SplitType`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link>,
              "Product": "`NotificationChannel`, as `SMSChannel`, `EmailChannel` or `PushChannel`",
              "Factory": "`ChannelFactory.getChannel(type)`, a registry map keyed by `ChannelType`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/57-email-client" className="content-internal-link">Email Client</Link>,
              "Product": "`FilterStrategy` for sender and subject filters",
              "Factory": "`FilterStrategyFactory.createSenderFilter(pattern)` and `createSubjectFilter(keyword)`"
            }
            ]}
          />
          <p>Every row is a simple factory, meaning one class with a static creation method. None of these problems needs the factory method form, where each product has its own creator subclass.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "With a Factory",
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
// A parking lot that creates a spot of the right kind (car, bike or truck) from
// a type value, each with its own hourly rate.
//
// WHERE THE PATTERN FITS IN:
// ParkingSpotFactory is a simple (static) factory. Its createSpot() method
// switches on SpotType and returns a CarSpot, BikeSpot or TruckSpot as the
// ParkingSpot product, so the caller never uses new on a concrete spot class.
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
// A pluggable logger factory, shown with a console logger. A file logger would
// be one more Concrete Creator.
//
// WHERE THE PATTERN FITS IN:
// LoggerFactory is the Creator declaring the factory method createLogger().
// ConsoleLoggerFactory is the Concrete Creator returning a ConsoleLogger, which
// implements the Logger product interface.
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
