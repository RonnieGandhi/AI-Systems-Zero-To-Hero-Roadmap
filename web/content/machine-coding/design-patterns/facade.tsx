import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Facade Pattern";
export const summary = "Walkthrough of the Facade Pattern design pattern.";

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
          <p>A subsystem has many classes with complex interactions. The client needs a simple, unified interface to perform a common task without knowing the internal complexity.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Facade Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**Hotel Booking (#16)**: Facade combining search → pricing → booking → payment → confirmation</li>
            <li>**Ecommerce (#61)**: Facade for add-to-cart → checkout → payment → shipping → notification</li>
            <li>**Cab Sharing (#23)**: Facade for find-ride → match-driver → start-trip → complete → payment</li>
          </ul>
          </RichText>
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
// A smart home cinema controller turning on projectors, adjusting lights, and
// loading movies in one click.
//
// WHERE THE FACADE FITS IN:
// HomeTheaterFacade acts as the Facade, wrapping complex subsystems
// (Projector, SoundSystem, Lights) to expose a single watchMovie() method.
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
// A microservice order broker handling product inventory, card charges, and
// shipping label printing.
//
// WHERE THE FACADE FITS IN:
// CheckoutFacade acts as the Facade simplifying interaction with complex
// components (PaymentGateway, Inventory, Shipping).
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
