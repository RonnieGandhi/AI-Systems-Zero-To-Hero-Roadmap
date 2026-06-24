import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Prototype Pattern";
export const summary = "Walkthrough of the Prototype Pattern design pattern.";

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
          <p>Creating a copy of an object is expensive (DB query, network call) or complex (deep graph of nested objects). Instead of re-creating from scratch, clone an existing instance and modify what's different.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Shallow vs Deep Copy",
      icon: "⚖",
      content: (
        <div className="stack-md">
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
              "Deep": "Safe — independent"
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
      title: "Where Prototype Appears in LLD",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**Cache (#31)**: Clone a cached response instead of re-fetching</li>
            <li>**Document Editor** (not in problems, but common): Duplicate shapes/objects</li>
            <li>**Config (#15)**: Clone default config, modify specific values</li>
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
// A user authorization registry copying pre-configured permission templates
// (Admin, Guest).
//
// WHERE THE PATTERN FITS IN:
// UserPrototype is the Prototype interface declaring clone(). AdminPrototype
// and GuestPrototype are Concrete Prototypes cloned dynamically.
// ────────────────────────────────────────────────────────────────────────────
// --- Prototype interface ---
interface ClonableDocument<T> {
    T clone();
}

// --- Concrete prototype ---
class ReportDocument implements ClonableDocument<ReportDocument> {
    private final String title;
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

    // Private copy constructor — the actual prototype mechanism
    private ReportDocument(ReportDocument source) {
        this.title = source.title;
        this.author = source.author;
        this.sections = new java.util.ArrayList<>(source.sections);  // Deep copy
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
        // Expensive creation — happens once
        ReportDocument template = new ReportDocument("Annual Report", "Default");

        // Cheap clones — customize each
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
// A game engine level generator spawning duplicate waves of Orc and Dragon
// monsters.
//
// WHERE THE PATTERN FITS IN:
// MonsterPrototype defines the prototype contract. Orc and Dragon are
// Concrete Prototypes cloned dynamically at runtime.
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
