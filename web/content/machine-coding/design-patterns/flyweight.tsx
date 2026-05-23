import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Flyweight Pattern";
export const summary = "Walkthrough of the Flyweight Pattern design pattern.";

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
          <p>When you have a large number of fine-grained objects that share common (intrinsic) state. Instead of each object storing the same data, share the intrinsic state across instances.</p>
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
// A rendering system for forest simulations displaying millions of tree
// instances.
//
// WHERE THE FLYWEIGHT FITS IN:
// TreeModel is the shared Flyweight (intrinsic color/texture). Tree holds
// extrinsic individual data (coordinates x, y). TreeFactory manages flyweight
// reuse.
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

        // Render "HELLO" — 5 characters, but 'L' appears twice (shared)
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
// A high-performance particle engine in a 2D game displaying thousands of
// visual effect sparks.
//
// WHERE THE FLYWEIGHT FITS IN:
// SharedParticleModel is the Flyweight (color, texture). Particle contains
// the extrinsic context (coordinates).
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
