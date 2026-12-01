import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Proxy Pattern";
export const summary = "A proxy is a stand-in that has the same interface as a real object and controls access to it, by loading it lazily, checking permissions, caching results or guarding the call. Reach for it when you need to add control around an object without changing the object or its callers.";

export const content: ProblemContent = {
  slug: "proxy",
  title: "Proxy Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Sometimes you need to control access to an object without changing the object itself. A proxy is a surrogate with the same interface as the real object, so callers cannot tell the difference. It does some work before or after it delegates to the real object, such as loading it lazily, checking access, logging, caching results or reaching it across a network.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Proxy vs Decorator",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>A proxy and a decorator both wrap an object that has the same interface, so they look alike in code. The difference is intent. A proxy controls access to its subject, and a decorator adds behavior to it.</p>
          <ContentTable
            headers={["Aspect", "Proxy", "Decorator"]}
            rows={[
              {
                "Aspect": "**Purpose**",
                "Proxy": "Control access, manage lifecycle",
                "Decorator": "Add behavior"
              },
              {
                "Aspect": "**Creates real object?**",
                "Proxy": "Usually (virtual proxy)",
                "Decorator": "No (receives it)"
              },
              {
                "Aspect": "**Interface**",
                "Proxy": "Same as real subject",
                "Decorator": "Same as wrapped component"
              },
              {
                "Aspect": "**Transparency**",
                "Proxy": "Client may or may not know it's a proxy",
                "Decorator": "Client usually doesn't know"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Proxy Types",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Proxies are named after the kind of control they add. Most designs need only one or two of these.</p>
          <ContentTable
            headers={["Type", "What It Does", "LLD Use"]}
            rows={[
              {
                "Type": "**Virtual Proxy**",
                "What It Does": "Lazy initialization that defers expensive object creation",
                "LLD Use": "Large images, DB connections"
              },
              {
                "Type": "**Protection Proxy**",
                "What It Does": "Controls access based on permissions",
                "LLD Use": "Auth/Access Control"
              },
              {
                "Type": "**Logging Proxy**",
                "What It Does": "Logs every call to the real object",
                "LLD Use": "Debugging, auditing"
              },
              {
                "Type": "**Caching Proxy**",
                "What It Does": "Caches results of expensive operations",
                "LLD Use": "Cache aside pattern"
              },
              {
                "Type": "**Remote Proxy**",
                "What It Does": "Represents an object in a different address space",
                "LLD Use": "RPC, gRPC stubs"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Proxy Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Only one problem in this set needs a proxy, because most LLD problems hand the real object to callers directly. It is a guard that stops a call from reaching its target.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> stands in front of an unreliable remote call, like a protection proxy. Callers send the call to <code>CircuitBreaker.execute(supplier, fallback)</code>. While the state object (<code>ClosedState</code>, <code>OpenState</code> or <code>HalfOpenState</code>) refuses the call, the breaker runs the <code>fallback</code> and never touches the real operation. One difference from the textbook form is that the real call arrives as a <code>Supplier</code> argument, so the breaker does not implement the same interface as the service it protects.</li>
          </ul>
          <p>Two other problems wrap an object that has the same interface, but both add behavior and so are decorators and not proxies. <Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> stacks <code>EncryptedNotificationDecorator</code> and <code>TrackingNotificationDecorator</code> around a <code>SendableNotification</code>. <Link prefetch={false} href="/machine-coding/problems/108-hit-counter" className="content-internal-link">Hit Counter</Link> wraps its <code>Clock</code> in a <code>MonotonicClock</code> that raises a backwards reading to the highest second seen. Compare them with the <Link prefetch={false} href="/machine-coding/design-patterns/decorator" className="content-internal-link">Decorator Pattern</Link> page to see where the line falls.</p>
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
// An image that is slow to load from disk, shown through two proxies. One
// delays the load until the first display and one blocks non-admin users.
//
// WHERE THE PROXY FITS IN:
// Image is the Subject. RealImage is the Real Subject with the expensive load.
// ProxyImage is the Virtual Proxy that creates the RealImage lazily.
// ProtectedImageProxy is the Protection Proxy that checks the role and then
// delegates to a ProxyImage.
// ────────────────────────────────────────────────────────────────────────────
// --- Subject ---
interface Image {
    void display();
}

// --- Real subject ---
class RealImage implements Image {
    private final String filename;

    public RealImage(String filename) {
        this.filename = filename;
        loadFromDisk();  // Expensive operation
    }

    private void loadFromDisk() {
        System.out.println("  [RealImage] Loading " + filename + " from disk...");
        try { Thread.sleep(500); } catch (InterruptedException ignored) {}
    }

    public void display() {
        System.out.println("  [RealImage] Displaying " + filename);
    }
}

// --- Proxy (virtual proxy, lazy load) ---
class ProxyImage implements Image {
    private final String filename;
    private RealImage realImage;

    public ProxyImage(String filename) { this.filename = filename; }

    public void display() {
        if (realImage == null) {
            realImage = new RealImage(filename);  // Lazy initialization
        }
        realImage.display();
    }
}

// --- Protection proxy ---
class ProtectedImageProxy implements Image {
    private final ProxyImage proxyImage;
    private final String filename;
    private final String userRole;

    public ProtectedImageProxy(String filename, String userRole) {
        this.proxyImage = new ProxyImage(filename);
        this.filename = filename;
        this.userRole = userRole;
    }

    public void display() {
        if (!userRole.equals("ADMIN")) {
            System.out.println("  [Proxy] Access denied: " + userRole + " cannot view " + filename);
            return;
        }
        proxyImage.display();
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("--- Virtual Proxy (lazy load) ---");
        Image img = new ProxyImage("photo.jpg");
        System.out.println("Image created — no loading yet");
        img.display();  // Loads only now

        System.out.println("\\n--- Protection Proxy ---");
        Image protectedImg = new ProtectedImageProxy("confidential.png", "USER");
        protectedImg.display();  // Denied

        Image adminImg = new ProtectedImageProxy("confidential.png", "ADMIN");
        adminImg.display();  // Allowed
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ACCESS CONTROL PROTECTION PROXY ──────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A role check in front of a secured resource, where only an admin may fetch
// the files.
//
// WHERE THE PROXY FITS IN:
// AccessControl is the Subject. RealAccess is the Real Subject.
// ProtectionProxy is the Protection Proxy that checks the role before
// delegating to RealAccess.
// ────────────────────────────────────────────────────────────────────────────
interface AccessControl { void requestResource(); }

class RealAccess implements AccessControl {
    public void requestResource() { System.out.println("Fetching secured files..."); }
}

class ProtectionProxy implements AccessControl {
    private final RealAccess realAccess = new RealAccess();
    private final String userRole;
    public ProtectionProxy(String role) { this.userRole = role; }
    public void requestResource() {
        if ("ADMIN".equalsIgnoreCase(userRole)) {
            realAccess.requestResource();
        } else {
            System.out.println("Access Denied: Admin role required.");
        }
    }
}

public class Main {
    public static void main(String[] args) {
        AccessControl adminProxy = new ProtectionProxy("ADMIN");
        AccessControl userProxy = new ProtectionProxy("USER");
        adminProxy.requestResource();
        userProxy.requestResource();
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
