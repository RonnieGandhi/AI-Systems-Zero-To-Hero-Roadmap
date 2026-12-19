import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Null Object Pattern";
export const summary = "Null Object replaces a null reference with a real object that implements the same interface and does nothing, so callers can use it without checking for null. Reach for it when a collaborator is optional and the right behavior for its absence is simply to do nothing, such as a disabled logger.";

export const content: ProblemContent = {
  slug: "nullobject",
  title: "Null Object Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A method that returns <code>null</code> forces every caller to remember <code>if (x != null)</code>, and one forgotten check becomes a <code>NullPointerException</code>. Null Object removes the check by returning a real object that implements the same interface and does nothing, so the caller treats the absent case exactly like the present one.</p>
          <p>Use it only when doing nothing is the correct behavior for the missing collaborator. If the absence is an error that the caller must hear about, fail loudly instead of hiding it behind a silent object.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Null Object Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> uses a real null object. <code>NullSink</code> implements <code>LogSink</code> with a <code>write</code> that does nothing, and <code>Logger</code> substitutes it whenever no sink is passed in.</p>
          <p>That removes every null check from <code>Logger.log</code>, because it always calls <code>sink.write</code> on a valid object. A logger built with just a name, a level and a formatter is safe to call and silently discards its lines, which the driver demonstrates in Java, TypeScript and Python. <code>NullSink</code> holds no state, so the Java and TypeScript versions share a single instance.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>Both tabs follow the same shape, an interface with a real implementation and a null implementation. In the first tab <code>ReportService</code> calls a <code>Logger</code> without ever checking it, and passing <code>NullLogger</code> instead of <code>ConsoleLogger</code> silences the output. The second tab does the same for a <code>Router</code>.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A report service that logs through a Logger and never null-checks it,
// because a do-nothing logger can be passed in when logging is off.
//
// WHERE THE NULL OBJECT FITS IN:
// Logger is the abstraction. ConsoleLogger is the real logger that prints.
// NullLogger is the Null Object that silently discards. ReportService is the
// client that treats both the same.
// ────────────────────────────────────────────────────────────────────────────
// --- Interface ---
interface Logger {
    void log(String message);
}

// --- Real ---
class ConsoleLogger implements Logger {
    public void log(String message) {
        System.out.println("  [LOG] " + message);
    }
}

// --- Null Object ---
class NullLogger implements Logger {
    public void log(String message) {
        // No-op, silently discard
    }
}

// --- Client that never checks for null ---
class ReportService {
    private final Logger logger;

    public ReportService(Logger logger) {
        this.logger = logger;
    }

    public void generateReport() {
        // Business logic...
        logger.log("Report generated");
    }
}

public class Main {
    public static void main(String[] args) {
        // With logging
        new ReportService(new ConsoleLogger()).generateReport();

        // Without logging, pass NullLogger so no null checks are needed
        new ReportService(new NullLogger()).generateReport();
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: EMPTY ROUTER FALLBACK ─────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A Router with a real implementation and a do-nothing one that can stand in
// when no router is available. Main calls both directly to show the contrast.
//
// WHERE THE NULL OBJECT FITS IN:
// Router is the interface. RealRouter prints where it routes the client.
// NullRouter is the Null Object whose route does nothing.
// ────────────────────────────────────────────────────────────────────────────
interface Router { void route(String destination); }

class RealRouter implements Router {
    public void route(String dest) { System.out.println("Routing client to " + dest); }
}

class NullRouter implements Router {
    public void route(String dest) { /* No-op, silently ignore */ }
}

public class Main {
    public static void main(String[] args) {
        Router real = new RealRouter();
        Router fallback = new NullRouter();
        real.route("Server A");
        fallback.route("Server B");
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
