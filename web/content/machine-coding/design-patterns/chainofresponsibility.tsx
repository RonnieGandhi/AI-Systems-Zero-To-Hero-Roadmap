import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Chain of Responsibility Pattern";
export const summary = "Chain of Responsibility passes a request along a line of handlers, and each one either handles it or hands it to the next, so the sender never needs to know which handler acts. Reach for it when several steps could handle a request, their order matters, and you want to add or reorder steps without touching the caller.";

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
          <p>You have a sequence of processing steps, and each step either handles the request or passes it to the next handler. The client does not know which handler eventually processes the request. It just sends the request into the chain.</p>
          <p>This removes a long <code>if</code> and <code>else</code> ladder from the caller. Each handler owns one decision, and adding a new step means linking one more handler instead of editing the ladder.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Chain of Responsibility Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Only two problems build a chain, so there are fewer examples than for most patterns. Each row names the classes in the Java blueprint.</p>
          <ContentTable
            headers={[ "Problem", "Chain", "Handlers" ]}
            rows={[
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/13-atm-machine" className="content-internal-link">ATM Machine</Link>,
              "Chain": "`CashDispenseChain` links its handlers with `setNext`, the classic linked form",
              "Handlers": "`NoteDispenser` for 100, then 50, then 20. Each takes as many notes as fit and passes the remaining amount to the next, and the chain fails only if the last one cannot cover it"
            },
            {
              "Problem": <Link prefetch={false} href="/machine-coding/problems/88-review-system" className="content-internal-link">Review & Rating System</Link>,
              "Chain": "`ReviewManager` keeps an ordered list of `SpamFilter`s, the list form of the pattern",
              "Handlers": "`ContentDuplicationFilter`, then `VelocityAbuseFilter`. The first filter to flag a review stops the run and marks the review as spam"
            }
            ]}
          />
          <p>Three problems are sometimes described as chains but are not. The <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> checks one minimum level, the <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> routes through a priority queue and a routing strategy, and the <Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules Engine</Link> runs every rule and combines weighted scores. In that last case no rule hands the request on, because all of them always run, which makes it a <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link> style design.</p>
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
// A log dispatcher that sends each message to the first handler whose level
// limit covers it: Debug up to 10, Info up to 20, Error up to 30.
//
// WHERE THE HANDLER FITS IN:
// LogHandler is the Handler base class. DebugLogHandler, InfoLogHandler and
// ErrorLogHandler are Concrete Handlers that either print or pass the message
// to the next handler linked with setNext().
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
// A support desk that escalates a ticket by severity. Tier 1 takes severity 1
// and anything higher is forwarded to Tier 2.
//
// WHERE THE HANDLER FITS IN:
// SupportHandler is the Handler base class. Tier1Support and Tier2Support are
// Concrete Handlers. Tier1Support handles or forwards, Tier2Support is the end
// of the chain and handles everything it receives.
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
    }
  ],
};
