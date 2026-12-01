import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Flyweight Pattern";
export const summary = "A flyweight shares the unchanging part of many similar objects so that only one copy is stored, while the part that differs per use is passed in by the caller. Reach for it when a very large number of fine-grained objects repeat the same data and memory is the cost you must cut.";

export const content: ProblemContent = {
  slug: "flyweight",
  title: "Flyweight Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Some programs create a very large number of small objects that repeat the same data. A text editor holds one object per character, and a forest simulation holds one per tree. Storing the same font or texture inside every object wastes memory. The flyweight pattern splits each object into two kinds of state and shares one of them.</p>
          <ContentTable
            headers={[ "Kind of state", "Meaning", "Where it lives" ]}
            rows={[
              { "Kind of state": "**Intrinsic**", "Meaning": "Data that is identical across many objects and never changes, such as a character and its font", "Where it lives": "Inside the shared flyweight, stored once" },
              { "Kind of state": "**Extrinsic**", "Meaning": "Data that differs per use, such as the position of one character on the page", "Where it lives": "Outside the flyweight, passed in by the caller on each call" }
            ]}
          />
          <p>A flyweight factory, which is a small <Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> with a cache, hands out the shared objects. It looks up the intrinsic state in a pool and creates a new flyweight only when that combination has not been seen before. Flyweights must be immutable, because one change would show up in every place that shares the object.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Flyweight Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Few LLD problems need a flyweight, because most interview designs hold only hundreds of objects. These two problems share data between many objects in the same spirit, and neither builds the full pool and factory shown in the examples below.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/97-shared-calendar" className="content-internal-link">Shared Calendar</Link> keeps one <code>CalendarEvent</code> for a recurring series and builds a light <code>EventOccurrence</code> for each date that a query asks about. Every occurrence points at the shared event for the title, organizer, attendees and rule, and it adds only its own start and end, which are the extrinsic state. There is no pool, since occurrences are created per query and never cached.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/104-git-version-control" className="content-internal-link">Git Version Control</Link> stores each file as a <code>Blob</code> whose key is the hash of its content. The <code>ObjectDatabase</code> map therefore holds one entry per distinct content, and every <code>Tree</code> entry refers to it by hash. Identical files across commits cost one stored object, which is the sharing half of the pattern.</li>
          </ul>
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
// A text renderer that reuses one glyph object per character, font and size
// instead of creating one object per letter on screen.
//
// WHERE THE FLYWEIGHT FITS IN:
// CharacterGlyph is the shared Flyweight with the intrinsic state (character,
// font family, font size). The position x, y and the color are extrinsic and
// are passed into render(). GlyphFactory manages flyweight reuse through its
// pool.
// ────────────────────────────────────────────────────────────────────────────
// --- Flyweight (shared intrinsic state) ---
class CharacterGlyph {
    private final char character;        // Intrinsic: shared across all instances of 'A'
    private final String fontFamily;
    private final int fontSize;

    public CharacterGlyph(char character, String fontFamily, int fontSize) {
        this.character = character;
        this.fontFamily = fontFamily;
        this.fontSize = fontSize;
    }

    public void render(int x, int y, String color) {  // Extrinsic state passed in
        System.out.println("  Render '" + character + "' at (" + x + "," + y + ") font=" + fontFamily + "/" + fontSize + " color=" + color);
    }
}

// --- Flyweight factory ---
class GlyphFactory {
    private final java.util.Map<String, CharacterGlyph> pool = new java.util.HashMap<>();

    public CharacterGlyph getGlyph(char c, String fontFamily, int fontSize) {
        String key = c + ":" + fontFamily + ":" + fontSize;
        return pool.computeIfAbsent(key, k -> new CharacterGlyph(c, fontFamily, fontSize));
    }

    public int poolSize() { return pool.size(); }
}

public class Main {
    public static void main(String[] args) {
        GlyphFactory factory = new GlyphFactory();

        // Render "HELLO": 5 characters, but 'L' appears twice and shares one glyph
        String text = "HELLO";
        int x = 0;
        for (char c : text.toCharArray()) {
            CharacterGlyph glyph = factory.getGlyph(c, "Arial", 12);
            glyph.render(x, 0, "black");
            x += 10;
        }

        System.out.println("Pool size: " + factory.poolSize() + " (instead of " + text.length() + ")");
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: PARTICLE SYSTEM GAME FLYWEIGHT ───────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A 2D game particle system where many sparks share one model and keep only
// their own position. Two particles are created here, and there is no factory,
// the same model instance is simply passed to both.
//
// WHERE THE FLYWEIGHT FITS IN:
// SharedParticleModel is the Flyweight (texture and color). Particle holds the
// extrinsic context (its x, y coordinates) plus a reference to the model.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

// Shared Flyweight State
class SharedParticleModel {
    private final String texture;
    private final String color;
    public SharedParticleModel(String texture, String color) {
        this.texture = texture;
        this.color = color;
    }
    public void draw(int x, int y) {
        System.out.println("Drawing particle (" + texture + ", " + color + ") at " + x + "," + y);
    }
}

// Extrinsic Context State
class Particle {
    private final int x, y;
    private final SharedParticleModel model;
    public Particle(int x, int y, SharedParticleModel model) {
        this.x = x;
        this.y = y;
        this.model = model;
    }
    public void render() {
        model.draw(x, y);
    }
}

public class Main {
    public static void main(String[] args) {
        SharedParticleModel model = new SharedParticleModel("star.png", "red");
        Particle p1 = new Particle(10, 20, model);
        Particle p2 = new Particle(15, 30, model);
        p1.render();
        p2.render();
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
