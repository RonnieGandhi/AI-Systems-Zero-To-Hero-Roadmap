import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Decorator Pattern";
export const summary = "A decorator wraps an object behind the same interface and adds behavior before or after delegating to it, so features stack at runtime instead of multiplying subclasses. Reach for it when optional add-ons such as logging, encryption, tracking or condiments must combine in any order.";

export const content: ProblemContent = {
  slug: "decorator",
  title: "Decorator Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You need to add responsibilities to an object at runtime without modifying its class. Subclassing every combination does not scale. With N optional features such as a timestamp, JSON formatting and encryption, covering every combination needs up to 2^N subclasses. A decorator wraps the original object behind the same interface and adds its behavior before or after delegating, so the caller cannot tell a wrapped object from a plain one.</p>
          <p>A decorator is easy to confuse with the <Link prefetch={false} href="/machine-coding/design-patterns/proxy" className="content-internal-link">Proxy Pattern</Link>, since both wrap an object behind its own interface. The difference is intent. A decorator adds behavior and is stacked by the caller, while a proxy controls access to the object it stands in for.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Decorator vs Inheritance",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Both approaches can add features to a class, but they differ in when the combination is fixed and how many classes you must write. The table compares them on the four points that matter most in a design.</p>
          <ContentTable
            headers={[ "Aspect", "Inheritance", "Decorator" ]}
            rows={[
            {
              "Aspect": "**Number of classes**",
              "Inheritance": "Up to 2^N combination classes",
              "Decorator": "N decorators plus 1 component"
            },
            {
              "Aspect": "**Flexibility**",
              "Inheritance": "Static (compile-time)",
              "Decorator": "Dynamic (runtime-composable)"
            },
            {
              "Aspect": "**Stacking**",
              "Inheritance": "One fixed parent chain, so features cannot be mixed freely",
              "Decorator": "Stack any combination in any order"
            },
            {
              "Aspect": "**Transparency**",
              "Inheritance": "Callers must pick the right subclass for each variant",
              "Decorator": "Same interface, so callers treat wrapped and plain objects alike"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Decorator Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems really contain a decorator chain. Each line names the classes that play the component and decorator roles so you can compare them with the Java examples below.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/26-coffee-machine" className="content-internal-link">Coffee Machine</Link> is the classic case. <code>Beverage</code> is the component, <code>Espresso</code> and <code>Americano</code> are the base drinks, and <code>MilkDecorator</code>, <code>SugarDecorator</code> and <code>SyrupDecorator</code> extend <code>BeverageDecorator</code> to add a surcharge. Asking the outermost wrapper for its cost recurses down the chain, so no <code>EspressoWithMilkAndSugar</code> class is needed.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> treats <code>SendableNotification</code> as the component. <code>NotificationDecorator</code> wraps it, and <code>EncryptedNotificationDecorator</code> and <code>TrackingNotificationDecorator</code> change what <code>getContent</code> returns, so encryption and tracking stack in any order.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/108-hit-counter" className="content-internal-link">Hit Counter</Link> is a small example with no stacking. <code>MonotonicClock</code> implements <code>Clock</code>, wraps another <code>Clock</code> and raises any reading that went backwards to the highest second seen, so every counter gets never-backwards time without changing the clock it wraps.</li>
          </ul>
          <p>The same idea appears outside these problems as HTTP middleware, where auth, logging and rate limiting each wrap the next handler. A plain logger with timestamp, JSON and encryption layers, as in the first Java example below, is another common interview form.</p>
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
// A logger that gains timestamp, JSON and encryption layers at runtime by
// wrapping, with no subclass per combination.
//
// WHERE THE DECORATOR FITS IN:
// Logger is the Component. SimpleLogger is the Concrete Component.
// LoggerDecorator is the base Decorator. TimestampDecorator, JsonDecorator and
// EncryptionDecorator are the Concrete Decorators.
// ────────────────────────────────────────────────────────────────────────────
// --- Component ---
interface Logger {
    void log(String message);
}

// --- Concrete component ---
class SimpleLogger implements Logger {
    public void log(String message) {
        System.out.println(message);
    }
}

// --- Base decorator ---
abstract class LoggerDecorator implements Logger {
    protected final Logger wrapped;

    public LoggerDecorator(Logger wrapped) { this.wrapped = wrapped; }

    public void log(String message) {
        wrapped.log(message);  // Default: delegate
    }
}

// --- Concrete decorators ---
class TimestampDecorator extends LoggerDecorator {
    public TimestampDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        super.log("[2025-01-15 10:30:00] " + message);
    }
}

class JsonDecorator extends LoggerDecorator {
    public JsonDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        super.log("{\\"message\\": \\"" + message + "\\", \\"level\\": \\"INFO\\"}");
    }
}

class EncryptionDecorator extends LoggerDecorator {
    public EncryptionDecorator(Logger wrapped) { super(wrapped); }

    public void log(String message) {
        String encrypted = "encrypted(" + message + ")";
        super.log(encrypted);
    }
}

public class Main {
    public static void main(String[] args) {
        // Compose decorators at runtime
        Logger logger = new TimestampDecorator(
                          new JsonDecorator(
                            new EncryptionDecorator(
                              new SimpleLogger())));

        logger.log("User login successful");
        // The outermost decorator runs first, so the timestamp is added first and
        // the encryption wraps the whole JSON text last.
        // Output: encrypted({"message": "[2025-01-15 10:30:00] User login successful", "level": "INFO"})
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: HTML TEXT FORMATTING DECORATOR ────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// Plain text wrapped by a formatting decorator that adds bold tags. More
// styles would be more decorators.
//
// WHERE THE DECORATOR FITS IN:
// Text is the Component interface. PlainText is the Concrete Component.
// TextDecorator represents the base Decorator, while BoldText acts as a
// Concrete Decorator.
// ────────────────────────────────────────────────────────────────────────────
interface Text { String format(); }

class PlainText implements Text {
    private final String val;
    public PlainText(String val) { this.val = val; }
    public String format() { return val; }
}

abstract class TextDecorator implements Text {
    protected Text text;
    public TextDecorator(Text t) { this.text = t; }
}

class BoldText extends TextDecorator {
    public BoldText(Text t) { super(t); }
    public String format() { return "<b>" + text.format() + "</b>"; }
}

public class Main {
    public static void main(String[] args) {
        Text plain = new PlainText("Hello World");
        Text bold = new BoldText(plain);
        System.out.println(bold.format());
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
