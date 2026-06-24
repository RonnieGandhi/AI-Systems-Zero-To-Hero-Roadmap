import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Dependency Inversion Principle (DIP)";
export const summary = "Walkthrough of the Dependency Inversion Principle (DIP) design pattern.";

export const content: ProblemContent = {
  slug: "dependencyinversion",
  title: "Dependency Inversion Principle (DIP)",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "Core Idea",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>High-level modules should not depend on low-level modules. Both should depend on abstractions.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p><code>BookingService</code> directly creates a <code>PostgresSeatInventory</code> and <code>StripePaymentGateway</code>. Switching databases or payment providers requires modifying <code>BookingService</code>.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "How This Plays in an Interview",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Interviewer: "What if we switch from Stripe to Razorpay?"</p>
          <ul>
            <li>Without DIP: "Let me modify <code>BookingService</code> to call Razorpay instead of Stripe."</li>
            <li>With DIP: "I implement <code>RazorpayPayment implements PaymentPort</code>. The <code>BookingService</code> doesn't change. I just inject a different implementation at startup."</li>
          </ul>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Apply DIP in LLD Problems",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "What's the Port?", "What Implements It?" ]}
            rows={[
            {
              "Problem": "**Parking Lot (#1)**",
              "What's the Port?": "`PricingStrategy`",
              "What Implements It?": "HourlyPricing, WeekendPricing, SeasonalPricing"
            },
            {
              "Problem": "**Splitwise (#5)**",
              "What's the Port?": "`ExpenseStorage`",
              "What Implements It?": "InMemoryStore, SQLiteStore, CloudSyncStore"
            },
            {
              "Problem": "**Vending Machine (#7)**",
              "What's the Port?": "`PaymentHandler`",
              "What Implements It?": "CoinPayment, CardPayment, UPIPayment"
            },
            {
              "Problem": "**Notification (#18)**",
              "What's the Port?": "`NotificationChannel`",
              "What Implements It?": "EmailChannel, SMSPush, WebSocketPush"
            },
            {
              "Problem": "**Cache (#31)**",
              "What's the Port?": "`EvictionPolicy`",
              "What Implements It?": "LRUEviction, LFUEviction, TTLEviction"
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
            <li>Identify external dependencies (DB, payment, APIs, filesystem, notifications)</li>
            <li>Define boundary interfaces (PORTS) from the HIGH-LEVEL module's perspective</li>
            <li>Implement ADAPTORS as low-level classes</li>
            <li>Wire everything at composition root (never in the high-level module)</li>
            <li>Test high-level logic with fake/mock adaptors</li>
          </ol>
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
          <p><code>BookingService</code> depends on <code>SeatInventoryPort</code>, <code>PaymentPort</code>, <code>NotificationPort</code> — interfaces defined by the high-level module. Low-level implementations (Postgres, Stripe, Twilio) implement these ports.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A user manager service decouples business logic from specific database
// engine classes.
//
// WHERE THE PRINCIPLE FITS IN:
// High-level UserService depends on the Database abstraction interface rather
// than concrete MySQLDatabase or MongoDBDatabase implementations, enabling
// seamless driver swaps.
// ────────────────────────────────────────────────────────────────────────────
// --- High-level module defines the PORTS (abstractions) ---
interface SeatInventoryPort {
    boolean reserve(String seatId, String userId);
    void release(String seatId);
}

interface PaymentPort {
    boolean charge(String userId, double amount);
    void refund(String transactionId);
}

interface NotificationPort {
    void send(String userId, String message);
}

// --- High-level business logic depends ONLY on abstractions ---
class BookingService {
    private final SeatInventoryPort inventory;
    private final PaymentPort payment;
    private final NotificationPort notif;

    public BookingService(SeatInventoryPort inv, PaymentPort pay, NotificationPort notif) {
        this.inventory = inv;
        this.payment = pay;
        this.notif = notif;
    }

    public boolean bookTicket(String userId, String seatId, double price) {
        if (!inventory.reserve(seatId, userId)) {
            System.out.println("  [Booking] Reservation failed: " + seatId);
            return false;
        }
        boolean paid = payment.charge(userId, price);
        if (!paid) {
            inventory.release(seatId);
            System.out.println("  [Booking] Payment failed, released seat");
            return false;
        }
        notif.send(userId, "Booking confirmed for seat " + seatId);
        System.out.println("  [Booking] Success: " + seatId);
        return true;
    }
}

// --- Low-level implementations (injected, not instantiated) ---
class PostgresSeatInventory implements SeatInventoryPort {
    public boolean reserve(String seatId, String userId) {
        System.out.println("  [Postgres] Reserv seat=" + seatId + " user=" + userId);
        return true;
    }
    public void release(String seatId) {
        System.out.println("  [Postgres] Released seat=" + seatId);
    }
}

class StripePaymentGateway implements PaymentPort {
    public boolean charge(String userId, double amount) {
        System.out.println("  [Stripe] Charged " + amount + " for " + userId);
        return true;
    }
    public void refund(String transactionId) {
        System.out.println("  [Stripe] Refunded " + transactionId);
    }
}

class TwilioNotificationService implements NotificationPort {
    public void send(String userId, String message) {
        System.out.println("  [Twilio] SMS to " + userId + ": " + message);
    }
}

// --- Composition root (wire dependencies) ---
public class Main {
    public static void main(String[] args) {
        SeatInventoryPort inv = new PostgresSeatInventory();
        PaymentPort pay = new StripePaymentGateway();
        NotificationPort notif = new TwilioNotificationService();

        BookingService booking = new BookingService(inv, pay, notif);
        booking.bookTicket("user-42", "A12", 250.0);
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
