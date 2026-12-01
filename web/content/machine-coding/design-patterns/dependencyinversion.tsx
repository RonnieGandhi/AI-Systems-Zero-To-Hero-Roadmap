import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Dependency Inversion Principle (DIP)";
export const summary = "The Dependency Inversion Principle says high-level business logic and low-level details should both depend on an abstraction that the high-level side owns. Reach for it wherever a class talks to a database, payment provider, clock or other changeable collaborator, so the implementation can be swapped or faked in tests.";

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
          <p>High-level modules should not depend on low-level modules. Both should depend on abstractions. The word inversion refers to who owns the abstraction: the high-level module defines the interface it needs, and the low-level class adapts to it, so the source code dependency points up toward the policy instead of down toward the detail.</p>
          <p>In practice this means constructor injection. A class receives its collaborators as interface typed parameters and never calls <code>new</code> on a concrete class that talks to the outside world. The <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link> is the most common way this shows up in LLD problems, because a strategy is an interface that the owning class receives from outside.</p>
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
          <p>Interviewers often probe design flexibility with a swap question, such as "What if we switch from Stripe to Razorpay?" The answer shows whether you applied the principle.</p>
          <p>Without DIP the honest answer is "I would modify <code>BookingService</code> to call Razorpay instead of Stripe", which means editing and retesting the business logic for an infrastructure change. With DIP the answer is "I implement <code>RazorpayPayment implements PaymentPort</code>. The <code>BookingService</code> does not change, and I inject the new implementation at startup."</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Apply DIP in LLD Problems",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Look for any class that depends on something that changes or must be faked in a test, such as time, a rule set or a pluggable policy. The table lists problems that really declare such an abstraction, names the port, and names the classes that implement it. Each class receives the port through its constructor.</p>
          <ContentTable
            headers={[ "Problem", "What's the Port?", "What Implements It?" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link>,
              "What's the Port?": "`EvictionStrategy` used by `InMemoryCache`",
              "What Implements It?": "`LRUEvictionStrategy`, `LFUEvictionStrategy`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/108-hit-counter" className="content-internal-link">Hit Counter</Link>,
              "What's the Port?": "`Clock` used by `QueueHitCounter` and `BucketHitCounter`",
              "What Implements It?": "`SystemClock`, `ManualClock`, `MonotonicClock`"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/106-traffic-signal-controller" className="content-internal-link">Traffic Signal Controller</Link>,
              "What's the Port?": "`Clock` used by `SignalController`",
              "What Implements It?": "`ManualClock`, which the driver advances one second at a time instead of sleeping"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/30-distributed-id-gen" className="content-internal-link">Distributed ID Generator</Link>,
              "What's the Port?": "`ClockProvider` used by `SnowflakeIdStrategy`",
              "What Implements It?": "`SystemClockProvider`, with any fake clock a test passes in"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules Engine</Link>,
              "What's the Port?": "`Rule` evaluated by `RulesEngine`",
              "What Implements It?": "`HighAmountRule`, `LocationAnomalyRule`, `VelocityAnomalyRule`"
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
          <p>Work through these five steps in order when an interviewer asks you to make a design swappable or testable.</p>
          <ol>
            <li>Identify the external dependencies, such as the database, payment provider, APIs, filesystem, clock and notifications.</li>
            <li>Define the boundary interfaces (ports) from the high-level module's perspective.</li>
            <li>Implement each port with a low-level class, which is an <Link prefetch={false} href="/machine-coding/design-patterns/adapter" className="content-internal-link">Adapter</Link> around the real system.</li>
            <li>Wire everything at the composition root, never inside the high-level module.</li>
            <li>Test the high-level logic with fake or mock implementations of the ports.</li>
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
          <p><code>BookingService</code> depends on <code>SeatInventoryPort</code>, <code>PaymentPort</code>, <code>NotificationPort</code>, which are interfaces defined by the high-level module. The low-level implementations for Postgres, Stripe and Twilio implement these ports.</p>
        </div>
        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A ticket booking service that keeps its business logic free of the concrete
// database, payment provider and SMS provider.
//
// WHERE THE PRINCIPLE FITS IN:
// High-level BookingService depends only on the SeatInventoryPort, PaymentPort
// and NotificationPort interfaces. PostgresSeatInventory, StripePaymentGateway
// and TwilioNotificationService implement them and are injected from Main, so
// any of them can be swapped without touching BookingService.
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
