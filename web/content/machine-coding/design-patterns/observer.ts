export const title = "Observer Pattern";
export const summary = "| | |";
export const content = `# Observer Pattern

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | High — the standard pattern for event-driven updates and pub/sub |
| **Appears in** | Notification Service, Live Comments, Live Reactions, Stock Ticker, Analytics Pipeline, Pub-Sub, Chat, Event Bus |

## What Problem It Solves

When one object changes, multiple dependent objects need to be notified. You don't want the subject to know about every observer. Observer decouples the subject (publisher) from observers (subscribers).

## The Pattern

<!-- @tabs -->
// @java
import java.util.concurrent.CopyOnWriteArrayList;

// --- Observer interface ---
interface StockObserver {
    void update(String symbol, double price);
}

// --- Subject ---
class StockMarket {
    private final java.util.List<StockObserver> observers = new CopyOnWriteArrayList<>();
    private final java.util.Map<String, Double> prices = new java.util.HashMap<>();

    public void addObserver(StockObserver obs) { observers.add(obs); }
    public void removeObserver(StockObserver obs) { observers.remove(obs); }

    public void setPrice(String symbol, double price) {
        prices.put(symbol, price);
        notifyObservers(symbol, price);
    }

    private void notifyObservers(String symbol, double price) {
        for (StockObserver obs : observers) {
            obs.update(symbol, price);
        }
    }
}

// --- Concrete observers ---
class MobileApp implements StockObserver {
    private final String name;
    public MobileApp(String name) { this.name = name; }
    public void update(String symbol, double price) {
        System.out.println("  [MobileApp " + name + "] " + symbol + " now \$" + price);
    }
}

class EmailAlertService implements StockObserver {
    public void update(String symbol, double price) {
        if (price > 500) {
            System.out.println("  [EMAIL ALERT] " + symbol + " crossed \$500 at \$" + price);
        }
    }
}

class TradingBot implements StockObserver {
    public void update(String symbol, double price) {
        if (price < 50) {
            System.out.println("  [TradingBot] Buying " + symbol + " at \$" + price);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        StockMarket market = new StockMarket();

        market.addObserver(new MobileApp("Alice"));
        market.addObserver(new MobileApp("Bob"));
        market.addObserver(new EmailAlertService());
        market.addObserver(new TradingBot());

        System.out.println("--- Price Update: AAPL ---");
        market.setPrice("AAPL", 150.0);

        System.out.println("\\n--- Price Update: TSLA ---");
        market.setPrice("TSLA", 520.0);
    }
}
// @python
from abc import ABC, abstractmethod

class StockObserver(ABC):
    @abstractmethod
    def update(self, symbol: str, price: float): pass

class StockMarket:
    def __init__(self):
        self._observers = []
        self._prices = {}

    def add_observer(self, obs: StockObserver): self._observers.append(obs)
    def remove_observer(self, obs: StockObserver): self._observers.remove(obs)

    def set_price(self, symbol: str, price: float):
        self._prices[symbol] = price
        for obs in self._observers:
            obs.update(symbol, price)

class MobileApp(StockObserver):
    def __init__(self, name: str): self.name = name
    def update(self, symbol: str, price: float):
        print(f"  [MobileApp {self.name}] {symbol} now \${price}")

class EmailAlertService(StockObserver):
    def update(self, symbol: str, price: float):
        if price > 500:
            print(f"  [EMAIL ALERT] {symbol} crossed \$500 at \${price}")

class TradingBot(StockObserver):
    def update(self, symbol: str, price: float):
        if price < 50:
            print(f"  [TradingBot] Buying {symbol} at \${price}")

if __name__ == "__main__":
    market = StockMarket()
    market.add_observer(MobileApp("Alice"))
    market.add_observer(MobileApp("Bob"))
    market.add_observer(EmailAlertService())
    market.add_observer(TradingBot())

    print("--- AAPL Update ---")
    market.set_price("AAPL", 150.0)
    print("\\n--- TSLA Update ---")
    market.set_price("TSLA", 520.0)
// @c++
#include <iostream>
#include <vector>
#include <string>

class StockObserver {
public:
    virtual void update(const std::string& symbol, double price) = 0;
    virtual ~StockObserver() = default;
};

class StockMarket {
    std::vector<StockObserver*> observers;
public:
    void addObserver(StockObserver* obs) { observers.push_back(obs); }

    void setPrice(const std::string& symbol, double price) {
        for (auto* obs : observers) obs->update(symbol, price);
    }
};

class MobileApp : public StockObserver {
    std::string name;
public:
    MobileApp(const std::string& name) : name(name) {}
    void update(const std::string& symbol, double price) override {
        std::cout << "  [MobileApp " << name << "] " << symbol << " \$" << price << "\n";
    }
};

class EmailAlert : public StockObserver {
    void update(const std::string& symbol, double price) override {
        if (price > 500) std::cout << "  [ALERT] " << symbol << " > \$500\n";
    }
};

int main() {
    StockMarket market;
    MobileApp a("Alice"), b("Bob");
    EmailAlert e;
    market.addObserver(&a); market.addObserver(&b); market.addObserver(&e);

    market.setPrice("AAPL", 150.0);
    market.setPrice("TSLA", 520.0);
    return 0;
}
<!-- @endtabs -->

## Observer Variants

| Variant | How | When |
|---|---|---|
| **Pull** | Subject notifies "something changed"; observers call back to get data | Observers need different data subsets |
| **Push** | Subject sends full data with notification | Observers need the same data |
| **Async (Event Bus)** | Uses a message queue between subject and observers | Decouple in time, not just space (Kafka/Redis pub/sub) |

## Where Observer Appears in LLD Problems

| Problem | Subject | Observers | Notification Trigger |
|---|---|---|---|
| **Notification Service** (#18) | NotificationManager | EmailHandler, SMSHandler, PushHandler | New notification created |
| **Live Comments** (#73) | CommentStream | WebSocketPush, CacheUpdater, AnalyticsTracker | New comment posted |
| **Stock Brokerage** (#29) | StockMarket | MobileApp, EmailAlert, TradingBot | Price change |
| **Pub-Sub** (#11) | Topic/PubSubManager | RegisteredSubscriber instances | Message published |
| **Chat** (#37) | ChatRoom | UserConnections | New message in room |
| **Metrics** (#75) | MetricCollector | DashboardUpdater, AlertEvaluator, LogWriter | Metric recorded |

## Observer vs Pub-Sub

| | Observer | Pub-Sub |
|---|---|---|
| **Coupling** | Subject knows observers (via interface) | Publisher and subscriber don't know each other |
| **Delivery** | Direct (in-process) | Via broker (Kafka, Redis, in-memory bus) |
| **Failure** | One slow observer blocks others | Async queue decouples |
| **LLD fit** | In-process notification, small scale | Cross-service, large scale |

## Common Interview Traps

| Trap | Why | Fix |
|---|---|---|
| Forgetting observer removal | Memory leak (observer holds reference to subject) | Provide \`removeObserver\`; weak references |
| Blocking in observer callback | Slow observer delays all others | Use async notification (event queue) |
| Notification order dependency | Observers assume specific order | Observers should be order-independent |
| Observing the same subject twice | Double processing | Check before adding |

## 3-Minute Revision Card

- Observer = subject notifies observers when state changes. Decoupled via interface.
- Push (send data) vs Pull (observer fetches). Push is simpler for common data.
- Java: \`java.util.Observer\` is deprecated — write your own or use \`PropertyChangeListener\`.
- Safety: \`CopyOnWriteArrayList\` or synchronize iteration to avoid ConcurrentModificationException.
- LLD: notification systems, live updates, event-driven flows, stock ticker.`;
