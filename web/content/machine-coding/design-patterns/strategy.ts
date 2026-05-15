export const title = "Strategy Pattern";
export const summary = "| | |";
export const content = `# Strategy Pattern

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | Very High — the most frequently used behavioral pattern in LLD |
| **Appears in** | Splitwise (split strategies), Parking Lot (pricing), Payment (payment methods), Logging (format), Sorting, Compression, Ranking |

## What Problem It Solves

You have a family of interchangeable algorithms. The client should be able to pick one at runtime without modifying the calling code.

## Why It Matters in Interviews

When the interviewer says "add a new split type" or "add weekend pricing," the Strategy pattern lets you add one new implementation class without touching the orchestrator. This is the #1 pattern for OCP compliance.

## The Pattern

<!-- @tabs -->
// @java
// --- Strategy interface ---
interface PricingStrategy {
    double calculatePrice(double basePrice, int hours);
}

// --- Concrete strategies ---
class HourlyPricing implements PricingStrategy {
    public double calculatePrice(double basePrice, int hours) {
        return basePrice * hours;
    }
}

class DailyPricing implements PricingStrategy {
    public double calculatePrice(double basePrice, int hours) {
        int days = (int) Math.ceil(hours / 24.0);
        return basePrice * days * 0.8;  // 20% discount
    }
}

class WeekendSurchargePricing implements PricingStrategy {
    private final double surchargeFactor = 1.5;
    public double calculatePrice(double basePrice, int hours) {
        return basePrice * hours * surchargeFactor;
    }
}

// --- Context (uses strategy) ---
class ParkingFeeCalculator {
    private final PricingStrategy strategy;

    public ParkingFeeCalculator(PricingStrategy strategy) {
        this.strategy = strategy;
    }

    public double calculate(double basePrice, int hours) {
        return strategy.calculatePrice(basePrice, hours);
    }
}

public class Main {
    public static void main(String[] args) {
        // Pick strategy at runtime
        ParkingFeeCalculator weekday = new ParkingFeeCalculator(new HourlyPricing());
        ParkingFeeCalculator weekend = new ParkingFeeCalculator(new WeekendSurchargePricing());

        System.out.println("Weekday 5h: " + weekday.calculate(10, 5));   // 50.0
        System.out.println("Weekend 5h: " + weekend.calculate(10, 5));   // 75.0
        System.out.println("Daily 30h: " + new ParkingFeeCalculator(new DailyPricing()).calculate(10, 30)); // 240.0
    }
}
// @python
from abc import ABC, abstractmethod
import math

class PricingStrategy(ABC):
    @abstractmethod
    def calculate_price(self, base_price: float, hours: int) -> float:
        pass

class HourlyPricing(PricingStrategy):
    def calculate_price(self, base_price: float, hours: int) -> float:
        return base_price * hours

class DailyPricing(PricingStrategy):
    def calculate_price(self, base_price: float, hours: int) -> float:
        days = math.ceil(hours / 24.0)
        return base_price * days * 0.8

class WeekendSurchargePricing(PricingStrategy):
    def calculate_price(self, base_price: float, hours: int) -> float:
        return base_price * hours * 1.5

class ParkingFeeCalculator:
    def __init__(self, strategy: PricingStrategy):
        self._strategy = strategy

    def calculate(self, base_price: float, hours: int) -> float:
        return self._strategy.calculate_price(base_price, hours)

if __name__ == "__main__":
    weekday = ParkingFeeCalculator(HourlyPricing())
    weekend = ParkingFeeCalculator(WeekendSurchargePricing())
    print(f"Weekday 5h: {weekday.calculate(10, 5)}")
    print(f"Weekend 5h: {weekend.calculate(10, 5)}")
// @c++
#include <iostream>
#include <memory>
#include <cmath>

class PricingStrategy {
public:
    virtual double calculatePrice(double basePrice, int hours) = 0;
    virtual ~PricingStrategy() = default;
};

class HourlyPricing : public PricingStrategy {
    double calculatePrice(double basePrice, int hours) override { return basePrice * hours; }
};

class WeekendSurchargePricing : public PricingStrategy {
    double calculatePrice(double basePrice, int hours) override { return basePrice * hours * 1.5; }
};

class ParkingFeeCalculator {
    std::unique_ptr<PricingStrategy> strategy;
public:
    ParkingFeeCalculator(std::unique_ptr<PricingStrategy> s) : strategy(std::move(s)) {}
    double calculate(double basePrice, int hours) { return strategy->calculatePrice(basePrice, hours); }
};

int main() {
    ParkingFeeCalculator weekday(std::make_unique<HourlyPricing>());
    ParkingFeeCalculator weekend(std::make_unique<WeekendSurchargePricing>());
    std::cout << "Weekday 5h: " << weekday.calculate(10, 5) << "\n";
    std::cout << "Weekend 5h: " << weekend.calculate(10, 5) << "\n";
    return 0;
}
<!-- @endtabs -->

## Strategy in LLD Problems

| Problem | Strategy Interface | Strategies |
|---|---|---|
| **Splitwise** (#5) | \`SplitStrategy\` | \`EqualSplit\`, \`PercentSplit\`, \`ExactSplit\`, \`RatioSplit\` |
| **Parking Lot** (#1) | \`PricingStrategy\` | \`HourlyPricing\`, \`DailyPricing\`, \`WeekendSurcharge\`, \`SeasonalPricing\` |
| **Payment** (#16) | \`PaymentMethod\` | \`CreditCard\`, \`UPI\`, \`Wallet\`, \`NetBanking\` |
| **Notification** (#18) | \`NotificationChannel\` | \`EmailChannel\`, \`SMSChannel\`, \`PushChannel\` |
| **Cache** (#31) | \`EvictionPolicy\` | \`LRUPolicy\`, \`LFUPolicy\`, \`TTLPolicy\` |
| **Search** (#25) | \`RankingStrategy\` | \`RelevanceRanking\`, \`DateRanking\`, \`PopularityRanking\` |

## How to Present in an Interview

"As you can see, adding a new pricing strategy means one new class implementing \`PricingStrategy\`. The \`ParkingFeeCalculator\` never changes. The factory registers the new strategy. OCP preserved, testable in isolation."

## Strategy vs State

| | Strategy | State |
|---|---|---|
| **Purpose** | Choose an algorithm | Change behavior when state changes |
| **Who changes** | Client (explicitly picks) | Context (internal state transitions) |
| **Number of implementations** | Many, stable over problem | Few, transition between them |
| **Example** | Split strategy (equal, percent) | Vending machine (idle, has-money, dispensing) |

## 3-Minute Revision Card

- Strategy = family of algorithms, each in its own class, interchangeable at runtime
- Context delegates to strategy via interface. Client picks the strategy.
- OCP: add new strategies without modifying context
- Most versatile pattern for LLD: pricing, payment, notification, split, eviction, ranking`;
