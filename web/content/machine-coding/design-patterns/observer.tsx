import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Observer Pattern";
export const summary = "Observer lets a subject notify any number of registered observers when its state changes, without knowing who they are or what they do. Reach for it when one event must trigger several independent reactions, such as dashboards, alerts and audit logs, and the next reaction should be addable without touching the code that raises the event.";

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
          <p>When one object changes, several dependent objects need to find out. If the changing object, called the subject, called each dependent directly, it would have to know every one of them by name and would need an edit whenever a new one appeared.</p>
          <p>Observer removes that coupling. The subject (the publisher) keeps a list of observers (the subscribers) behind one small interface and calls each of them when something happens. Adding a new reaction means writing one new observer and registering it, and the subject never changes.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Observer vs Pub-Sub",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Observer and Pub-Sub both let one producer reach many consumers, but they differ in where the wiring lives. In Observer the subject holds the list and calls each observer directly inside one process. In Pub-Sub a broker sits between the two sides, so neither side knows the other. The <Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Pub-Sub System (Kafka-lite)</Link> problem builds the broker version, where producers call <code>publish</code> on a topic and consumer groups later <code>poll</code> from their committed offset.</p>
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
          <p>Most Observer bugs come from how long observers live and in what order they run, not from the structure of the pattern itself.</p>
          <ContentTable
            headers={["Trap", "Why", "Fix"]}
            rows={[
              {
                "Trap": "Forgetting observer removal",
                "Why": "The subject holds a strong reference to every observer, so one that is never removed can never be garbage collected. This is the lapsed listener leak",
                "Fix": "Provide `removeObserver` and consider weak references when observers are shorter lived than the subject"
              },
              {
                "Trap": "Blocking in observer callback",
                "Why": "Notification runs on the caller's thread, so a slow observer delays every observer after it and the code that triggered the change",
                "Fix": "Hand the work to an event queue or an executor"
              },
              {
                "Trap": "Notification order dependency",
                "Why": "One observer quietly assumes another has already run",
                "Fix": "Make every observer independent of the order"
              },
              {
                "Trap": "Observing the same subject twice",
                "Why": "The observer is called twice per event, which means double processing",
                "Fix": "Check for an existing registration before adding"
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
          <p>The pattern comes in three common shapes, and the choice depends on what observers need to receive and when they need to receive it.</p>
          <ContentTable
            headers={["Variant", "How", "When"]}
            rows={[
              {
                "Variant": "**Pull**",
                "How": "The subject says only that something changed and each observer calls back to fetch the data it needs",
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
                "When": "You want to decouple in time as well as in code, as Kafka or Redis pub/sub does"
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
          <p>Each of these problems has a subject that holds a list of observers behind an interface and calls them when something happens. The class names below are the ones in the Java blueprint of each problem, so you can compare them with the code tabs further down this page.</p>
          <ContentTable
            headers={["Problem", "Subject", "Observers", "Notification Trigger"]}
            rows={[
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/17-cricbuzz-scoreboard" className="content-internal-link">Cricbuzz Scoreboard</Link>,
                "Subject": "`MatchScorecard`",
                "Observers": "`WebDashboardObserver` and `FantasySportsObserver`, both implementing `ScoreObserver`",
                "Notification Trigger": "`recordBall` finishes updating the score and the projection, then pushes the full snapshot to every observer"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link>,
                "Subject": "`OrderBook`",
                "Observers": "`TransactionLogger`, implementing `TradeObserver`",
                "Notification Trigger": "`matchOrders` pairs a bid with an ask and calls `onTradeExecuted` for each trade"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/37-discord-slack" className="content-internal-link">Discord / Slack (Messaging)</Link>,
                "Subject": "`Channel`",
                "Observers": "`UserSession`, implementing `MessageSubscriber`",
                "Notification Trigger": "`publish` stores the message and then calls `onMessage` on every active subscriber"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/105-text-editor-undo-redo" className="content-internal-link">Text Editor with Undo and Redo</Link>,
                "Subject": "`TextEditor`",
                "Observers": "`StatusBar`, implementing `EditorObserver`",
                "Notification Trigger": "Every edit and cursor move, and every undo or redo that changes anything, calls `onChange` with the text and the caret"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/109-helpdesk-ticketing" className="content-internal-link">Helpdesk Ticketing System</Link>,
                "Subject": "`SlaTracker`",
                "Observers": "`EscalationObserver`, implementing `SlaListener`",
                "Notification Trigger": "`tick` finds a deadline that is due and calls `onSlaEvent` for an at-risk or breached ticket"
              },
              {
                "Problem": <Link prefetch={false} href="/machine-coding/problems/110-restaurant-reservation" className="content-internal-link">Restaurant Reservation System</Link>,
                "Subject": "`Restaurant`",
                "Observers": "`ConsoleListener`, implementing `ReservationListener`",
                "Notification Trigger": "`emit` reports a booking that was confirmed, rejected, waitlisted, cancelled or promoted"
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
          <p>The first tab is a stock market subject that pushes each price change to a mobile app, an email alert and a trading bot, all behind the <code>StockObserver</code> interface. The second tab is the smallest version of the same shape, an event manager that calls every registered listener.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A stock market that pushes each price change to a mobile app, an email
// alert and a trading bot.
//
// WHERE THE OBSERVER FITS IN:
// StockMarket is the Subject. StockObserver is the Observer interface.
// MobileApp, EmailAlertService and TradingBot are the Concrete Observers.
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
// The smallest version of the pattern, an event manager that calls every
// registered listener when an event is triggered.
//
// WHERE THE OBSERVER FITS IN:
// EventManager is the Subject. Observer is the listener interface.
// SystemLogger is the only Concrete Observer and it prints each event.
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
