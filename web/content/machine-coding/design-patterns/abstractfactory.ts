export const title = "Abstract Factory Pattern";
export const summary = "| | |";
export const content = `# Abstract Factory Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — used when families of related products must be created together |
| **Appears in** | UI themes (dark/light), cross-platform components, vehicle part families |

## What Problem It Solves

When you have FAMILIES of related objects that must be used together (e.g., "dark theme" = DarkButton + DarkPanel + DarkText). You don't want \`DarkButton\` mixed with \`LightPanel\`. Abstract Factory lets you create entire families through one interface.

## When Simple Factory Isn't Enough

Simple Factory creates one product. Abstract Factory creates a PRODUCT FAMILY (multiple related products).

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from abc import ABC, abstractmethod

class Button(ABC):     @abstractmethod
    def render(self): pass
class Checkbox(ABC):  @abstractmethod
    def render(self): pass
class ThemeFactory(ABC):
    @abstractmethod
    def create_button(self) -> Button: pass
    @abstractmethod
    def create_checkbox(self) -> Checkbox: pass

class DarkButton(Button):
    def render(self): print("  [DarkButton] Rendered dark")
class DarkCheckbox(Checkbox):
    def render(self): print("  [DarkCheckbox] Rendered dark")
class DarkThemeFactory(ThemeFactory):
    def create_button(self): return DarkButton()
    def create_checkbox(self): return DarkCheckbox()

class LightButton(Button):
    def render(self): print("  [LightButton] Rendered light")
class LightCheckbox(Checkbox):
    def render(self): print("  [LightCheckbox] Rendered light")
class LightThemeFactory(ThemeFactory):
    def create_button(self): return LightButton()
    def create_checkbox(self): return LightCheckbox()

class Application:
    def __init__(self, factory: ThemeFactory):
        self.button = factory.create_button()
        self.checkbox = factory.create_checkbox()
    def render(self):
        self.button.render()
        self.checkbox.render()

app = Application(DarkThemeFactory())
app.render()
// @c++
#include <iostream>
#include <memory>

class Button { public: virtual void render() = 0; virtual ~Button() = default; };
class Checkbox { public: virtual void render() = 0; virtual ~Checkbox() = default; };

class DarkButton : public Button { public: void render() override { std::cout << "  [DarkButton]\n"; } };
class DarkCheckbox : public Checkbox { public: void render() override { std::cout << "  [DarkCheckbox]\n"; } };
class LightButton : public Button { public: void render() override { std::cout << "  [LightButton]\n"; } };
class LightCheckbox : public Checkbox { public: void render() override { std::cout << "  [LightCheckbox]\n"; } };

class ThemeFactory {
public:
    virtual std::unique_ptr<Button> createButton() = 0;
    virtual std::unique_ptr<Checkbox> createCheckbox() = 0;
    virtual ~ThemeFactory() = default;
};

class DarkFactory : public ThemeFactory {
    std::unique_ptr<Button> createButton() override { return std::make_unique<DarkButton>(); }
    std::unique_ptr<Checkbox> createCheckbox() override { return std::make_unique<DarkCheckbox>(); }
};

int main() {
    DarkFactory factory;
    auto btn = factory.createButton();
    auto cb = factory.createCheckbox();
    btn->render();
    cb->render();
    return 0;
}
<!-- @endtabs -->

## Abstract Factory vs Factory Method

| | Factory Method | Abstract Factory |
|---|---|---|
| **Creates** | One product type | A family of products |
| **Interface** | Single \`create()\` method | Multiple creation methods |
| **Extension** | New subclass for new product | New factory for new family |
| **Use in LLD** | Parking spot, chess piece | UI toolkit, cross-platform widgets |

## Where This Appears in LLD

Rare in typical machine coding. Use it when a problem explicitly asks for "themes," "skins," "cross-platform support," or "multiple rendering styles."

## 3-Minute Revision Card

- Abstract Factory = family of related products (not just one)
- One factory per family (DarkThemeFactory, LightThemeFactory)
- Client never mixes products from different families — ensures consistency
- In interviews: Factory Method solves 90% of problems. Abstract Factory is for family-level variations.`;
