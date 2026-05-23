import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Adapter Pattern";
export const summary = "Walkthrough of the Adapter Pattern design pattern.";

export const content: ProblemContent = {
  slug: "adapter",
  title: "Adapter Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have an existing class with an interface that doesn't match what your client expects. You can't modify the existing class. Adapter wraps it with the interface your client needs.</p>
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
// An XML-only analytics dashboard displaying weather forecasts retrieved from
// a third-party JSON API.
//
// WHERE THE PATTERN FITS IN:
// WeatherAdapter is the Adapter. It implements the target client interface
// XmlWeatherReporter and wraps the Adaptee JsonWeatherService.
// ────────────────────────────────────────────────────────────────────────────
// --- Target interface (what the client expects) ---
interface PaymentProcessor {
    boolean pay(String userId, double amount);
    boolean refund(String transactionId);
}

// --- Adaptee (incompatible third-party library) ---
class StripeAPI {
    public String charge(String sourceToken, double amountUSD) {
        System.out.println("  [Stripe] Charge source=" + sourceToken + " amount=" + amountUSD);
        return "txn_" + System.currentTimeMillis();
    }

    public String reverse(String chargeId) {
        System.out.println("  [Stripe] Reverse charge=" + chargeId);
        return chargeId;
    }
}

// --- Adapter ---
class StripeAdapter implements PaymentProcessor {
    private final StripeAPI stripeApi;
    private final String sourceToken;

    public StripeAdapter(StripeAPI stripeApi, String sourceToken) {
        this.stripeApi = stripeApi;
        this.sourceToken = sourceToken;
    }

    public boolean pay(String userId, double amount) {
        String txnId = stripeApi.charge(sourceToken, amount);
        return txnId != null;
    }

    public boolean refund(String transactionId) {
        String result = stripeApi.reverse(transactionId);
        return result != null;
    }
}

// --- Client ---
class CheckoutService {
    private final PaymentProcessor paymentProcessor;

    public CheckoutService(PaymentProcessor paymentProcessor) {
        this.paymentProcessor = paymentProcessor;
    }

    public void checkout(String userId, double amount) {
        if (paymentProcessor.pay(userId, amount)) {
            System.out.println("  Checkout successful for " + userId);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        PaymentProcessor processor = new StripeAdapter(new StripeAPI(), "tok_visa");
        CheckoutService checkout = new CheckoutService(processor);
        checkout.checkout("user-42", 99.99);
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ANALYTICS SDK ADAPTER ──────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A generic tracking pipeline integrating a legacy closed-source analytics
// SDK.
//
// WHERE THE PATTERN FITS IN:
// GoogleAnalyticsAdapter is the Adapter implementing AnalyticsTracker
// (Target) and delegating internally to GoogleAnalyticsSDK (Adaptee).
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface AnalyticsTracker { void trackEvent(String name); }

// Legacy SDK with incompatible interface
class GoogleAnalyticsSDK {
    public void sendEventData(String actionName, Map<String, String> metadata) {
        System.out.println("GA Tracking event: " + actionName);
    }
}

class GoogleAnalyticsAdapter implements AnalyticsTracker {
    private final GoogleAnalyticsSDK sdk;
    public GoogleAnalyticsAdapter(GoogleAnalyticsSDK sdk) { this.sdk = sdk; }
    public void trackEvent(String name) {
        sdk.sendEventData(name, new HashMap<>());
    }
}

public class Main {
    public static void main(String[] args) {
        GoogleAnalyticsSDK gaSdk = new GoogleAnalyticsSDK();
        AnalyticsTracker tracker = new GoogleAnalyticsAdapter(gaSdk);
        tracker.trackEvent("User_Login");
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
      title: "Adapter Variants",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Variant", "How", "When" ]}
            rows={[
            {
              "Variant": "**Class Adapter**",
              "How": "Multiple inheritance (Java: implementing interface while extending adaptee)",
              "When": "When adaptee's interface is fixed and you control the adapter class"
            },
            {
              "Variant": "**Object Adapter**",
              "How": "Composition (adapter holds a reference to adaptee)",
              "When": "More flexible, preferred"
            },
            {
              "Variant": "**Two-Way Adapter**",
              "How": "Adapter works as both target and adaptee",
              "When": "Unusual, rarely needed"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Adapter Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Payment Gateway</strong> (#16): Adapter for Stripe, Razorpay, PayPal — all implement <code>PaymentProcessor</code></li>
            <li><strong>External API integration</strong> in any problem: wrap legacy or third-party interfaces</li>
            <li><strong>DB connection</strong>: Wrap JDBC, Redis, file-system with a <code>DataStore</code> interface</li>
          </ul>
        </div>
      ),
    }
  ],
};
