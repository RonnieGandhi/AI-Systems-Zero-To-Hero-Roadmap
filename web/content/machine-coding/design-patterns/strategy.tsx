import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Strategy Pattern";
export const summary = "The Strategy pattern puts each algorithm in its own class behind one interface, so the calling code can pick or swap an algorithm at runtime without changing. Use it when you have a family of interchangeable rules such as pricing, ranking, eviction or routing, and new variants should be one new class.";

export const content: ProblemContent = {
  slug: "strategy",
  title: "Strategy Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have a family of interchangeable algorithms, such as several ways to split a bill or to evict a cache entry. The Strategy pattern gives each one its own class behind a shared interface. The client can then pick one at runtime without modifying the calling code, and a new algorithm is a new class and not a new branch.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Strategy vs State",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Strategy and <Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> share the same shape, an interface with several implementations behind a context. They differ in who chooses the implementation and why.</p>
          <ContentTable
            headers={[ "Aspect", "Strategy", "State" ]}
            rows={[
            {
              "Aspect": "**Purpose**",
              "Strategy": "Choose an algorithm",
              "State": "Change behavior when state changes"
            },
            {
              "Aspect": "**Who changes**",
              "Strategy": "Client (explicitly picks)",
              "State": "Context (internal state transitions)"
            },
            {
              "Aspect": "**Number of implementations**",
              "Strategy": "Many, stable over problem",
              "State": "Few, transition between them"
            },
            {
              "Aspect": "**Example**",
              "Strategy": "Split strategy (equal, percent)",
              "State": "Vending machine (idle, has-money, dispensing)"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Strategy in LLD Problems",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Strategy is the most common pattern in this problem set. These six problems each define a strategy interface and ship at least two real implementations, and the table names the interface and the classes behind it.</p>
          <ContentTable
            headers={[ "Problem", "Strategy Interface", "Strategies" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link>,
              "Strategy Interface": "`ExpenseSplitStrategy`, which validates and computes the shares of one expense",
              "Strategies": "`EqualSplitStrategy`, `ExactSplitStrategy`, `PercentSplitStrategy`, chosen by `ExpenseSplitStrategyFactory` from the `SplitType`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link>,
              "Strategy Interface": "`EvictionStrategy`, which `InMemoryCache` calls through `onAccess`, `onPut`, `onRemove` and `evict`",
              "Strategies": "`LRUEvictionStrategy`, `LFUEvictionStrategy`, passed to the cache constructor"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link>,
              "Strategy Interface": "`RoutingStrategy`, whose `route` picks the channel for a notification",
              "Strategies": "`CostEffectiveRouting`, `PushPreferredRouting`, passed to the service constructor"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/23-cab-sharing" className="content-internal-link">Cab Sharing (Uber-lite)</Link>,
              "Strategy Interface": "`PricingStrategy`, whose `calculateFare` takes distance, demand and available drivers",
              "Strategies": "`StandardPricingStrategy`, `SurgePricingStrategy`, swapped with `setPricingStrategy()`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management System</Link>,
              "Strategy Interface": "`StackingStrategy`, which decides how several coupons combine into one discount",
              "Strategies": "`ExclusiveStackingStrategy`, `AdditiveStackingStrategy`, `BestOnlyStackingStrategy`, passed in at redemption"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/12-library-management" className="content-internal-link">Library Management System</Link>,
              "Strategy Interface": "`PenaltyStrategy`, which prices a late return",
              "Strategies": "`StandardPenaltyStrategy`, `PremiumPenaltyStrategy`"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Present in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A strong closing line sounds like this. "Adding a new pricing strategy means one new class implementing <code>PricingStrategy</code>. The class that calls it, for example a <code>ParkingFeeCalculator</code>, never changes, and the factory registers the new strategy. That keeps the design open for extension and closed for modification, as the <Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle</Link> asks, and each strategy is testable in isolation."</p>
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
// A parking fee calculator whose pricing rule (hourly, daily or weekend
// surcharge) is chosen at runtime.
//
// WHERE THE STRATEGY FITS IN:
// PricingStrategy is the Strategy interface. HourlyPricing, DailyPricing and
// WeekendSurchargePricing are the Concrete Strategies. ParkingFeeCalculator
// is the Context that holds one strategy and delegates to it.
// ────────────────────────────────────────────────────────────────────────────
// --- Strategy interface ---
interface PricingStrategy {
    double calculatePrice(double basePrice, int hours);
}

// --- Concrete strategies ---
class HourlyPricing implements PricingStrategy {
    public double calculatePrice(double basePrice, int hours) {
        return basePrice * hours;
    }
}

class DailyPricing implements PricingStrategy {
    public double calculatePrice(double basePrice, int hours) {
        int days = (int) Math.ceil(hours / 24.0);
        return basePrice * days * 0.8;  // 20% discount
    }
}

class WeekendSurchargePricing implements PricingStrategy {
    private final double surchargeFactor = 1.5;
    public double calculatePrice(double basePrice, int hours) {
        return basePrice * hours * surchargeFactor;
    }
}

// --- Context (uses strategy) ---
class ParkingFeeCalculator {
    private final PricingStrategy strategy;

    public ParkingFeeCalculator(PricingStrategy strategy) {
        this.strategy = strategy;
    }

    public double calculate(double basePrice, int hours) {
        return strategy.calculatePrice(basePrice, hours);
    }
}

public class Main {
    public static void main(String[] args) {
        // Pick strategy at runtime
        ParkingFeeCalculator weekday = new ParkingFeeCalculator(new HourlyPricing());
        ParkingFeeCalculator weekend = new ParkingFeeCalculator(new WeekendSurchargePricing());

        System.out.println("Weekday 5h: " + weekday.calculate(10, 5));   // 50.0
        System.out.println("Weekend 5h: " + weekend.calculate(10, 5));   // 75.0
        System.out.println("Daily 30h: " + new ParkingFeeCalculator(new DailyPricing()).calculate(10, 30)); // 16.0
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ROUTE NAVIGATION STRATEGY ─────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A navigator that builds a route using a walking or driving strategy. The
// strategies only print a message and do not compute a real route.
//
// WHERE THE STRATEGY FITS IN:
// RouteStrategy is the Strategy interface. WalkingStrategy and
// DrivingStrategy are the Concrete Strategies. Navigator is the Context and
// its setStrategy swaps the strategy.
// ────────────────────────────────────────────────────────────────────────────
interface RouteStrategy { void buildRoute(String start, String end); }

class WalkingStrategy implements RouteStrategy {
    public void buildRoute(String s, String e) { System.out.println("Generating walking route from " + s + " to " + e); }
}

class DrivingStrategy implements RouteStrategy {
    public void buildRoute(String s, String e) { System.out.println("Generating driving route from " + s + " to " + e); }
}

class Navigator {
    private RouteStrategy strategy;
    public void setStrategy(RouteStrategy s) { this.strategy = s; }
    public void build(String s, String e) { strategy.buildRoute(s, e); }
}

public class Main {
    public static void main(String[] args) {
        Navigator nav = new Navigator();
        nav.setStrategy(new WalkingStrategy());
        nav.build("Office", "Gym");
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
