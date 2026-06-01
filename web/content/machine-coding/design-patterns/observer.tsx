import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Observer Pattern";
export const summary = "Walkthrough of the Observer Pattern design pattern.";

export const content: ProblemContent = {
  slug: "observer",
  title: "Observer Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>When one object changes, multiple dependent objects need to be notified. You don't want the subject to know about every observer. Observer decouples the subject (publisher) from observers (subscribers).</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Observer vs Pub-Sub",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Aspect", "Observer", "Pub-Sub"]}
            rows={[
              {
                "Aspect": "**Coupling**",
                "Observer": "Subject knows observers (via interface)",
                "Pub-Sub": "Publisher and subscriber don't know each other"
              },
              {
                "Aspect": "**Delivery**",
                "Observer": "Direct (in-process)",
                "Pub-Sub": "Via broker (Kafka, Redis, in-memory bus)"
              },
              {
                "Aspect": "**Failure**",
                "Observer": "One slow observer blocks others",
                "Pub-Sub": "Async queue decouples"
              },
              {
                "Aspect": "**LLD fit**",
                "Observer": "In-process notification, small scale",
                "Pub-Sub": "Cross-service, large scale"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Common Interview Traps",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Trap", "Why", "Fix"]}
            rows={[
              {
                "Trap": "Forgetting observer removal",
                "Why": "Memory leak (observer holds reference to subject)",
                "Fix": "Provide `removeObserver`; weak references"
              },
              {
                "Trap": "Blocking in observer callback",
                "Why": "Slow observer delays all others",
                "Fix": "Use async notification (event queue)"
              },
              {
                "Trap": "Notification order dependency",
                "Why": "Observers assume specific order",
                "Fix": "Observers should be order-independent"
              },
              {
                "Trap": "Observing the same subject twice",
                "Why": "Double processing",
                "Fix": "Check before adding"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Observer Variants",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Variant", "How", "When"]}
            rows={[
              {
                "Variant": "**Pull**",
                "How": "Subject notifies \"something changed\"; observers call back to get data",
                "When": "Observers need different data subsets"
              },
              {
                "Variant": "**Push**",
                "How": "Subject sends full data with notification",
                "When": "Observers need the same data"
              },
              {
                "Variant": "**Async (Event Bus)**",
                "How": "Uses a message queue between subject and observers",
                "When": "Decouple in time, not just space (Kafka/Redis pub/sub)"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Observer Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Problem", "Subject", "Observers", "Notification Trigger"]}
            rows={[
              {
                "Problem": "**Notification Service** (#18)",
                "Subject": "NotificationManager",
                "Observers": "EmailHandler, SMSHandler, PushHandler",
                "Notification Trigger": "New notification created"
              },
              {
                "Problem": "**Live Comments** (#73)",
                "Subject": "CommentStream",
                "Observers": "WebSocketPush, CacheUpdater, AnalyticsTracker",
                "Notification Trigger": "New comment posted"
              },
              {
                "Problem": "**Stock Brokerage** (#29)",
                "Subject": "StockMarket",
                "Observers": "MobileApp, EmailAlert, TradingBot",
                "Notification Trigger": "Price change"
              },
              {
                "Problem": "**Pub-Sub** (#11)",
                "Subject": "Topic/PubSubManager",
                "Observers": "RegisteredSubscriber instances",
                "Notification Trigger": "Message published"
              },
              {
                "Problem": "**Chat** (#37)",
                "Subject": "ChatRoom",
                "Observers": "UserConnections",
                "Notification Trigger": "New message in room"
              },
              {
                "Problem": "**Metrics** (#75)",
                "Subject": "MetricCollector",
                "Observers": "DashboardUpdater, AlertEvaluator, LogWriter",
                "Notification Trigger": "Metric recorded"
              }
            ]}
          />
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
// An online store inventory monitor alerting waiting buyers immediately when
// an out-of-stock item is replenished.
//
// WHERE THE OBSERVER FITS IN:
// Subject is the Observable (e.g., Product). Observer is the Subscriber
// interface. Customer classes act as Concrete Observers.
// ────────────────────────────────────────────────────────────────────────────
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
        System.out.println("  [MobileApp " + name + "] " + symbol + " now $" + price);
    }
}

class EmailAlertService implements StockObserver {
    public void update(String symbol, double price) {
        if (price > 500) {
            System.out.println("  [EMAIL ALERT] " + symbol + " crossed $500 at $" + price);
        }
    }
}

class TradingBot implements StockObserver {
    public void update(String symbol, double price) {
        if (price < 50) {
            System.out.println("  [TradingBot] Buying " + symbol + " at $" + price);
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
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: SYSTEM EVENT OBSERVER ──────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A system-level hardware monitor notifying logs dispatchers about diagnostic
// warnings like low disk space.
//
// WHERE THE OBSERVER FITS IN:
// EventManager acts as the Subject. Observer is the listener contract.
// SystemLogger acts as a Concrete Observer.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface Observer { void update(String eventType); }

class EventManager {
    private final List<Observer> observers = new ArrayList<>();
    public void addListener(Observer o) { observers.add(o); }
    public void triggerEvent(String type) {
        for (Observer o : observers) o.update(type);
    }
}

class SystemLogger implements Observer {
    public void update(String eventType) { System.out.println("Logger: handling event " + eventType); }
}

public class Main {
    public static void main(String[] args) {
        EventManager em = new EventManager();
        em.addListener(new SystemLogger());
        em.triggerEvent("Disk_Full");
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
