export const title = "Single Responsibility Principle (SRP)";
export const summary = "| | |";
export const content = `# Single Responsibility Principle (SRP)

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | High — foundation of clean OOP design |
| **Appears in** | Parking Lot, Splitwise, Elevator, Meeting Scheduler, Vending Machine, Hotel Booking, every LLD problem |

## Core Idea

A class should have only one reason to change.

## Why It Matters in Interviews

Every machine coding problem starts with 3–4 core entities. As you add features (discounts, notifications, persistence), the clean split degrades. Interviewers watch for God classes — \`OrderService\` that validates, calculates, applies coupons, sends email, logs to DB, and notifies shipping. Fixing this is an easy high-impact refactor.

## The Violation

A single \`OrderService\` that does everything. Any change to pricing, validation, or notification logic modifies the same class.

## The Fix

Extract responsibilities that change at different rates into separate classes, then compose them via orchestration.

<!-- @tabs -->
// @java
// --- Model ---
public class Order {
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
}
// @python
# --- Model ---
class Order:
    def __init__(self, order_id: str, user_id: str, amount: float, coupon_code: str):
        self.order_id = order_id
        self.user_id = user_id
        self.amount = amount
        self.coupon_code = coupon_code

# --- Single Responsibility 1: Validation ---
class OrderValidator:
    def validate(self, order: Order):
        if order.amount <= 0:
            raise ValueError("Amount must be positive")
        if not order.user_id:
            raise ValueError("User ID required")
        print(f"  [Validator] Order {order.order_id} validated")

# --- Single Responsibility 2: Pricing ---
class PricingService:
    def apply_discount(self, order: Order) -> float:
        discount = 0.0
        if order.coupon_code and order.coupon_code == "SAVE10":
            discount = order.amount * 0.10
        final_amount = order.amount - discount
        print(f"  [Pricing] Discount: {discount}, Final: {final_amount}")
        return final_amount

# --- Single Responsibility 3: Persistence ---
class OrderRepository:
    def save(self, order: Order):
        print(f"  [Repository] Order {order.order_id} saved to DB")

# --- Single Responsibility 4: Notification ---
class NotificationService:
    def send_confirmation(self, user_id: str, order_id: str):
        print(f"  [Notification] Confirmation sent to user {user_id} for order {order_id}")

# --- Orchestrator (thin coordinator) ---
class OrderApplicationService:
    def __init__(self, validator: OrderValidator, pricing: PricingService,
                 repository: OrderRepository, notif: NotificationService):
        self.validator = validator
        self.pricing = pricing
        self.repository = repository
        self.notif = notif

    def place_order(self, order: Order):
        self.validator.validate(order)
        self.pricing.apply_discount(order)
        self.repository.save(order)
        self.notif.send_confirmation(order.user_id, order.order_id)

# --- Client ---
if __name__ == "__main__":
    app = OrderApplicationService(OrderValidator(), PricingService(), OrderRepository(), NotificationService())
    order = Order("ORD-001", "user-42", 250.0, "SAVE10")
    app.place_order(order)
// @c++
#include <iostream>
#include <string>

// --- Model ---
class Order {
    std::string id, userId, couponCode;
    double amount;
public:
    Order(std::string id, std::string userId, double amount, std::string couponCode)
        : id(id), userId(userId), amount(amount), couponCode(couponCode) {}
    std::string getId() const { return id; }
    std::string getUserId() const { return userId; }
    double getAmount() const { return amount; }
    std::string getCouponCode() const { return couponCode; }
};

// --- SR1: Validation ---
class OrderValidator {
public:
    void validate(const Order& order) {
        if (order.getAmount() <= 0) throw std::invalid_argument("Amount must be positive");
        if (order.getUserId().empty()) throw std::invalid_argument("User ID required");
        std::cout << "  [Validator] Order " << order.getId() << " validated\n";
    }
};

// --- SR2: Pricing ---
class PricingService {
public:
    double applyDiscount(const Order& order) {
        double discount = 0;
        if (order.getCouponCode() == "SAVE10") discount = order.getAmount() * 0.10;
        double finalAmount = order.getAmount() - discount;
        std::cout << "  [Pricing] Discount: " << discount << ", Final: " << finalAmount << "\n";
        return finalAmount;
    }
};

// --- SR3: Persistence ---
class OrderRepository {
public:
    void save(const Order& order) {
        std::cout << "  [Repository] Order " << order.getId() << " saved to DB\n";
    }
};

// --- SR4: Notification ---
class NotificationService {
public:
    void sendConfirmation(const std::string& userId, const std::string& orderId) {
        std::cout << "  [Notification] Confirmation sent to user " << userId << " for order " << orderId << "\n";
    }
};

// --- Orchestrator ---
class OrderApplicationService {
    OrderValidator validator;
    PricingService pricing;
    OrderRepository repository;
    NotificationService notif;
public:
    OrderApplicationService(OrderValidator v, PricingService p, OrderRepository r, NotificationService n)
        : validator(v), pricing(p), repository(r), notif(n) {}

    void placeOrder(const Order& order) {
        validator.validate(order);
        pricing.applyDiscount(order);
        repository.save(order);
        notif.sendConfirmation(order.getUserId(), order.getId());
    }
};

int main() {
    OrderApplicationService app(OrderValidator(), PricingService(), OrderRepository(), NotificationService());
    Order order("ORD-001", "user-42", 250.0, "SAVE10");
    app.placeOrder(order);
    return 0;
}
<!-- @endtabs -->

## When to Apply in a 45-Minute Interview

1. Start with entities as simple data holders.
2. Put each distinct behavior in its own class.
3. Use a thin orchestrator class (Service / Application) that delegates.
4. If the interviewer asks to add a new behavior, show you can add a new class without touching existing ones.

## Interview Checklist

1. Identify class responsibilities explicitly — what CAN change?
2. Extract at "change-rate boundaries" — things that change differently belong in different classes
3. Keep orchestration thin — the orchestrator knows everything but does nothing complex
4. Every class becomes independently testable

## Common Trap

Over-splitting too early. Start with 2–3 clear seams, then split where change pressure is real.

## Where This Appears

- **Parking Lot** (#1): extract \`PricingStrategy\`, \`SpotAllocation\`, \`PaymentGateway\`, \`TicketService\`
- **Splitwise** (#5): extract \`ExpenseCalculator\`, \`BalanceManager\`, \`NotificationDispatcher\`
- **Elevator** (#3): extract \`ElevatorController\`, \`RequestDispatcher\`, \`DoorManager\`, \`SafetyMonitor\`

## 3-Minute Revision Card

- SRP: one class = one reason to change. Different change rates → different classes.
- Signs of violation: class description uses "and" (e.g., "validates AND sends email")
- Orchestrators are OK — they own the sequence, not the logic
- Testability improves with every extraction`;
