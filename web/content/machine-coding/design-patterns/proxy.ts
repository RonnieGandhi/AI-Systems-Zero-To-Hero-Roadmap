export const title = "Proxy Pattern";
export const summary = "| | |";
export const content = `# Proxy Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — control access to an object |
| **Appears in** | Lazy loading (virtual proxy), Access control (protection proxy), Logging (logging proxy), Caching (cache proxy), API rate limiting |

## What Problem It Solves

You need to control access to an object. The proxy acts as a surrogate, doing something before/after delegating to the real object — lazy loading, access control, logging, caching, or remote communication.

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from abc import ABC, abstractmethod
import time

class Image(ABC):
    @abstractmethod
    def display(self): pass

class RealImage(Image):
    def __init__(self, filename: str):
        self.filename = filename
        self._load()

    def _load(self):
        print(f"  [RealImage] Loading {self.filename} from disk...")
        time.sleep(0.1)

    def display(self):
        print(f"  [RealImage] Displaying {self.filename}")

class ProxyImage(Image):
    def __init__(self, filename: str):
        self.filename = filename
        self._real = None

    def display(self):
        if self._real is None:
            self._real = RealImage(self.filename)  # Lazy load
        self._real.display()

class ProtectedProxyImage(Image):
    def __init__(self, filename: str, role: str):
        self._proxy = ProxyImage(filename)
        self._role = role

    def display(self):
        if self._role != "ADMIN":
            print(f"  [Proxy] Access denied for {self._role}")
            return
        self._proxy.display()

if __name__ == "__main__":
    img = ProxyImage("photo.jpg")
    print("Proxy created — no loading yet")
    img.display()

    ProtectedProxyImage("secret.png", "USER").display()   # Denied
    ProtectedProxyImage("secret.png", "ADMIN").display()  # Allowed
// @c++
#include <iostream>
#include <memory>

class Image {
public:
    virtual void display() = 0;
    virtual ~Image() = default;
};

class RealImage : public Image {
    std::string filename;
public:
    RealImage(const std::string& f) : filename(f) {
        std::cout << "  [Real] Loading " << filename << "\n";
    }
    void display() override { std::cout << "  [Real] Displaying " << filename << "\n"; }
};

class ProxyImage : public Image {
    std::string filename;
    std::unique_ptr<RealImage> real;
public:
    ProxyImage(const std::string& f) : filename(f), real(nullptr) {}
    void display() override {
        if (!real) real = std::make_unique<RealImage>(filename);
        real->display();
    }
};

int main() {
    ProxyImage img("photo.jpg");
    img.display();  // loads + displays
    return 0;
}
<!-- @endtabs -->

## Proxy Types

| Type | What It Does | LLD Use |
|---|---|---|
| **Virtual Proxy** | Lazy initialization — defers expensive object creation | Large images, DB connections |
| **Protection Proxy** | Controls access based on permissions | Auth/Access Control |
| **Logging Proxy** | Logs every call to the real object | Debugging, auditing |
| **Caching Proxy** | Caches results of expensive operations | Cache aside pattern |
| **Remote Proxy** | Represents an object in a different address space | RPC, gRPC stubs |

## Proxy vs Decorator

| | Proxy | Decorator |
|---|---|---|
| **Purpose** | Control access, manage lifecycle | Add behavior |
| **Creates real object?** | Usually (virtual proxy) | No (receives it) |
| **Interface** | Same as real subject | Same as wrapped component |
| **Transparency** | Client may or may not know it's a proxy | Client usually doesn't know |

## 3-Minute Revision Card

- Proxy = surrogate that controls access to another object
- Virtual proxy: lazy load (create real object only when needed)
- Protection proxy: check permissions before delegating
- Proxy implements the SAME interface as the real subject — client is unaware
- LLD: lazy loading, access control, caching, logging around existing objects`;
