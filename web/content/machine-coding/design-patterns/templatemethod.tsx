import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Template Method Pattern";
export const summary = "Walkthrough of the Template Method Pattern design pattern.";

export const content: ProblemContent = {
  slug: "templatemethod",
  title: "Template Method Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have an algorithm with a fixed sequence of steps, but some steps vary across implementations. Template Method puts the invariant skeleton in the base class and allows subclasses to override specific steps.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Template Method vs Strategy",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Aspect", "Template Method", "Strategy"]}
            rows={[
              {
                "Aspect": "**Scope**",
                "Template Method": "Algorithm skeleton with fixed steps",
                "Strategy": "Entire algorithm interchangeable"
              },
              {
                "Aspect": "**Control**",
                "Template Method": "Base class controls the sequence",
                "Strategy": "Context delegates entire algorithm"
              },
              {
                "Aspect": "**Variation**",
                "Template Method": "Override specific steps",
                "Strategy": "Replace entire algorithm"
              },
              {
                "Aspect": "**Inheritance**",
                "Template Method": "Yes (subclass overrides)",
                "Strategy": "No (composition)"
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
// A continuous software delivery compiler specifying strict testing,
// building, and deployment pipelines.
//
// WHERE THE TEMPLATE METHOD FITS IN:
// BuildPipeline is the Abstract Class defining the template method
// runPipeline(). JavaBuildPipeline represents a Concrete Class customizing
// compiling.
// ────────────────────────────────────────────────────────────────────────────
abstract class DataProcessor {
    // Template method — defines the skeleton
    public final void process(String data) {
        System.out.println("\\n=== Processing " + getProcessorName() + " ===");
        String parsed = parse(data);
        boolean valid = validate(parsed);
        if (!valid) {
            System.out.println("  Validation failed — aborting");
            onError(data);
            return;
        }
        save(parsed);
        notifyComplete(parsed);
    }

    // Steps subclasses must implement
    protected abstract String getProcessorName();
    protected abstract String parse(String data);
    protected abstract boolean validate(String data);
    protected abstract void save(String data);

    // Hook — optional override
    protected void onError(String data) {
        System.out.println("  [Default] Logged error");
    }

    // Hook — optional override
    protected void notifyComplete(String data) {
        System.out.println("  [Default] Notification sent");
    }
}

class CsvProcessor extends DataProcessor {
    protected String getProcessorName() { return "CSV"; }
    protected String parse(String data) { return data.replace(",", " | "); }
    protected boolean validate(String data) { return data != null && !data.isEmpty(); }
    protected void save(String data) { System.out.println("  [CSV] Saved: " + data); }
}

class JsonProcessor extends DataProcessor {
    protected String getProcessorName() { return "JSON"; }
    protected String parse(String data) { return "[Parsed JSON]: " + data; }
    protected boolean validate(String data) { return data != null && data.startsWith("{"); }
    protected void save(String data) { System.out.println("  [JSON] Stored: " + data); }
    protected void notifyComplete(String data) { System.out.println("  [JSON] Published to event bus"); }
}

public class Main {
    public static void main(String[] args) {
        DataProcessor csv = new CsvProcessor();
        csv.process("a,b,c");

        DataProcessor json = new JsonProcessor();
        json.process("{\\"key\\": \\"value\\"}");
        json.process("invalid");  // Validation fails
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: DRINK MAKER PIPELINE ────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A hot beverage assembly line enforcing boiling water and pouring guidelines
// while leaving brewing custom.
//
// WHERE THE TEMPLATE METHOD FITS IN:
// BeverageMaker is the Abstract Class. TeaMaker acts as a Concrete Class
// implementing the custom brew() hook.
// ────────────────────────────────────────────────────────────────────────────
abstract class BeverageMaker {
    public final void makeBeverage() {
        boilWater();
        brew();
        pourInCup();
    }
    private void boilWater() { System.out.println("Water boiled."); }
    private void pourInCup() { System.out.println("Beverage poured."); }
    protected abstract void brew();
}

class TeaMaker extends BeverageMaker {
    protected void brew() { System.out.println("Steeping tea leaves."); }
}

public class Main {
    public static void main(String[] args) {
        BeverageMaker maker = new TeaMaker();
        maker.makeBeverage();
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
