import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Bridge Pattern";
export const summary = "Walkthrough of the Bridge Pattern design pattern.";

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
          <p>When you have TWO orthogonal dimensions of variation. Example: different <code>Remote</code> types (Basic, Advanced) and different <code>Device</code> types (TV, Radio, Projector). Without Bridge, you'd create classes like <code>BasicTVRemote</code>, <code>AdvancedTVRemote</code>, <code>BasicRadioRemote</code>, <code>AdvancedRadioRemote</code> — combinatorial explosion. Bridge separates abstraction (remote) from implementation (device).</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Bridge vs Adapter",
      icon: "⚖",
      content: (
        <div className="stack-md">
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
              "Adapter": "Used to integrate existing/legacy code"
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
// A smart home network coupling multiple remote controllers with various home
// TVs.
//
// WHERE THE PATTERN FITS IN:
// RemoteControl is the Abstraction. TV is the Implementation interface.
// Concrete classes like SonyTV and SamsungTV implement it independently.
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
// A checkout system matching different payment methods (Card, UPI) with
// various gateway processors.
//
// WHERE THE PATTERN FITS IN:
// PaymentType acts as the Abstraction. PaymentProcessor acts as the
// Implementation interface.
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
