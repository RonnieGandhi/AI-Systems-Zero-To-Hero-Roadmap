import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Decorator Pattern";
export const summary = "Walkthrough of the Decorator Pattern design pattern.";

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
          <p>You need to add responsibilities to an object dynamically without modifying the original class. Subclassing every combination is explosive (BaseLogger + TimestampLogger + JSONLogger + EncryptionLogger = 2^N classes). Decorator wraps the original and adds behavior transparently.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Decorator vs Inheritance",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Aspect", "Inheritance", "Decorator" ]}
            rows={[
            {
              "Aspect": "**Number of classes**",
              "Inheritance": "2^N combinators (explosive)",
              "Decorator": "N decorators + 1 component"
            },
            {
              "Aspect": "**Flexibility**",
              "Inheritance": "Static (compile-time)",
              "Decorator": "Dynamic (runtime-composable)"
            },
            {
              "Aspect": "**Stacking**",
              "Inheritance": "Can't stack multiple features",
              "Decorator": "Stack any combination"
            },
            {
              "Aspect": "**Transparency**",
              "Inheritance": "New subclass per variant",
              "Decorator": "Same interface, transparent wrapping"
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
          <RichText>
            <ul>
            <li>**Logger (#15)**: Add timestamp, log level, JSON format, encryption — stack decorators</li>
            <li>**Notification (#18)**: Add retry, batching, throttling, encryption as decorators around base channel</li>
            <li>**Middleware** (many): HTTP middleware wrapping request handler (auth → logging → rate limit → handler)</li>
            <li>**Pizza/Coffee customization** (classic LLD example, not in problem list but commonly asked): size + toppings as decorators</li>
          </ul>
          </RichText>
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
// A database stream writer wrapping files with Compression and Encryption
// layers at runtime.
//
// WHERE THE DECORATOR FITS IN:
// DataStream is the Component. FileDataStream is the Concrete Component.
// DataStreamDecorator is the base Decorator class wrapped by
// EncryptionDecorator.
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
        super.log("{"message": "" + message + "", "level": "INFO"}");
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
        // Output: [2025-01-15 10:30:00] {"message": "encrypted(User login successful)", "level": "INFO"}
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: HTML TEXT FORMATTING DECORATOR ────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// An HTML email body compiler wrapping plain text with formatting decorators
// (bold, italic).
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
