import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Adapter Pattern";
export const summary = "Walkthrough of the Adapter Pattern design pattern.";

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
          <p>You have an existing class with an interface that doesn't match what your client expects. You can't modify the existing class. Adapter wraps it with the interface your client needs.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Adapter Variants",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Variant", "How", "When"]}
            rows={[
              {
                "Variant": "**Class Adapter**",
                "How": "Multiple inheritance (Java: implementing interface while extending adaptee)",
                "When": "When adaptee's interface is fixed and you control the adapter class"
              },
              {
                "Variant": "**Object Adapter**",
                "How": "Composition (adapter holds a reference to adaptee)",
                "When": "More flexible, preferred"
              },
              {
                "Variant": "**Two-Way Adapter**",
                "How": "Adapter works as both target and adaptee",
                "When": "Unusual, rarely needed"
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
          <RichText>
            <ul>
            <li>**Notification Service**: Adapter for Twilio, SendGrid, APNS — all implement <code>NotificationChannel</code></li>
            <li>**External API integration** in any problem: wrap legacy or third-party interfaces</li>
            <li>**DB connection**: Wrap JDBC, Redis, file-system with a <code>DataStore</code> interface</li>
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
