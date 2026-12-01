import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Bridge Pattern";
export const summary = "Bridge splits a class that varies in two independent ways into an abstraction and an implementation joined by composition, so each side grows without multiplying subclasses. Reach for it when you can name two dimensions of variation, such as remote types and device types, and want to combine any pair at runtime.";

export const content: ProblemContent = {
  slug: "bridge",
  title: "Bridge Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Bridge applies when a class varies along two independent dimensions. Take different <code>Remote</code> types (Basic, Advanced) and different <code>Device</code> types (TV, Radio, Projector). Without Bridge you would write <code>BasicTVRemote</code>, <code>AdvancedTVRemote</code>, <code>BasicRadioRemote</code> and <code>AdvancedRadioRemote</code>, and every new device or remote type multiplies the number of classes.</p>
          <p>Bridge separates the abstraction (the remote) from the implementation (the device) and links them by composition. With 2 remotes and 3 devices you write 2 + 3 = 5 classes instead of 2 x 3 = 6, and the gap widens quickly as either side grows.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Bridge vs Adapter",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Both patterns put one interface between a client and another class, so they look alike in a class diagram. The difference is intent and timing. Bridge is planned up front so two sides can vary, while Adapter is applied afterwards to make an existing class fit.</p>
          <ContentTable
            headers={[ "Aspect", "Bridge", "Adapter" ]}
            rows={[
            {
              "Aspect": "**Purpose**",
              "Bridge": "Decouple abstraction from implementation",
              "Adapter": "Make incompatible interfaces work together"
            },
            {
              "Aspect": "**When**",
              "Bridge": "Designed upfront to allow variation on both sides",
              "Adapter": "Applied afterwards to integrate existing or legacy code"
            },
            {
              "Aspect": "**Structure**",
              "Bridge": "Abstraction HAS-A implementation",
              "Adapter": "Client expects Target, Adapter wraps Adaptee"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Bridge Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>No problem blueprint builds a full Bridge with a hierarchy of refined abstractions. Most problems vary along only one dimension, and that is handled by the <Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy Pattern</Link>.</p>
          <p>The closest case is the <Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link>, where the output format and the output destination vary on separate axes. <code>TextFormatter</code> and <code>JsonFormatter</code> implement <code>LogFormatter</code>, <code>ConsoleSink</code> and <code>FileSink</code> implement <code>LogSink</code>, and <code>AsyncLogManager</code> combines one formatter with any number of sinks by composition. There is no <code>JsonConsoleLogger</code> style class for each pair. The problem describes this as Strategy because the manager is never subclassed into refined abstractions, so read it as the Bridge idea in a lighter form.</p>
          <p>In an interview, reach for Bridge when you can name two lists of variants and the prompt implies every combination should work, for example notification types crossed with delivery channels or shapes crossed with renderers.</p>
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
// Remote controls that work with any device, here a TV and a Radio.
//
// WHERE THE PATTERN FITS IN:
// Remote is the Abstraction, refined by BasicRemote and AdvancedRemote. Device
// is the Implementation interface. TV and Radio are the concrete
// Implementations. Either side can grow without touching the other.
// ────────────────────────────────────────────────────────────────────────────
// --- Implementation interface ---
interface Device {
    void powerOn();
    void powerOff();
    void setVolume(int percent);
}

// --- Concrete implementations ---
class TV implements Device {
    public void powerOn() { System.out.println("  [TV] Powered on"); }
    public void powerOff() { System.out.println("  [TV] Powered off"); }
    public void setVolume(int percent) { System.out.println("  [TV] Volume set to " + percent); }
}

class Radio implements Device {
    public void powerOn() { System.out.println("  [Radio] Powered on"); }
    public void powerOff() { System.out.println("  [Radio] Powered off"); }
    public void setVolume(int percent) { System.out.println("  [Radio] Volume set to " + percent); }
}

// --- Abstraction (uses Device via bridge) ---
abstract class Remote {
    protected Device device;
    public Remote(Device device) { this.device = device; }
    abstract void togglePower();
    abstract void volumeUp();
    abstract void volumeDown();
}

class BasicRemote extends Remote {
    private boolean isOn = false;
    private int volume = 50;

    public BasicRemote(Device device) { super(device); }

    void togglePower() {
        if (isOn) { device.powerOff(); isOn = false; }
        else { device.powerOn(); isOn = true; }
    }

    void volumeUp() { device.setVolume(++volume); }
    void volumeDown() { device.setVolume(--volume); }
}

class AdvancedRemote extends Remote {
    private boolean isOn = false;
    private int volume = 50;

    public AdvancedRemote(Device device) { super(device); }

    void togglePower() { isOn = !isOn; System.out.println(isOn ? "  [Remote] On" : "  [Remote] Off"); }
    void volumeUp() { device.setVolume(++volume); }
    void volumeDown() { device.setVolume(--volume); }
    void mute() { device.setVolume(0); volume = 0; }
}

public class Main {
    public static void main(String[] args) {
        // Abstraction (Remote) decoupled from Implementation (Device)
        Remote basicTV = new BasicRemote(new TV());
        Remote advancedRadio = new AdvancedRemote(new Radio());

        basicTV.togglePower();     // TV powered on
        basicTV.volumeUp();        // TV volume 51

        advancedRadio.togglePower();
        advancedRadio.volumeUp();  // Radio volume 51
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: PAYMENT GATEWAY BRIDGE ──────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A checkout that pairs a payment type with a gateway processor. Only Card and
// Stripe are written out, a UPI type or another gateway would be one new class.
//
// WHERE THE PATTERN FITS IN:
// PaymentType is the Abstraction, refined by CardPayment. PaymentProcessor is
// the Implementation interface, implemented by StripeProcessor.
// ────────────────────────────────────────────────────────────────────────────
interface PaymentProcessor { void process(double amount); }

abstract class PaymentType {
    protected PaymentProcessor processor;
    protected PaymentType(PaymentProcessor p) { this.processor = p; }
    public abstract void pay(double amount);
}

class CardPayment extends PaymentType {
    public CardPayment(PaymentProcessor p) { super(p); }
    public void pay(double amount) { processor.process(amount); }
}

class StripeProcessor implements PaymentProcessor {
    public void process(double amount) { System.out.println("Stripe card payment processed: " + amount); }
}

public class Main {
    public static void main(String[] args) {
        PaymentProcessor stripe = new StripeProcessor();
        PaymentType payment = new CardPayment(stripe);
        payment.pay(100.50);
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
