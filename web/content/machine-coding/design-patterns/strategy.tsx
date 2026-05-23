import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Strategy Pattern";
export const summary = "Walkthrough of the Strategy Pattern design pattern.";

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
          <p>You have a family of interchangeable algorithms. The client should be able to pick one at runtime without modifying the calling code.</p>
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
// A check-out cart selecting pricing deductions (flat, percentage, or
// seasonal discounts) at checkout.
//
// WHERE THE STRATEGY FITS IN:
// DiscountStrategy is the Strategy interface. FlatDiscount and
// PercentageDiscount represent Concrete Strategies. CheckoutCart is the
// Context.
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
        System.out.println("Daily 30h: " + new ParkingFeeCalculator(new DailyPricing()).calculate(10, 30)); // 240.0
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ROUTE NAVIGATION STRATEGY ─────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A GPS navigation application selecting optimal routing based on
// transportation mode.
//
// WHERE THE STRATEGY FITS IN:
// RouteStrategy is the Strategy interface. WalkingStrategy and
// DrivingStrategy act as Concrete Strategies. Navigator is the Context.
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
    },
    {
      type: "additional-considerations",
      title: "Strategy in LLD Problems",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Strategy Interface", "Strategies" ]}
            rows={[
            {
              "Problem": "**Splitwise** (#5)",
              "Strategy Interface": "`SplitStrategy`",
              "Strategies": "`EqualSplit`, `PercentSplit`, `ExactSplit`, `RatioSplit`"
            },
            {
              "Problem": "**Parking Lot** (#1)",
              "Strategy Interface": "`PricingStrategy`",
              "Strategies": "`HourlyPricing`, `DailyPricing`, `WeekendSurcharge`, `SeasonalPricing`"
            },
            {
              "Problem": "**Payment** (#16)",
              "Strategy Interface": "`PaymentMethod`",
              "Strategies": "`CreditCard`, `UPI`, `Wallet`, `NetBanking`"
            },
            {
              "Problem": "**Notification** (#18)",
              "Strategy Interface": "`NotificationChannel`",
              "Strategies": "`EmailChannel`, `SMSChannel`, `PushChannel`"
            },
            {
              "Problem": "**Cache** (#31)",
              "Strategy Interface": "`EvictionPolicy`",
              "Strategies": "`LRUPolicy`, `LFUPolicy`, `TTLPolicy`"
            },
            {
              "Problem": "**Search** (#25)",
              "Strategy Interface": "`RankingStrategy`",
              "Strategies": "`RelevanceRanking`, `DateRanking`, `PopularityRanking`"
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
          <p>"As you can see, adding a new pricing strategy means one new class implementing <code>PricingStrategy</code>. The <code>ParkingFeeCalculator</code> never changes. The factory registers the new strategy. OCP preserved, testable in isolation."</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Strategy vs State",
      icon: "⚖",
      content: (
        <div className="stack-md">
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
    }
  ],
};
