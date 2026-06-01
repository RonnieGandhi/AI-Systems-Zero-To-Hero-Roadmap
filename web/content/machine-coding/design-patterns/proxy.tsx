import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Proxy Pattern";
export const summary = "Walkthrough of the Proxy Pattern design pattern.";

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
          <p>You need to control access to an object. The proxy acts as a surrogate, doing something before/after delegating to the real object — lazy loading, access control, logging, caching, or remote communication.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Proxy vs Decorator",
      icon: "⚖",
      content: (
        <div className="stack-md">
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
          <ContentTable
            headers={["Type", "What It Does", "LLD Use"]}
            rows={[
              {
                "Type": "**Virtual Proxy**",
                "What It Does": "Lazy initialization — defers expensive object creation",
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
// A network video-loading gateway implementing an internal cache wrapper
// around a slow cloud storage SDK.
//
// WHERE THE PROXY FITS IN:
// VideoService is the Subject. RealVideoService is the Real Subject.
// ProxyVideoService is the Cache Proxy controlling access and caching
// results.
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

// --- Proxy (virtual proxy — lazy load) ---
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
    private final String userRole;

    public ProtectedImageProxy(String filename, String userRole) {
        this.proxyImage = new ProxyImage(filename);
        this.userRole = userRole;
    }

    public void display() {
        if (!userRole.equals("ADMIN")) {
            System.out.println("  [Proxy] Access denied: " + userRole + " cannot view " + proxyImage);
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
// A security interceptor regulating access to administrative database control
// panels.
//
// WHERE THE PROXY FITS IN:
// AccessControl is the Subject. RealAccess is the Real Subject.
// ProtectionProxy is the Protection Proxy checking roles before delegating
// actions.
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
