import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Open Closed Principle (OCP)";
export const summary = "The Open Closed Principle says a module should be open for extension and closed for modification, so new behavior arrives as new classes and not as edits to code that already works. Reach for it at every variation point you can name in advance, such as payment types, pricing rules or split types, and put a stable interface in front of each one.";

export const content: ProblemContent = {
  slug: "openclosed",
  title: "Open Closed Principle (OCP)",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "Core Idea",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Software entities should be open for extension and closed for modification. You add behavior by writing a new class against a stable interface, and the code that uses the interface does not change.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation (Closed for Extension)",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Imagine a <code>PaymentProcessor</code> whose <code>processPayment</code> method is one large switch on the payment type. Every new payment type requires modifying that switch, which means re-testing every existing branch and risking a break in a payment type that already worked.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Show This in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A short script shows the principle in under a minute when the interviewer asks for a new payment type.</p>
          <ol>
            <li>Interviewer says "add NetBanking payment."</li>
            <li>Naive: "I'll add a case in the switch."</li>
            <li>Better: "With OCP, I already have a stable <code>PaymentHandler</code> interface. I add one new class <code>NetBankingPaymentHandler</code>, implement <code>process()</code>, and register it in the router."</li>
            <li>Say: "No existing handler changes. I add one new class and one registration line."</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where OCP Applies in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>All five problems below stay open for extension the same way. A stable interface sits in front of the thing that varies, and the code that uses it never changes when a new implementation arrives. This is the <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link>, usually with a small lookup map in front of it.</p>
          <ContentTable
            headers={[ "Problem", "Extension Point", "How the Code Supports It" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link>,
              "Extension Point": "A new way to split an expense, such as by ratio or by adjustment",
              "How the Code Supports It": "`ExpenseSplitStrategy` is implemented by `EqualSplitStrategy`, `ExactSplitStrategy` and `PercentSplitStrategy`, and `ExpenseSplitStrategyFactory` keeps them in a map keyed by `SplitType`. A new type is one new strategy class, one new `SplitType` value and one registration line"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link>,
              "Extension Point": "A new delivery channel beyond SMS, email and push",
              "How the Code Supports It": "`NotificationChannel` is implemented by `SMSChannel`, `EmailChannel` and `PushChannel`, and `ChannelFactory` registers them in a map keyed by `ChannelType`. The sending loop only calls `getChannel(type).send(...)`, so it never learns about a new channel"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/90-discount-engine" className="content-internal-link">Discount Engine</Link>,
              "Extension Point": "A new promotion type",
              "How the Code Supports It": "`DiscountStrategy` is implemented by `PercentageDiscountStrategy`, `FlatDiscountStrategy`, `FreeShippingStrategy` and `BogoStrategy`, held in a `Map<PromotionType, DiscountStrategy>`. The engine looks up a strategy by the promotion's type and does not branch on it"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link>,
              "Extension Point": "A new pricing rule, such as a weekend surcharge or a seasonal rate",
              "How the Code Supports It": "The lot depends on the `PricingStrategy` interface and accepts a new one through `setPricingStrategy`. The blueprint ships only `HourlyPricing`, so any other rule is a new class"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link>,
              "Extension Point": "A new way to choose which cabin answers a call",
              "How the Code Supports It": "`ElevatorController` receives a `DispatchStrategy` in its constructor. The blueprint ships one, `OptimalDispatchStrategy`, which scores every cabin by cost, so another policy is a new class passed in at construction"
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
          <p>Four steps turn the principle into a design you can defend out loud.</p>
          <ol>
            <li>Locate the variation points by asking what new thing the interviewer could ask you to add.</li>
            <li>Model each one as an interface or abstract class with a stable contract.</li>
            <li>Keep the resolver or registry simple, usually a map lookup.</li>
            <li>Show one extension path as proof, for example "adding a new type is one new class and one line of registration".</li>
          </ol>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "The Fix (Plugin-Style Handlers)",
      icon: "💻",
      content: (
        <>
        <div className="stack-md">
          <p>Define a stable <code>PaymentHandler</code> interface. Each payment type is a new class implementing it. <code>PaymentRouter</code> resolves a handler by type from a map, so there is no switch statement.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A payment router that handles card, UPI and wallet payments through one
// interface, so a new payment type needs no change to any existing handler.
//
// WHERE THE PRINCIPLE FITS IN:
// PaymentHandler is the stable interface, closed for modification. The card,
// UPI and wallet handlers are the extensions, open for extension.
// PaymentRouter looks a handler up by type in a map, so it has no switch.
// Adding a type is one new class plus one registration line in the router.
// ────────────────────────────────────────────────────────────────────────────
// --- Stable interface (closed for modification) ---
interface PaymentHandler {
    void process(double amount);
}

// --- Extensions (open for extension) ---
class CardPaymentHandler implements PaymentHandler {
    public void process(double amount) {
        System.out.println("  [Card] Processing " + amount + " via card gateway. Auth: " + (amount > 100 ? "3DS required" : "Normal"));
    }
}

class UPIPaymentHandler implements PaymentHandler {
    public void process(double amount) {
        System.out.println("  [UPI] Processing " + amount + " via UPI. " + (amount > 5000 ? "OTP validation" : "Quick pay"));
    }
}

class WalletPaymentHandler implements PaymentHandler {
    public void process(double amount) {
        System.out.println("  [Wallet] Processing " + amount + " via wallet. Balance check: " + (amount >= 500 ? "OK" : "Low balance fallback"));
    }
}

// --- Resolver (no switch) ---
class PaymentRouter {
    private final java.util.Map<String, PaymentHandler> handlers = new java.util.HashMap<>();

    public PaymentRouter() {
        // Register one line per handler
        handlers.put("CARD", new CardPaymentHandler());
        handlers.put("UPI", new UPIPaymentHandler());
        handlers.put("WALLET", new WalletPaymentHandler());
    }

    public PaymentHandler getHandler(String type) {
        PaymentHandler handler = handlers.get(type.toUpperCase());
        if (handler == null) throw new IllegalArgumentException("Unknown payment type: " + type);
        return handler;
    }

    // To add NetBanking, no existing handler class changes.
    // Add NetBankingPaymentHandler implements PaymentHandler
    // Then add one registration line to the constructor above:
    // handlers.put("NETBANKING", new NetBankingPaymentHandler())
}

// --- Client ---
public class Main {
    public static void main(String[] args) {
        PaymentRouter router = new PaymentRouter();

        for (String type : new String[]{"CARD", "UPI", "WALLET"}) {
            System.out.println("Payment via " + type + ":");
            router.getHandler(type).process(250.0);
        }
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
