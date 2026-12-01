import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Single Responsibility Principle (SRP)";
export const summary = "The Single Responsibility Principle says a class should have only one reason to change, so things that change at different rates live in different classes. Use it to split a growing service into small, independently testable parts joined by a thin coordinator.";

export const content: ProblemContent = {
  slug: "singleresponsibility",
  title: "Single Responsibility Principle (SRP)",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "Core Idea",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A class should have only one reason to change. A reason to change is a separate concern that can force an edit, such as a pricing rule, a validation rule or a notification channel. If two unrelated concerns share a class, a change to one risks breaking the other.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Picture a single <code>OrderService</code> that validates, prices, saves and notifies. Any change to pricing, validation or notification logic modifies the same class, so every change risks the other three jobs and the class cannot be tested one concern at a time.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Interview Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>In an interview, walk through these four steps in order and say each one out loud.</p>
          <ol>
            <li>Identify class responsibilities explicitly by asking what can change.</li>
            <li>Extract at change-rate boundaries, because things that change for different reasons belong in different classes.</li>
            <li>Keep orchestration thin. The orchestrator knows who to call and in what order but does no complex work itself.</li>
            <li>Check that every class is now independently testable.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Common Trap",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The common trap is over-splitting too early, which leaves a tangle of tiny classes that each do almost nothing. Start with two or three clear seams and split further only where change pressure is real.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where SRP Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Nearly every LLD problem applies this principle, so these five show it most plainly. In each one a different class owns a different reason to change.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/02-snake-and-ladder" className="content-internal-link">Snake &amp; Ladder</Link> gives each job to its own class. <code>StandardDice</code> only produces rolls, <code>Board</code> only resolves a cell to the snake or ladder destination, and <code>GameManager</code> only runs the turn loop and detects the winner.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link> keeps entry lifespan in <code>CacheEntry</code> and keeps hit, miss and eviction counting in <code>CacheStats</code>. <code>InMemoryCache</code> only coordinates the two with its eviction strategy.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/64-pastebin-lld" className="content-internal-link">Pastebin (LLD)</Link> keeps <code>Base62Encoder</code> responsible only for turning numeric ids into short keys. <code>PasteService</code> owns storage, deduplication and expiry.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/63-distributed-lock" className="content-internal-link">Distributed Lock Manager</Link> splits locking from its safety checks. <code>DistributedLock</code> tracks its holder and fencing token, <code>FencingTokenValidator</code> rejects stale writes, and <code>DeadlockDetector</code> searches the wait-for graph for cycles.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">File System (Unix-like)</Link> lets <code>File</code> own its content and lock, <code>Directory</code> own its children map, and <code>FileSystem</code> own path parsing and traversal.</li>
          </ul>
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
            <p>Extract responsibilities that change at different rates into separate classes, then compose them via orchestration.</p>
          </div>
          <div className="stack-md">
            <CodeTabs
              tabs={[
                {
                  label: "example1.java",
                  language: "java",
                  code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// An order placement workflow split into single-focus classes, instead of one
// large OrderService that does everything.
//
// WHERE THE PRINCIPLE FITS IN:
// OrderValidator owns validation, PricingService owns the discount,
// OrderRepository owns persistence (simulated by a print) and
// NotificationService owns the confirmation. OrderApplicationService is the
// thin orchestrator that calls them in order.
// ────────────────────────────────────────────────────────────────────────────
// --- Model ---
class Order {
    private final String id;
    private final String userId;
    private final double amount;
    private final String couponCode;

    public Order(String id, String userId, double amount, String couponCode) {
        this.id = id;
        this.userId = userId;
        this.amount = amount;
        this.couponCode = couponCode;
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public double getAmount() { return amount; }
    public String getCouponCode() { return couponCode; }
}

// --- Single Responsibility 1: Validation ---
class OrderValidator {
    public void validate(Order order) {
        if (order.getAmount() <= 0) throw new IllegalArgumentException("Amount must be positive");
        if (order.getUserId() == null || order.getUserId().isBlank())
            throw new IllegalArgumentException("User ID required");
        System.out.println("  [Validator] Order " + order.getId() + " validated");
    }
}

// --- Single Responsibility 2: Pricing ---
class PricingService {
    public double applyDiscount(Order order) {
        double discount = 0;
        if (order.getCouponCode() != null && order.getCouponCode().equals("SAVE10")) {
            discount = order.getAmount() * 0.10;
        }
        double finalAmount = order.getAmount() - discount;
        System.out.println("  [Pricing] Discount: " + discount + ", Final: " + finalAmount);
        return finalAmount;
    }
}

// --- Single Responsibility 3: Persistence ---
class OrderRepository {
    public void save(Order order) {
        System.out.println("  [Repository] Order " + order.getId() + " saved to DB");
    }
}

// --- Single Responsibility 4: Notification ---
class NotificationService {
    public void sendConfirmation(String userId, String orderId) {
        System.out.println("  [Notification] Confirmation sent to user " + userId + " for order " + orderId);
    }
}

// --- Orchestrator (thin coordinator) ---
class OrderApplicationService {
    private final OrderValidator validator;
    private final PricingService pricingService;
    private final OrderRepository repository;
    private final NotificationService notificationService;

    public OrderApplicationService(OrderValidator validator, PricingService pricingService,
                                   OrderRepository repository, NotificationService notificationService) {
        this.validator = validator;
        this.pricingService = pricingService;
        this.repository = repository;
        this.notificationService = notificationService;
    }

    public void placeOrder(Order order) {
        validator.validate(order);
        pricingService.applyDiscount(order);
        repository.save(order);
        notificationService.sendConfirmation(order.getUserId(), order.getId());
    }
}

// --- Client ---
public class Main {
    public static void main(String[] args) {
        OrderValidator validator = new OrderValidator();
        PricingService pricing = new PricingService();
        OrderRepository repo = new OrderRepository();
        NotificationService notif = new NotificationService();

        OrderApplicationService app = new OrderApplicationService(validator, pricing, repo, notif);
        Order order = new Order("ORD-001", "user-42", 250.0, "SAVE10");
        app.placeOrder(order);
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
