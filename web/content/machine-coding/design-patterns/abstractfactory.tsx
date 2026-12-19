import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Abstract Factory Pattern";
export const summary = "Abstract Factory creates a whole family of related objects through one interface, so products that must be used together, such as a dark theme's button and checkbox, can never be mixed with another family's. Reach for it when a problem asks for themes, skins or cross platform variants that each need several matching parts.";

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
          <p>Use Abstract Factory when you have families of related objects that must be used together. A dark theme, for example, is a <code>DarkButton</code>, a <code>DarkPanel</code> and a <code>DarkText</code>, and you never want a <code>DarkButton</code> mixed with a <code>LightPanel</code>.</p>
          <p>Abstract Factory lets you create an entire family through one interface. The client picks a factory once, and every product it asks for from that factory belongs to the same family.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Abstract Factory vs Factory Method",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Both patterns hide which concrete class gets created, but they answer different questions. Factory Method decides which one product to build, while Abstract Factory decides which whole family to build. The <Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory Pattern</Link> page covers the simpler forms.</p>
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
              "Factory Method": "Picking one product by a type, such as the payment mode in Parking Lot or the channel in Notification Service",
              "Abstract Factory": "UI toolkits and cross platform widgets, which none of the problems here need"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When Simple Factory Isn't Enough",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A simple factory has one creation method and returns one kind of product, such as a payment object chosen by a type. It cannot promise that two products belong together, because each call is independent.</p>
          <p>An Abstract Factory has one creation method per product, such as <code>createButton()</code> and <code>createCheckbox()</code>, and each concrete factory returns products from a single family. The structure itself keeps the family consistent. The cost is that adding a new kind of product, for example a <code>createSlider()</code>, means changing the interface and every concrete factory, while adding a new family needs only one new factory class.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where This Appears in LLD",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> uses a real Abstract Factory. <code>VehicleFamilyFactory</code> declares <code>createSpot</code> and <code>createPricing</code>, and <code>MotorcycleFamilyFactory</code>, <code>CarFamilyFactory</code> and <code>TruckFamilyFactory</code> each return a matching pair. The motorcycle family makes a motorcycle <code>ParkingSpot</code> with a $2 per hour <code>HourlyPricing</code>, the car family a compact spot at $5, and the truck family a large spot at $12.</p>
          <p><code>ParkingLot.provisionSpot</code> takes one family, adds its spot to a floor, and registers its pricing under that spot type. Checkout then looks up the fee rule from the spot the vehicle used, so a spot and its rate always match. The driver provisions three families on one floor and shows the car and the motorcycle paying different fees.</p>
          <p>The other factories in the problems create a single kind of product, so they are simple factories with no second related product to keep consistent.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> also has a <code>PaymentFactory</code> whose <code>createPayment</code> returns a cash, card or UPI <code>Payment</code> for a given type.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> has an <code>ExpenseSplitStrategyFactory</code> that returns the equal, exact or percent split strategy for a <code>SplitType</code>.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> has a <code>ChannelFactory</code> that returns the SMS, email or push <code>NotificationChannel</code> for a <code>ChannelType</code>.</li>
          </ul>
          <p>Reach for Abstract Factory when a prompt explicitly asks for themes, skins, cross platform support or multiple rendering styles, or when two objects must change together as the parking lot does here.</p>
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
        // Choose the family once, so every product matches it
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
    }
  ],
};
