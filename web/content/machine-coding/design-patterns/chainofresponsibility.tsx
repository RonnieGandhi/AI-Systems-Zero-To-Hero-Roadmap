import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Chain of Responsibility Pattern";
export const summary = "Walkthrough of the Chain of Responsibility Pattern design pattern.";

export const content: ProblemContent = {
  slug: "chainofresponsibility",
  title: "Chain of Responsibility Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have a sequence of processing steps. Each step handles the request or passes it to the next handler. The client doesn't know which handler eventually processes it — it just sends the request into the chain.</p>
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
// A server logs dispatcher routing message blocks to Info, Warning, and Error
// listeners.
//
// WHERE THE HANDLER FITS IN:
// LoggerHandler is the Handler base class. InfoLogger and ErrorLogger are
// Concrete Handlers delegating messages down the chain using .setNext().
// ────────────────────────────────────────────────────────────────────────────
// --- Handler ---
abstract class LogHandler {
    protected LogHandler next;

    public LogHandler setNext(LogHandler next) {
        this.next = next;
        return next;
    }

    public abstract void handle(String message, int level);
}

// --- Concrete handlers ---
class DebugLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 10) {
            System.out.println("  [DEBUG] " + message);
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

class InfoLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 20) {
            System.out.println("  [INFO] " + message);
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

class ErrorLogHandler extends LogHandler {
    public void handle(String message, int level) {
        if (level <= 30) {
            System.out.println("  [ERROR] " + message + " ⚠");
        } else if (next != null) {
            next.handle(message, level);
        }
    }
}

// --- Client builds the chain ---
public class Main {
    public static void main(String[] args) {
        LogHandler chain = new DebugLogHandler();
        chain.setNext(new InfoLogHandler())
             .setNext(new ErrorLogHandler());

        // Client just calls handle on the head of chain
        chain.handle("Starting system", 10);    // DEBUG
        chain.handle("User logged in", 20);      // INFO
        chain.handle("Payment failed!", 30);      // ERROR
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: SUPPORT ESCALATION CHAIN ───────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A support ticket dispatcher routing issues based on customer tier and
// escalation rules.
//
// WHERE THE HANDLER FITS IN:
// SupportHandler is the Handler base class. Tier1Support and Tier2Support
// represent Concrete Handlers processing or forwarding tickets.
// ────────────────────────────────────────────────────────────────────────────
abstract class SupportHandler {
    protected SupportHandler next;
    public void setNext(SupportHandler n) { this.next = n; }
    public abstract void handleRequest(int severity);
}

class Tier1Support extends SupportHandler {
    public void handleRequest(int severity) {
        if (severity <= 1) System.out.println("Tier 1 handled ticket.");
        else if (next != null) next.handleRequest(severity);
    }
}

class Tier2Support extends SupportHandler {
    public void handleRequest(int severity) {
        System.out.println("Tier 2 handled ticket.");
    }
}

public class Main {
    public static void main(String[] args) {
        SupportHandler t1 = new Tier1Support();
        SupportHandler t2 = new Tier2Support();
        t1.setNext(t2);
        
        t1.handleRequest(1);
        t1.handleRequest(2);
    }
}`
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Chain of Responsibility Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Problem", "Chain", "Handlers" ]}
            rows={[
            {
              "Problem": "**Logger** (#15)",
              "Chain": "LogHandler chain",
              "Handlers": "DEBUG → INFO → ERROR"
            },
            {
              "Problem": "**Notification** (#18)",
              "Chain": "PriorityChannel chain",
              "Handlers": "High → Medium → Low priority handlers"
            },
            {
              "Problem": "**Fraud Detection** (#49)",
              "Chain": "Rule chain",
              "Handlers": "Amount check → Location check → Velocity check → Block"
            },
            {
              "Problem": "**Validation** (many)",
              "Chain": "Validator chain",
              "Handlers": "NotNull → Format → Uniqueness → Business rules"
            },
            {
              "Problem": "**Moderation** (#80)",
              "Chain": "Content check chain",
              "Handlers": "Text filter → Image scan → Human review"
            }
            ]}
          />
        </div>
      ),
    }
  ],
};
