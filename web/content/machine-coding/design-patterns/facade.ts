export const title = "Facade Pattern";
export const summary = "| | |";
export const content = `# Facade Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low — simple and intuitive, but rarely tested in isolation |
| **Appears in** | Hotel Booking (combine search + pricing + booking APIs), Ecommerce (combine inventory + cart + payment + shipping queries), any complex subsystem |

## What Problem It Solves

A subsystem has many classes with complex interactions. The client needs a simple, unified interface to perform a common task without knowing the internal complexity.

## The Pattern

<!-- @tabs -->
// @java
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
        System.out.println("  [Payment] Charging " + userId + " \$" + amount);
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
}
// @python
class InventoryService:
    def check_availability(self, item_id: str, qty: int) -> bool: return True
    def reserve(self, item_id: str, qty: int): print(f"  Reserved {qty}x {item_id}")

class PaymentService:
    def charge(self, user_id: str, amount: float) -> bool: return True

class ShippingService:
    def create_shipment(self, order_id: str, address: str) -> str: return f"TRACK-{order_id}"

class OrderFacade:
    def __init__(self):
        self.inv = InventoryService()
        self.pay = PaymentService()
        self.ship = ShippingService()

    def place_order(self, user_id: str, item_id: str, qty: int, price: float, address: str):
        if not self.inv.check_availability(item_id, qty): return "OUT_OF_STOCK"
        self.inv.reserve(item_id, qty)
        if not self.pay.charge(user_id, price): return "PAYMENT_FAILED"
        tracking = self.ship.create_shipment(f"ORD-{item_id}", address)
        print(f"  Tracking: {tracking}")
        return tracking

if __name__ == "__main__":
    OrderFacade().place_order("u1", "i1", 2, 49.99, "123 Main St")
// @c++
#include <iostream>

class OrderFacade {
public:
    void placeOrder(const std::string& userId, const std::string& itemId) {
        std::cout << "  [Facade] Checking stock, charging, shipping...\n";
        std::cout << "  [Facade] Done: " << itemId << "\n";
    }
};

int main() {
    OrderFacade().placeOrder("u1", "i1");
    return 0;
}
<!-- @endtabs -->

## Where Facade Appears in LLD Problems

- **Hotel Booking** (#16): Facade combining search → pricing → booking → payment → confirmation
- **Ecommerce** (#61): Facade for add-to-cart → checkout → payment → shipping → notification
- **Cab Sharing** (#23): Facade for find-ride → match-driver → start-trip → complete → payment

## 3-Minute Revision Card

- Facade = simplified interface to a complex subsystem
- Client calls ONE method on Facade; Facade coordinates multiple services internally
- Reduces coupling (client doesn't know about Inventory, Payment, Shipping services)
- NOT a "wrapper" — it orchestrates, not just delegates`;
