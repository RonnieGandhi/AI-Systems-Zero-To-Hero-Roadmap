import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Prototype Pattern";
export const summary = "The Prototype pattern creates new objects by copying an existing, fully built instance instead of constructing from scratch. Reach for it when construction is expensive or the object graph is deep, and decide up front whether the copy is shallow or deep.";

export const content: ProblemContent = {
  slug: "prototype",
  title: "Prototype Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Building some objects from scratch is expensive because it needs a database query or a network call, or it is complex because the object holds a deep graph of nested parts. The Prototype pattern avoids repeating that work. You build one instance once, then call its <code>clone()</code> method to get a new instance and change only what differs.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Shallow vs Deep Copy",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Every clone has to answer one question first. Does the copy share the nested objects of the original, or does it get its own? The table compares the two answers.</p>
          <ContentTable
            headers={[ "Aspect", "Shallow", "Deep" ]}
            rows={[
            {
              "Aspect": "**Copies**",
              "Shallow": "References only",
              "Deep": "Creates new independent objects"
            },
            {
              "Aspect": "**Risk**",
              "Shallow": "Mutations affect both original and clone",
              "Deep": "Safe because the clone is fully independent"
            },
            {
              "Aspect": "**Performance**",
              "Shallow": "Fast",
              "Deep": "Slower for deep graphs"
            },
            {
              "Aspect": "**Use when**",
              "Shallow": "Immutable children, or read-only shared state",
              "Deep": "Full isolation needed"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Prototype Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Prototype is the rarest pattern in this problem set, because most objects in an LLD problem are cheap to build with a plain constructor. No problem keeps a registry of prototype objects and clones them on demand. Two problems do copy a shared starting value into each new object, and they show the same idea at a small scale.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> keeps one array of histogram bucket boundaries. Every <code>RollupBucket</code> it creates calls <code>bucketBoundaries.clone()</code> in its constructor, so each time window owns an independent copy of the shared template.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory SQL Database</Link> copies a row with <code>row.copy()</code> on insert in its Python blueprint, and <code>get_raw_rows</code> returns copies of every row. A transaction snapshot therefore stays unchanged when the live rows change afterwards, which is a shallow copy used for isolation.</li>
          </ul>
          <p>Both are copies for safety and neither clones a configured object to customize it, so treat them as the nearest relatives of the pattern and not as full examples. The honest takeaway is that few problems need Prototype. Use it when a template object is costly to build and you need many variants of it.</p>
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
// A report template that is expensive to load once and cheap to clone, so
// each new report only changes its title.
//
// WHERE THE PATTERN FITS IN:
// ClonableDocument is the Prototype interface declaring clone(). ReportDocument
// is the Concrete Prototype and its private copy constructor does the copying.
// Main builds one template and clones it for each new report.
// ────────────────────────────────────────────────────────────────────────────
// --- Prototype interface ---
interface ClonableDocument<T> {
    T clone();
}

// --- Concrete prototype ---
class ReportDocument implements ClonableDocument<ReportDocument> {
    private String title;
    private final String author;
    private final java.util.List<String> sections;
    private final java.util.Map<String, Object> metadata;

    public ReportDocument(String title, String author) {
        this.title = title;
        this.author = author;
        this.sections = new java.util.ArrayList<>();
        this.metadata = new java.util.HashMap<>();
        // Simulated expensive load
        loadFromDatabase();
    }

    private void loadFromDatabase() {
        System.out.println("  [DB] Loading report template...");
        sections.add("Executive Summary");
        sections.add("Findings");
        sections.add("Recommendations");
        metadata.put("template", "annual");
        metadata.put("version", "v2");
    }

    // Private copy constructor, the actual prototype mechanism
    private ReportDocument(ReportDocument source) {
        this.title = source.title;
        this.author = source.author;
        this.sections = new java.util.ArrayList<>(source.sections);  // New list, the strings inside are immutable
        this.metadata = new java.util.HashMap<>(source.metadata);
    }

    public ReportDocument clone() {
        System.out.println("  [Clone] Creating copy (no DB load)");
        return new ReportDocument(this);
    }

    public void setTitle(String title) { this.title = title; }

    @Override
    public String toString() {
        return "Report{title='" + title + "', author='" + author +
               "', sections=" + sections + "}";
    }
}

public class Main {
    public static void main(String[] args) {
        // Expensive creation, happens once
        ReportDocument template = new ReportDocument("Annual Report", "Default");

        // Cheap clones, customize each
        ReportDocument report1 = template.clone();
        report1.setTitle("2024 Annual Report");

        ReportDocument report2 = template.clone();
        report2.setTitle("2025 Annual Report");

        System.out.println(report1);
        System.out.println(report2);
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: GAME MONSTER CLONING PROTOTYPE ────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A small game monster set where an Orc is cloned from an existing Orc
// instead of being built from scratch.
//
// WHERE THE PATTERN FITS IN:
// MonsterPrototype defines the prototype contract. Orc and Dragon are
// Concrete Prototypes that each copy their own field in clone(). Main only
// clones an Orc, and Dragon is shown but not cloned.
// ────────────────────────────────────────────────────────────────────────────
interface MonsterPrototype {
    MonsterPrototype clone();
    void attack();
}

class Orc implements MonsterPrototype {
    private int health;
    public Orc(int health) { this.health = health; }
    public Orc clone() { return new Orc(this.health); }
    public void attack() { System.out.println("Orc swings club! Health: " + health); }
}

class Dragon implements MonsterPrototype {
    private int firePower;
    public Dragon(int firePower) { this.firePower = firePower; }
    public Dragon clone() { return new Dragon(this.firePower); }
    public void attack() { System.out.println("Dragon breathes fire! Power: " + firePower); }
}

public class Main {
    public static void main(String[] args) {
        Orc originalOrc = new Orc(100);
        Orc clonedOrc = originalOrc.clone();
        clonedOrc.attack();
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
