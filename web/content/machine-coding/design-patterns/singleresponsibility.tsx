import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Single Responsibility Principle (SRP)";
export const summary = "Walkthrough of the Single Responsibility Principle (SRP) design pattern.";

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
          <p>A class should have only one reason to change.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A single <code>OrderService</code> that does everything. Any change to pricing, validation, or notification logic modifies the same class.</p>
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
            <li>Identify class responsibilities explicitly — what CAN change?</li>
            <li>Extract at "change-rate boundaries" — things that change differently belong in different classes</li>
            <li>Keep orchestration thin — the orchestrator knows everything but does nothing complex</li>
            <li>Every class becomes independently testable</li>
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
          <p>Over-splitting too early. Start with 2–3 clear seams, then split where change pressure is real.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where This Appears",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**Parking Lot (#1)**: extract <code>PricingStrategy</code>, <code>SpotAllocation</code>, <code>PaymentGateway</code>, <code>TicketService</code></li>
            <li>**Splitwise (#5)**: extract <code>ExpenseCalculator</code>, <code>BalanceManager</code>, <code>NotificationDispatcher</code></li>
            <li>**Elevator (#3)**: extract <code>ElevatorController</code>, <code>RequestDispatcher</code>, <code>DoorManager</code>, <code>SafetyMonitor</code></li>
          </ul>
          </RichText>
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
// An order processing workflow composed of highly cohesive, single-focus
// subservices.
//
// WHERE THE PRINCIPLE FITS IN:
// The principle separates OrderValidator (validation), PricingService
// (pricing), OrderRepository (DB persistence), and NotificationService
// (notifications) instead of keeping them in a single massive OrderService.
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
