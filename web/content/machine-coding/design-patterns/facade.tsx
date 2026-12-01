import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Facade Pattern";
export const summary = "A facade gives a group of cooperating classes one simple entry point, so callers perform a common task without knowing which subsystem objects are involved or in what order they run. Reach for it when a workflow touches several collaborators and the interface you expose should stay small.";

export const content: ProblemContent = {
  slug: "facade",
  title: "Facade Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A subsystem has many classes with complex interactions. The client needs a simple, unified interface to perform a common task without knowing the internal complexity. A facade is a class that owns that sequence of calls, so callers make one request and the facade coordinates the inventory, payment and shipping style collaborators behind it.</p>
          <p>A facade is not the same as an <Link prefetch={false} href="/machine-coding/design-patterns/adapter" className="content-internal-link">Adapter</Link>. An adapter converts one existing interface into another that a client expects, while a facade defines a new, smaller interface over several classes. The subsystem classes stay public, so advanced callers can still use them directly.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Facade Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems really expose one class that hides several collaborators. Each line names the facade and the pieces behind it so you can compare them with the order and checkout examples below.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/109-helpdesk-ticketing" className="content-internal-link">Helpdesk Ticketing System</Link> is the clearest case. <code>Helpdesk</code> is the only class a caller needs. It creates tickets, arms their deadlines on the <code>SlaTracker</code>, assigns work through the <code>Dispatcher</code> and registers an <code>EscalationObserver</code>, so callers never touch those objects.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/105-text-editor-undo-redo" className="content-internal-link">Text Editor with Undo and Redo</Link> makes <code>TextEditor</code> the facade over the <code>Document</code>, the <code>UndoRedoManager</code> and the list of observers. A call to <code>type</code> builds a command, runs it through the history, and notifies observers in one step.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/104-git-version-control" className="content-internal-link">Git Version Control</Link> labels <code>Repository</code> as its facade. <code>add</code>, <code>commit</code> and <code>log</code> hide the <code>ObjectDatabase</code>, the staging index and the branch map behind three simple calls.</li>
          </ul>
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
// An order placement flow that checks stock, takes payment, creates a shipment
// and sends a confirmation behind one call.
//
// WHERE THE FACADE FITS IN:
// OrderFacade is the Facade. It wraps the subsystem classes InventoryService,
// PaymentService, ShippingService and NotificationService and exposes a single
// placeOrder() method.
// ────────────────────────────────────────────────────────────────────────────
// --- Complex subsystem ---
class InventoryService {
    public boolean checkAvailability(String itemId, int qty) {
        System.out.println("  [Inventory] Checking stock for " + itemId);
        return true;
    }
    public void reserve(String itemId, int qty) {
        System.out.println("  [Inventory] Reserved " + qty + " of " + itemId);
    }
}

class PaymentService {
    public boolean charge(String userId, double amount) {
        System.out.println("  [Payment] Charging " + userId + " $" + amount);
        return true;
    }
}

class ShippingService {
    public String createShipment(String orderId, String address) {
        System.out.println("  [Shipping] Creating shipment for " + orderId);
        return "TRACK-" + orderId;
    }
}

class NotificationService {
    public void sendConfirmation(String email, String orderId) {
        System.out.println("  [Notif] Confirmation sent to " + email + " for " + orderId);
    }
}

// --- Facade ---
class OrderFacade {
    private final InventoryService inventory = new InventoryService();
    private final PaymentService payment = new PaymentService();
    private final ShippingService shipping = new ShippingService();
    private final NotificationService notif = new NotificationService();

    public String placeOrder(String userId, String itemId, int qty, double price, String address, String email) {
        System.out.println("  [Facade] Processing order...");
        if (!inventory.checkAvailability(itemId, qty)) return "OUT_OF_STOCK";
        inventory.reserve(itemId, qty);
        if (!payment.charge(userId, price)) {
            System.out.println("  [Facade] Payment failed — order aborted");
            return "PAYMENT_FAILED";
        }
        String tracking = shipping.createShipment("ORDER-" + itemId, address);
        notif.sendConfirmation(email, "ORDER-" + itemId);
        System.out.println("  [Facade] Order complete. Tracking: " + tracking);
        return tracking;
    }
}

public class Main {
    public static void main(String[] args) {
        OrderFacade facade = new OrderFacade();
        facade.placeOrder("user-42", "ITEM-001", 2, 49.99, "123 Main St", "alice@email.com");
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: E-COMMERCE CHECKOUT FACADE ────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A checkout that verifies stock, authorizes payment and ships the order in
// one call.
//
// WHERE THE FACADE FITS IN:
// CheckoutFacade is the Facade. It simplifies interaction with the subsystem
// classes PaymentGateway, Inventory and Shipping through one checkout() method.
// ────────────────────────────────────────────────────────────────────────────
class PaymentGateway { void pay() { System.out.println("Payment authorized."); } }
class Inventory { boolean isAvailable() { return true; } }
class Shipping { void ship() { System.out.println("Order shipped."); } }

class CheckoutFacade {
    private final PaymentGateway payment = new PaymentGateway();
    private final Inventory inventory = new Inventory();
    private final Shipping shipping = new Shipping();
    
    public void checkout() {
        if (inventory.isAvailable()) {
            payment.pay();
            shipping.ship();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        CheckoutFacade checkout = new CheckoutFacade();
        checkout.checkout();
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
