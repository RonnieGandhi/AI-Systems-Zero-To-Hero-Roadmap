export const title = "Open Closed Principle (OCP)";
export const summary = "| | |";
export const content = `# Open Closed Principle (OCP)

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | High — interviewers often ask to add a new payment/notification/vehicle type mid-interview |
| **Appears in** | Parking Lot (add pricing strategy), Splitwise (add split type), Vending Machine (add payment method), Ecommerce Cart, Coupon Engine |

## Core Idea

Software entities should be open for extension, closed for modification.

## Why It Matters in Interviews

Interviewers intentionally say: "Now add a new payment method / notification channel / vehicle type." The candidate who modifies a giant switch statement inside an existing class reveals fragile design. The candidate who adds one new class and registers it shows OCP compliance. This is the single easiest differentiator in a machine coding round.

## The Violation (Closed for Extension)

Every new payment type requires modifying the \`processPayment\` switch in \`PaymentProcessor\`.

## The Fix (Plugin-Style Handlers)

Define a stable \`PaymentHandler\` interface. Each payment type is a new class implementing it. \`PaymentRouter\` resolves by type — no switch statement.

<!-- @tabs -->
// @java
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
}
// @python
# --- Stable interface ---
from abc import ABC, abstractmethod

class PaymentHandler(ABC):
    @abstractmethod
    def process(self, amount: float):
        pass

# --- Extensions ---
class CardPaymentHandler(PaymentHandler):
    def process(self, amount: float):
        auth = "3DS required" if amount > 100 else "Normal"
        print(f"  [Card] Processing {amount} via card gateway. Auth: {auth}")

class UPIPaymentHandler(PaymentHandler):
    def process(self, amount: float):
        verify = "OTP validation" if amount > 5000 else "Quick pay"
        print(f"  [UPI] Processing {amount} via UPI. {verify}")

class WalletPaymentHandler(PaymentHandler):
    def process(self, amount: float):
        status = "OK" if amount >= 500 else "Low balance"
        print(f"  [Wallet] Processing {amount} via wallet. {status}")

# --- Resolver ---
class PaymentRouter:
    def __init__(self):
        self._handlers = {
            "CARD": CardPaymentHandler(),
            "UPI": UPIPaymentHandler(),
            "WALLET": WalletPaymentHandler(),
        }

    def get_handler(self, payment_type: str) -> PaymentHandler:
        handler = self._handlers.get(payment_type.upper())
        if not handler:
            raise ValueError(f"Unknown payment type: {payment_type}")
        return handler

    def register(self, payment_type: str, handler: PaymentHandler):
        self._handlers[payment_type.upper()] = handler

# --- Client ---
if __name__ == "__main__":
    router = PaymentRouter()
    for pt in ["CARD", "UPI", "WALLET"]:
        print(f"Payment via {pt}:")
        router.get_handler(pt).process(250.0)
// @c++
#include <iostream>
#include <memory>
#include <unordered_map>

// --- Stable interface ---
class PaymentHandler {
public:
    virtual void process(double amount) = 0;
    virtual ~PaymentHandler() = default;
};

// --- Extensions ---
class CardPaymentHandler : public PaymentHandler {
public:
    void process(double amount) override {
        std::string auth = (amount > 100) ? "3DS required" : "Normal";
        std::cout << "  [Card] Processing " << amount << " via card gateway. Auth: " << auth << "\n";
    }
};

class UPIPaymentHandler : public PaymentHandler {
public:
    void process(double amount) override {
        std::string verify = (amount > 5000) ? "OTP validation" : "Quick pay";
        std::cout << "  [UPI] Processing " << amount << " via UPI. " << verify << "\n";
    }
};

class WalletPaymentHandler : public PaymentHandler {
public:
    void process(double amount) override {
        std::cout << "  [Wallet] Processing " << amount << " via wallet.\n";
    }
};

// --- Resolver ---
class PaymentRouter {
    std::unordered_map<std::string, std::unique_ptr<PaymentHandler>> handlers;
public:
    PaymentRouter() {
        handlers["CARD"] = std::make_unique<CardPaymentHandler>();
        handlers["UPI"] = std::make_unique<UPIPaymentHandler>();
        handlers["WALLET"] = std::make_unique<WalletPaymentHandler>();
    }

    PaymentHandler& getHandler(const std::string& type) {
        auto it = handlers.find(type);
        if (it == handlers.end()) throw std::invalid_argument("Unknown type");
        return *it->second;
    }
};

int main() {
    PaymentRouter router;
    for (auto type : {"CARD", "UPI", "WALLET"}) {
        std::cout << "Payment via " << type << ":\n";
        router.getHandler(type).process(250.0);
    }
    return 0;
}
<!-- @endtabs -->

## How to Show This in an Interview

1. Interviewer says "add NetBanking payment."
2. Naive: "I'll add a case in the switch."
3. Better: "With OCP, I already have a stable \`PaymentHandler\` interface. I add one new class \`NetBankingPaymentHandler\`, implement \`process()\`, and register it in the router."
4. Say: "Zero existing code modified. Just one new file added."

## Where OCP Applies in LLD Problems

| Problem | Extension Point | Pattern to Use |
|---|---|---|
| **Parking Lot** (#1) | Add new pricing strategy (weekend surcharge, seasonal) | Strategy (or a new PricingStrategy impl) |
| **Splitwise** (#5) | Add new split type (ratio, adjustment) | Strategy |
| **Vending Machine** (#7) | Add new payment method (coins, card, UPI) | Strategy |
| **Notification Service** (#18) | Add new channel (SMS, push, email) | Strategy / Observer |
| **Elevator** (#3) | Add new scheduling algorithm (FCFS, SCAN, shortest seek) | Strategy |

## Interview Checklist

1. Locate variation points — "what new thing could they ask me to add?"
2. Model as interface / abstract class with stable contract
3. Keep the resolver/registry simple (map lookup)
4. Show ONE extension path as proof — "adding a new type is one new class + one line registration"

## 3-Minute Revision Card

- OCP = open for extension (new classes), closed for modification (existing untouched)
- Implementation: interface + registry map (not switch statements)
- When interviewer says "add X": show one new class, zero edits to existing code
- OCP enables: safe extension, testable in isolation, independent deployment`;
