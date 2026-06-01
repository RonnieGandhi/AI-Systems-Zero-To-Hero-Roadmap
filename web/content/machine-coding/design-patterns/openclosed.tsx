import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Open Closed Principle (OCP)";
export const summary = "Walkthrough of the Open Closed Principle (OCP) design pattern.";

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
          <p>Software entities should be open for extension, closed for modification.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation (Closed for Extension)",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Every new payment type requires modifying the <code>processPayment</code> switch in <code>PaymentProcessor</code>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How to Show This in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ol>
            <li>Interviewer says "add NetBanking payment."</li>
            <li>Naive: "I'll add a case in the switch."</li>
            <li>Better: "With OCP, I already have a stable <code>PaymentHandler</code> interface. I add one new class <code>NetBankingPaymentHandler</code>, implement <code>process()</code>, and register it in the router."</li>
            <li>Say: "Zero existing code modified. Just one new file added."</li>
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
          <ContentTable
            headers={[ "Problem", "Extension Point", "Pattern to Use" ]}
            rows={[
            {
              "Problem": "**Parking Lot** (#1)",
              "Extension Point": "Add new pricing strategy (weekend surcharge, seasonal)",
              "Pattern to Use": "Strategy (or a new PricingStrategy impl)"
            },
            {
              "Problem": "**Splitwise** (#5)",
              "Extension Point": "Add new split type (ratio, adjustment)",
              "Pattern to Use": "Strategy"
            },
            {
              "Problem": "**Vending Machine** (#7)",
              "Extension Point": "Add new payment method (coins, card, UPI)",
              "Pattern to Use": "Strategy"
            },
            {
              "Problem": "**Notification Service** (#18)",
              "Extension Point": "Add new channel (SMS, push, email)",
              "Pattern to Use": "Strategy / Observer"
            },
            {
              "Problem": "**Elevator** (#3)",
              "Extension Point": "Add new scheduling algorithm (FCFS, SCAN, shortest seek)",
              "Pattern to Use": "Strategy"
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
            <li>Locate variation points — "what new thing could they ask me to add?"</li>
            <li>Model as interface / abstract class with stable contract</li>
            <li>Keep the resolver/registry simple (map lookup)</li>
            <li>Show ONE extension path as proof — "adding a new type is one new class + one line registration"</li>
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
          <p>Define a stable <code>PaymentHandler</code> interface. Each payment type is a new class implementing it. <code>PaymentRouter</code> resolves by type — no switch statement.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A payment processing system allowing new payment gateways to be added
// without modifying existing checkout code.
//
// WHERE THE PRINCIPLE FITS IN:
// The system defines a PaymentGateway interface that is open for extension
// via StripePayment or PayPalPayment, but closed for modification in the
// client PaymentService.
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
        // Register — one line per handler
        handlers.put("CARD", new CardPaymentHandler());
        handlers.put("UPI", new UPIPaymentHandler());
        handlers.put("WALLET", new WalletPaymentHandler());
    }

    public PaymentHandler getHandler(String type) {
        PaymentHandler handler = handlers.get(type.toUpperCase());
        if (handler == null) throw new IllegalArgumentException("Unknown payment type: " + type);
        return handler;
    }

    // To add NetBanking: no existing class modified.
    // Add NetBankingPaymentHandler implements PaymentHandler
    // Register: handlers.put("NETBANKING", new NetBankingPaymentHandler())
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
