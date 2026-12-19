import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Adapter Pattern";
export const summary = "Adapter wraps an existing class behind the interface your client already expects, so code you cannot change plugs into your design and the client never learns it is there. Reach for it when integrating a vendor SDK, a legacy class or any API whose method names and shapes do not match the interface you depend on.";

export const content: ProblemContent = {
  slug: "adapter",
  title: "Adapter Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have an existing class whose interface does not match what your client expects, and you cannot modify that class. It might be a vendor SDK, a legacy component or a library with different method names. Adapter wraps it with the interface your client needs.</p>
          <p>The client keeps depending on its own interface, and the adapter translates each call into the calls the existing class understands. Swapping to a different vendor later means writing one new adapter and leaving the client alone.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Adapter Variants",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>An adapter can reach the existing class through inheritance or through composition, and a rarer form works in both directions. The object adapter is the default choice because it does not tie you to the adaptee's class.</p>
          <ContentTable
            headers={["Variant", "How", "When"]}
            rows={[
              {
                "Variant": "**Class Adapter**",
                "How": "Inheritance. In Java the adapter extends the adaptee and implements the target interface",
                "When": "When the adaptee is not final and you control the adapter class"
              },
              {
                "Variant": "**Object Adapter**",
                "How": "Composition. The adapter holds a reference to the adaptee",
                "When": "More flexible and preferred, because one adapter can wrap any subclass of the adaptee"
              },
              {
                "Variant": "**Two-Way Adapter**",
                "How": "The adapter implements both the target and the adaptee interface",
                "When": "Unusual and rarely needed"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Adapter Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> is the real example. It defines a <code>NotificationChannel</code> interface with a single <code>send(n)</code>, and three vendor style clients sit behind it with deliberately incompatible shapes: <code>TwilioLikeClient.createMessage(to, body)</code>, <code>ApnsLikeClient.push(deviceToken, payloadJson)</code> and <code>SmtpLikeClient.send(from, to, subject, html)</code>.</p>
          <p>One adapter wraps each client. <code>TwilioSmsAdapter</code>, <code>ApnsPushAdapter</code> and <code>SmtpEmailAdapter</code> implement <code>NotificationChannel</code>, hold their vendor client, build the arguments that client wants (a JSON payload for APNs, a sender address, subject and HTML body for SMTP), and turn the vendor result into the boolean the service expects. The driver registers them with <code>ChannelFactory</code>, and <code>NotificationService</code> never learns that a vendor exists.</p>
          <p>In an interview, mention an adapter whenever the prompt says third-party, legacy or vendor, and keep the interface your own code depends on small. If you are the one designing both sides so they can vary independently, that is the <Link prefetch={false} href="/machine-coding/design-patterns/bridge" className="content-internal-link">Bridge Pattern</Link> instead.</p>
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
// A generic notification system integrating a legacy third-party SMS API.
//
// WHERE THE PATTERN FITS IN:
// TwilioAdapter is the Adapter. It implements the target client interface
// NotificationChannel and wraps the Adaptee TwilioService.
// ────────────────────────────────────────────────────────────────────────────
// --- Target interface (what the client expects) ---
interface NotificationChannel {
    boolean send(String recipient, String message);
}

// --- Adaptee (incompatible third-party library) ---
class TwilioService {
    public String dispatchSms(String phoneNumber, String text) {
        System.out.println("  [Twilio] Dispatching to " + phoneNumber + ": " + text);
        return "msg_" + System.currentTimeMillis();
    }
}

// --- Adapter ---
class TwilioAdapter implements NotificationChannel {
    private final TwilioService twilioService;

    public TwilioAdapter(TwilioService twilioService) {
        this.twilioService = twilioService;
    }

    public boolean send(String recipient, String message) {
        String msgId = twilioService.dispatchSms(recipient, message);
        return msgId != null;
    }
}

// --- Client ---
class NotificationService {
    private final NotificationChannel channel;

    public NotificationService(NotificationChannel channel) {
        this.channel = channel;
    }

    public void alert(String recipient, String message) {
        if (channel.send(recipient, message)) {
            System.out.println("  Alert sent successfully to " + recipient);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        NotificationChannel adapter = new TwilioAdapter(new TwilioService());
        NotificationService service = new NotificationService(adapter);
        service.alert("+1234567890", "System is down!");
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ANALYTICS SDK ADAPTER ──────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A generic tracking pipeline integrating a legacy closed-source analytics
// SDK.
//
// WHERE THE PATTERN FITS IN:
// GoogleAnalyticsAdapter is the Adapter implementing AnalyticsTracker
// (Target) and delegating internally to GoogleAnalyticsSDK (Adaptee).
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface AnalyticsTracker { void trackEvent(String name); }

// Legacy SDK with incompatible interface
class GoogleAnalyticsSDK {
    public void sendEventData(String actionName, Map<String, String> metadata) {
        System.out.println("GA Tracking event: " + actionName);
    }
}

class GoogleAnalyticsAdapter implements AnalyticsTracker {
    private final GoogleAnalyticsSDK sdk;
    public GoogleAnalyticsAdapter(GoogleAnalyticsSDK sdk) { this.sdk = sdk; }
    public void trackEvent(String name) {
        sdk.sendEventData(name, new HashMap<>());
    }
}

public class Main {
    public static void main(String[] args) {
        GoogleAnalyticsSDK gaSdk = new GoogleAnalyticsSDK();
        AnalyticsTracker tracker = new GoogleAnalyticsAdapter(gaSdk);
        tracker.trackEvent("User_Login");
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
