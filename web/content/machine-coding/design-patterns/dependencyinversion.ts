export const title = "Dependency Inversion Principle (DIP)";
export const summary = "| | |";
export const content = `# Dependency Inversion Principle (DIP)

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | High — defines how clean architecture works |
| **Appears in** | Every LLD problem with external dependencies — database, payment gateway, notification, email |

## Core Idea

High-level modules should not depend on low-level modules. Both should depend on abstractions.

## Why It Matters in Interviews

Interviewers frequently ask: "How would you add persistence?" or "What if we switch from SQL to NoSQL?" A candidate whose service directly calls \`PostgresUserRepository\` must rewrite the service. A candidate whose service depends on a \`UserRepositoryPort\` interface just provides a new implementation. This is the difference between "adding a feature" and "rewriting the system."

## The Violation

\`BookingService\` directly creates a \`PostgresSeatInventory\` and \`StripePaymentGateway\`. Switching databases or payment providers requires modifying \`BookingService\`.

## The Fix

\`BookingService\` depends on \`SeatInventoryPort\`, \`PaymentPort\`, \`NotificationPort\` — interfaces defined by the high-level module. Low-level implementations (Postgres, Stripe, Twilio) implement these ports.

<!-- @tabs -->
// @java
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
}
// @python
from abc import ABC, abstractmethod

# --- Ports (interfaces defined by high-level module) ---
class SeatInventoryPort(ABC):
    @abstractmethod
    def reserve(self, seat_id: str, user_id: str) -> bool: pass
    @abstractmethod
    def release(self, seat_id: str): pass

class PaymentPort(ABC):
    @abstractmethod
    def charge(self, user_id: str, amount: float) -> bool: pass
    @abstractmethod
    def refund(self, transaction_id: str): pass

class NotificationPort(ABC):
    @abstractmethod
    def send(self, user_id: str, message: str): pass

# --- High-level business logic ---
class BookingService:
    def __init__(self, inventory: SeatInventoryPort, payment: PaymentPort, notif: NotificationPort):
        self.inventory = inventory
        self.payment = payment
        self.notif = notif

    def book_ticket(self, user_id: str, seat_id: str, price: float) -> bool:
        if not self.inventory.reserve(seat_id, user_id):
            print(f"  [Booking] Reservation failed: {seat_id}")
            return False
        paid = self.payment.charge(user_id, price)
        if not paid:
            self.inventory.release(seat_id)
            print("  [Booking] Payment failed")
            return False
        self.notif.send(user_id, f"Booking confirmed for seat {seat_id}")
        print(f"  [Booking] Success: {seat_id}")
        return True

# --- Adaptors (implement ports) ---
class PostgresSeatInventory(SeatInventoryPort):
    def reserve(self, seat_id: str, user_id: str) -> bool:
        print(f"  [Postgres] Reserve seat={seat_id} user={user_id}")
        return True
    def release(self, seat_id: str):
        print(f"  [Postgres] Release seat={seat_id}")

class StripePayment(PaymentPort):
    def charge(self, user_id: str, amount: float) -> bool:
        print(f"  [Stripe] Charge {amount} for {user_id}")
        return True
    def refund(self, transaction_id: str):
        print(f"  [Stripe] Refund {transaction_id}")

class TwilioNotification(NotificationPort):
    def send(self, user_id: str, message: str):
        print(f"  [Twilio] SMS to {user_id}: {message}")

if __name__ == "__main__":
    svc = BookingService(PostgresSeatInventory(), StripePayment(), TwilioNotification())
    svc.book_ticket("user-42", "A12", 250.0)
// @c++
#include <iostream>
#include <memory>

// --- Ports ---
class SeatInventoryPort {
public:
    virtual bool reserve(const std::string& seatId, const std::string& userId) = 0;
    virtual void release(const std::string& seatId) = 0;
    virtual ~SeatInventoryPort() = default;
};

class PaymentPort {
public:
    virtual bool charge(const std::string& userId, double amount) = 0;
    virtual ~PaymentPort() = default;
};

class NotificationPort {
public:
    virtual void send(const std::string& userId, const std::string& message) = 0;
    virtual ~NotificationPort() = default;
};

// --- High-level business logic ---
class BookingService {
    SeatInventoryPort& inventory;
    PaymentPort& payment;
    NotificationPort& notif;
public:
    BookingService(SeatInventoryPort& inv, PaymentPort& pay, NotificationPort& n)
        : inventory(inv), payment(pay), notif(n) {}

    bool bookTicket(const std::string& userId, const std::string& seatId, double price) {
        if (!inventory.reserve(seatId, userId)) {
            std::cout << "  [Booking] Failed: " << seatId << "\n";
            return false;
        }
        if (!payment.charge(userId, price)) {
            inventory.release(seatId);
            std::cout << "  [Booking] Payment failed, seat released\n";
            return false;
        }
        notif.send(userId, "Booking confirmed for " + seatId);
        return true;
    }
};

// --- Adaptors ---
class PostgresInventory : public SeatInventoryPort {
    bool reserve(const std::string& seatId, const std::string& userId) override {
        std::cout << "  [Postgres] Reserve seat=" << seatId << " user=" << userId << "\n"; return true;
    }
    void release(const std::string& seatId) override {
        std::cout << "  [Postgres] Released seat=" << seatId << "\n";
    }
};

class StripePayment : public PaymentPort {
    bool charge(const std::string& userId, double amount) override {
        std::cout << "  [Stripe] Charge " << amount << " for " << userId << "\n"; return true;
    }
};

class TwilioNotif : public NotificationPort {
    void send(const std::string& userId, const std::string& msg) override {
        std::cout << "  [Twilio] SMS to " << userId << ": " << msg << "\n";
    }
};

int main() {
    PostgresInventory inv;
    StripePayment pay;
    TwilioNotif notif;
    BookingService booking(inv, pay, notif);
    booking.bookTicket("user-42", "A12", 250.0);
    return 0;
}
<!-- @endtabs -->

## How This Plays in an Interview

Interviewer: "What if we switch from Stripe to Razorpay?"

- Without DIP: "Let me modify \`BookingService\` to call Razorpay instead of Stripe."
- With DIP: "I implement \`RazorpayPayment implements PaymentPort\`. The \`BookingService\` doesn't change. I just inject a different implementation at startup."

## When to Apply DIP in LLD Problems

| Problem | What's the Port? | What Implements It? |
|---|---|---|
| **Parking Lot** (#1) | \`PricingStrategy\` | HourlyPricing, WeekendPricing, SeasonalPricing |
| **Splitwise** (#5) | \`ExpenseStorage\` | InMemoryStore, SQLiteStore, CloudSyncStore |
| **Vending Machine** (#7) | \`PaymentHandler\` | CoinPayment, CardPayment, UPIPayment |
| **Notification** (#18) | \`NotificationChannel\` | EmailChannel, SMSPush, WebSocketPush |
| **Cache** (#31) | \`EvictionPolicy\` | LRUEviction, LFUEviction, TTLEviction |

## Interview Checklist

1. Identify external dependencies (DB, payment, APIs, filesystem, notifications)
2. Define boundary interfaces (PORTS) from the HIGH-LEVEL module's perspective
3. Implement ADAPTORS as low-level classes
4. Wire everything at composition root (never in the high-level module)
5. Test high-level logic with fake/mock adaptors

## 3-Minute Revision Card

- DIP: high-level modules depend on abstractions, not concrete implementations
- Port = interface defined by the high-level module. Adaptor = low-level implementation.
- Inject adaptors from composition root → swap implementations without touching business logic
- "DIP makes your code testable: mock the port, not the adaptor."`;
