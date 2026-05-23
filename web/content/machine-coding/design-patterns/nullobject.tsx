import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Null Object Pattern";
export const summary = "Walkthrough of the Null Object Pattern design pattern.";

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
          <p>Instead of returning <code>null</code> and forcing the caller to check <code>if (x != null)</code>, return a "null object" that implements the same interface with no-op behavior.</p>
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
// A telemetry pipeline using safe, do-nothing fallbacks to prevent manual
// null-checks.
//
// WHERE THE NULL OBJECT FITS IN:
// Logger is the abstraction. RealLogger is the active logging component.
// NullLogger acts as the Null Object acting as a safe, silent NOP.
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
        // No-op — silently discard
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

        // Without logging — pass NullLogger, no null checks needed
        new ReportService(new NullLogger()).generateReport();
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: EMPTY ROUTER FALLBACK ─────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A network router fallback ensuring safe request routing even during network
// gateway disconnects.
//
// WHERE THE NULL OBJECT FITS IN:
// Router is the interface. RealRouter routes calls. NullRouter is the Null
// Object doing NOP safe handling.
// ────────────────────────────────────────────────────────────────────────────
interface Router { void route(String destination); }

class RealRouter implements Router {
    public void route(String dest) { System.out.println("Routing client to " + dest); }
}

class NullRouter implements Router {
    public void route(String dest) { /* Safe mock NOP */ }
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
