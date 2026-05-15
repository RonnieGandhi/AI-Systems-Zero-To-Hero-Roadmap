export const title = "Adapter Pattern";
export const summary = "| | |";
export const content = `# Adapter Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — bridges incompatible interfaces in existing code |
| **Appears in** | Payment gateway integration, legacy system wrapping, third-party API integration, DB drivers |

## What Problem It Solves

You have an existing class with an interface that doesn't match what your client expects. You can't modify the existing class. Adapter wraps it with the interface your client needs.

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from abc import ABC, abstractmethod

# --- Target ---
class PaymentProcessor(ABC):
    @abstractmethod
    def pay(self, user_id: str, amount: float) -> bool: pass
    @abstractmethod
    def refund(self, transaction_id: str) -> bool: pass

# --- Adaptee ---
class StripeAPI:
    def charge(self, source_token: str, amount_usd: float) -> str:
        print(f"  [Stripe] {source_token} \${amount_usd}")
        return "txn_123"

    def reverse(self, charge_id: str) -> str:
        print(f"  [Stripe] Reverse {charge_id}")
        return charge_id

# --- Adapter ---
class StripeAdapter(PaymentProcessor):
    def __init__(self, api: StripeAPI, token: str):
        self.api = api
        self.token = token
    def pay(self, user_id: str, amount: float) -> bool:
        return self.api.charge(self.token, amount) is not None
    def refund(self, transaction_id: str) -> bool:
        return self.api.reverse(transaction_id) is not None

if __name__ == "__main__":
    proc = StripeAdapter(StripeAPI(), "tok_visa")
    proc.pay("user-42", 99.99)
// @c++
#include <iostream>

// Target
class PaymentProcessor {
public:
    virtual bool pay(const std::string& userId, double amount) = 0;
    virtual ~PaymentProcessor() = default;
};

// Adaptee
class StripeAPI {
public:
    std::string charge(const std::string& token, double amount) {
        std::cout << "  [Stripe] Charge " << token << " \$" << amount << "\n";
        return "txn_1";
    }
};

// Adapter
class StripeAdapter : public PaymentProcessor {
    StripeAPI api;
    std::string token;
public:
    StripeAdapter(const std::string& token) : token(token) {}
    bool pay(const std::string& userId, double amount) override {
        return !api.charge(token, amount).empty();
    }
};

int main() {
    StripeAdapter adapter("tok_visa");
    adapter.pay("user-42", 99.99);
    return 0;
}
<!-- @endtabs -->

## Adapter Variants

| Variant | How | When |
|---|---|---|
| **Class Adapter** | Multiple inheritance (Java: implementing interface while extending adaptee) | When adaptee's interface is fixed and you control the adapter class |
| **Object Adapter** | Composition (adapter holds a reference to adaptee) | More flexible, preferred |
| **Two-Way Adapter** | Adapter works as both target and adaptee | Unusual, rarely needed |

## Where Adapter Appears in LLD Problems

- **Payment Gateway** (#16): Adapter for Stripe, Razorpay, PayPal — all implement \`PaymentProcessor\`
- **External API integration** in any problem: wrap legacy or third-party interfaces
- **DB connection**: Wrap JDBC, Redis, file-system with a \`DataStore\` interface

## 3-Minute Revision Card

- Adapter = wraps an incompatible interface to match what the client expects
- Object Adapter (composition) is preferred over Class Adapter (inheritance)
- Client sees \`PaymentProcessor\` — doesn't know about Stripe/Razorpay specifics
- "Adapter makes things work together that weren't designed to."`;
