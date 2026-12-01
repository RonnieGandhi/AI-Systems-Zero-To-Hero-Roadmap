import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Template Method Pattern";
export const summary = "The Template Method pattern fixes the sequence of an algorithm in a base class and lets subclasses override only the steps that vary. Use it when several variants share the same overall flow, such as parse, validate, save and notify, and the order must never be changed by a variant.";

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
          <p>You have an algorithm with a fixed sequence of steps, but some steps vary across implementations. Template Method puts the invariant skeleton in a base class method, usually marked <code>final</code>, and lets subclasses override only the specific steps. The base class decides when each step runs, so no subclass can reorder or skip the shared parts.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Template Method vs Strategy",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Template Method and <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> both let behavior vary while the surrounding code stays the same. Template Method does it with inheritance and fixes the order of the steps. Strategy does it with composition and swaps the whole algorithm.</p>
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
      type: "additional-considerations",
      title: "Where Template Method Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Only one problem in this set uses the idea, and it uses a hook based variant and not subclass overrides. The honest takeaway is that few problems need Template Method, because most variation here is handled with Strategy and composition.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/55-unit-testing-framework" className="content-internal-link">Unit Testing Framework</Link> fixes the skeleton inside <code>TestRunner.run</code>. It runs the <code>@BeforeAll</code> methods once, then for every test it creates a fresh instance, runs the <code>@Before</code> methods, runs the test body, and runs the <code>@After</code> methods in a <code>finally</code> block. The <code>@AfterAll</code> methods run last. Annotated methods in the user's test class play the role of the overridable steps, and the runner, not the test class, owns the order.</li>
          </ul>
          <p>Compare this with the textbook version in the code below, where an abstract class declares the steps and subclasses override them. The runner reaches the same goal through reflection and annotations, which suits a framework that must accept classes it has never seen.</p>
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
// A data processor with a fixed parse, validate, save and notify skeleton,
// where CSV and JSON each supply their own steps.
//
// WHERE THE TEMPLATE METHOD FITS IN:
// DataProcessor is the Abstract Class and process() is the final template
// method. CsvProcessor and JsonProcessor are the Concrete Classes. The abstract
// methods are required steps. onError and notifyComplete are optional hooks
// and JsonProcessor overrides only notifyComplete.
// ────────────────────────────────────────────────────────────────────────────
abstract class DataProcessor {
    // Template method, defines the skeleton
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

    // Hook, optional override
    protected void onError(String data) {
        System.out.println("  [Default] Logged error");
    }

    // Hook, optional override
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
// A hot beverage routine that always boils water, brews and pours, while the
// brewing step is left to each subclass.
//
// WHERE THE TEMPLATE METHOD FITS IN:
// BeverageMaker is the Abstract Class and makeBeverage() is the final template
// method. TeaMaker is the Concrete Class that implements the abstract brew()
// step. There are no optional hooks here.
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
