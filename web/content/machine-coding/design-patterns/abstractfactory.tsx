import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Abstract Factory Pattern";
export const summary = "Walkthrough of the Abstract Factory Pattern design pattern.";

export const content: ProblemContent = {
  slug: "abstractfactory",
  title: "Abstract Factory Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>When you have FAMILIES of related objects that must be used together (e.g., "dark theme" = DarkButton + DarkPanel + DarkText). You don't want <code>DarkButton</code> mixed with <code>LightPanel</code>. Abstract Factory lets you create entire families through one interface.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When Simple Factory Isn't Enough",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Simple Factory creates one product. Abstract Factory creates a PRODUCT FAMILY (multiple related products).</p>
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
// A cross-platform UI theme manager supporting Dark and Light skins
// consistently.
//
// WHERE THE PATTERN FITS IN:
// ThemeFactory acts as the Abstract Factory. DarkThemeFactory and
// LightThemeFactory are Concrete Factories creating matching Button and
// Checkbox products.
// ────────────────────────────────────────────────────────────────────────────
// --- Product interfaces ---
interface Button { void render(); }
interface Checkbox { void render(); }
interface ThemeFactory {
    Button createButton();
    Checkbox createCheckbox();
}

// --- Dark theme family ---
class DarkButton implements Button {
    public void render() { System.out.println("  [DarkButton] Rendered with dark bg"); }
}

class DarkCheckbox implements Checkbox {
    public void render() { System.out.println("  [DarkCheckbox] Rendered dark"); }
}

class DarkThemeFactory implements ThemeFactory {
    public Button createButton() { return new DarkButton(); }
    public Checkbox createCheckbox() { return new DarkCheckbox(); }
}

// --- Light theme family ---
class LightButton implements Button {
    public void render() { System.out.println("  [LightButton] Rendered with light bg"); }
}

class LightCheckbox implements Checkbox {
    public void render() { System.out.println("  [LightCheckbox] Rendered light"); }
}

class LightThemeFactory implements ThemeFactory {
    public Button createButton() { return new LightButton(); }
    public Checkbox createCheckbox() { return new LightCheckbox(); }
}

class Application {
    private final Button button;
    private final Checkbox checkbox;
    public Application(ThemeFactory factory) {
        button = factory.createButton();
        checkbox = factory.createCheckbox();
    }
    void render() {
        button.render();
        checkbox.render();
    }
}

public class Main {
    public static void main(String[] args) {
        // Choose family once — all products are consistent
        Application app = new Application(new DarkThemeFactory());
        app.render();
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: DEVICE PARTS FACTORY (Apple vs Samsung Charger & Screen) ───
// WHAT WE ARE IMPLEMENTING:
// A device component supplier manufacturing Apple vs Samsung charger and
// screen parts.
//
// WHERE THE PATTERN FITS IN:
// DeviceFactory is the Abstract Factory interface. AppleFactory and
// SamsungFactory represent Concrete Factories manufacturing matching Charger
// and Screen products.
// ────────────────────────────────────────────────────────────────────────────
interface Charger { void charge(); }
interface Screen { void display(); }

interface DeviceFactory {
    Charger createCharger();
    Screen createScreen();
}

class AppleCharger implements Charger {
    public void charge() { System.out.println("Charging with Lightning cable"); }
}
class AppleScreen implements Screen {
    public void display() { System.out.println("Displaying Retina screen"); }
}
class AppleFactory implements DeviceFactory {
    public Charger createCharger() { return new AppleCharger(); }
    public Screen createScreen() { return new AppleScreen(); }
}

class SamsungCharger implements Charger {
    public void charge() { System.out.println("Fast charging with USB-C"); }
}
class SamsungScreen implements Screen {
    public void display() { System.out.println("Displaying AMOLED screen"); }
}
class SamsungFactory implements DeviceFactory {
    public Charger createCharger() { return new SamsungCharger(); }
    public Screen createScreen() { return new SamsungScreen(); }
}

public class Main {
    public static void main(String[] args) {
        DeviceFactory factory = new AppleFactory();
        Charger charger = factory.createCharger();
        Screen screen = factory.createScreen();
        charger.charge();
        screen.display();
    }
}`
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Abstract Factory vs Factory Method",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Aspect", "Factory Method", "Abstract Factory" ]}
            rows={[
            {
              "Aspect": "**Creates**",
              "Factory Method": "One product type",
              "Abstract Factory": "A family of products"
            },
            {
              "Aspect": "**Interface**",
              "Factory Method": "Single `create()` method",
              "Abstract Factory": "Multiple creation methods"
            },
            {
              "Aspect": "**Extension**",
              "Factory Method": "New subclass for new product",
              "Abstract Factory": "New factory for new family"
            },
            {
              "Aspect": "**Use in LLD**",
              "Factory Method": "Parking spot, chess piece",
              "Abstract Factory": "UI toolkit, cross-platform widgets"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where This Appears in LLD",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Rare in typical machine coding. Use it when a problem explicitly asks for "themes," "skins," "cross-platform support," or "multiple rendering styles."</p>
        </div>
      ),
    }
  ],
};
