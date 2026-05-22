export const title = "Visitor Pattern";
export const summary = "| | |";
export const content = `# Visitor Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — separating algorithms from object structures |
| **Appears in** | AST processing (compilers, interpreters), XML/JSON serialization, Report generation across different entity types, File system operations (calculate size, compress, print) |

## What Problem It Solves

You have a stable set of element types (e.g., Book, Electronics, Clothing) but you want to add new operations (e.g., \`calculateTax()\`, \`generateReport()\`, \`exportToJson()\`) without modifying each element class. Visitor lets you define a new operation without changing the elements.

## The Pattern

<!-- @tabs -->
// @java
import java.util.ArrayList;
import java.util.List;

// --- Visitor interface (one visit method per element type) ---
interface ShoppingCartVisitor {
    double visit(Book book);
    double visit(Electronics electronics);
    double visit(Clothing clothing);
}

// --- Element interface ---
interface ItemElement {
    double accept(ShoppingCartVisitor visitor);
}

// --- Concrete elements (stable types) ---
class Book implements ItemElement {
    private final double price;
    private final String isbn;

    public Book(double price, String isbn) { this.price = price; this.isbn = isbn; }
    public double getPrice() { return price; }
    public String getIsbn() { return isbn; }
    public double accept(ShoppingCartVisitor visitor) { return visitor.visit(this); }
}

class Electronics implements ItemElement {
    private final double price;
    private final String brand;

    public Electronics(double price, String brand) { this.price = price; this.brand = brand; }
    public double getPrice() { return price; }
    public String getBrand() { return brand; }
    public double accept(ShoppingCartVisitor visitor) { return visitor.visit(this); }
}

class Clothing implements ItemElement {
    private final double price;
    private final String size;

    public Clothing(double price, String size) { this.price = price; this.size = size; }
    public double getPrice() { return price; }
    public String getSize() { return size; }
    public double accept(ShoppingCartVisitor visitor) { return visitor.visit(this); }
}

// --- Concrete visitor (one operation) ---
class TaxCalculator implements ShoppingCartVisitor {
    public double visit(Book book) {
        // Books: 5% tax
        double tax = book.getPrice() * 0.05;
        System.out.println("  [Tax] Book ISBN=" + book.getIsbn() + " tax=" + tax);
        return tax;
    }

    public double visit(Electronics electronics) {
        // Electronics: 18% tax (GST)
        double tax = electronics.getPrice() * 0.18;
        System.out.println("  [Tax] Electronics brand=" + electronics.getBrand() + " tax=" + tax);
        return tax;
    }

    public double visit(Clothing clothing) {
        // Clothing: 12% tax
        double tax = clothing.getPrice() * 0.12;
        System.out.println("  [Tax] Clothing size=" + clothing.getSize() + " tax=" + tax);
        return tax;
    }
}

// --- Another visitor (new operation, no element changes needed) ---
class DiscountCalculator implements ShoppingCartVisitor {
    public double visit(Book book) {
        double discount = 0;
        if (book.getPrice() > 500) discount = book.getPrice() * 0.10;
        System.out.println("  [Discount] Book discount=" + discount);
        return discount;
    }

    public double visit(Electronics electronics) {
        double discount = electronics.getPrice() * 0.05;
        System.out.println("  [Discount] Electronics discount=" + discount);
        return discount;
    }

    public double visit(Clothing clothing) {
        double discount = 0;
        if (clothing.getSize().equals("S") || clothing.getSize().equals("XS")) discount = clothing.getPrice() * 0.15;
        System.out.println("  [Discount] Clothing discount=" + discount);
        return discount;
    }
}

public class Main {
    public static void main(String[] args) {
        List<ItemElement> items = new ArrayList<>();
        items.add(new Book(600, "ISBN-1234"));
        items.add(new Electronics(15000, "Samsung"));
        items.add(new Clothing(800, "M"));

        ShoppingCartVisitor taxCalc = new TaxCalculator();
        ShoppingCartVisitor discountCalc = new DiscountCalculator();

        double totalTax = 0, totalDiscount = 0;
        for (ItemElement item : items) {
            totalTax += item.accept(taxCalc);
            totalDiscount += item.accept(discountCalc);
        }

        System.out.println("\\nTotal tax: \$" + totalTax);
        System.out.println("Total discount: \$" + totalDiscount);
    }
}
// @python
from abc import ABC, abstractmethod

class Visitor(ABC):
    @abstractmethod
    def visit_book(self, book): pass
    @abstractmethod
    def visit_electronics(self, item): pass

class ItemElement(ABC):
    @abstractmethod
    def accept(self, visitor: Visitor): pass

class Book(ItemElement):
    def __init__(self, price: float, isbn: str): self.price = price; self.isbn = isbn
    def accept(self, visitor): return visitor.visit_book(self)

class Electronics(ItemElement):
    def __init__(self, price: float, brand: str): self.price = price; self.brand = brand
    def accept(self, visitor): return visitor.visit_electronics(self)

class TaxCalculator(Visitor):
    def visit_book(self, book):
        tax = book.price * 0.05
        print(f"  Book tax: \${tax}")
        return tax
    def visit_electronics(self, item):
        tax = item.price * 0.18
        print(f"  Electronics tax: \${tax}")
        return tax

items = [Book(600, "123"), Electronics(15000, "Samsung")]
total = sum(item.accept(TaxCalculator()) for item in items)
print(f"Total tax: \${total}")
// @c++
#include <iostream>

class Book;
class Electronics;

class Visitor {
public:
    virtual double visitBook(Book* book) = 0;
    virtual double visitElectronics(Electronics* e) = 0;
    virtual ~Visitor() = default;
};

class ItemElement {
public:
    virtual double accept(Visitor* v) = 0;
    virtual ~ItemElement() = default;
};

class Book : public ItemElement {
    double price;
    std::string isbn;
public:
    Book(double p, std::string i) : price(p), isbn(i) {}
    double getPrice() const { return price; }
    double accept(Visitor* v) override { return v->visitBook(this); }
};

class Electronics : public ItemElement {
    double price;
public:
    Electronics(double p) : price(p) {}
    double getPrice() const { return price; }
    double accept(Visitor* v) override { return v->visitElectronics(this); }
};

class TaxVisitor : public Visitor {
    double visitBook(Book* b) override { return b->getPrice() * 0.05; }
    double visitElectronics(Electronics* e) override { return e->getPrice() * 0.18; }
};

int main() {
    Book b(600, "123");
    Electronics e(15000);
    TaxVisitor tax;
    std::cout << "Total tax: " << b.accept(&tax) + e.accept(&tax) << "\n";
    return 0;
}
<!-- @endtabs -->

## Visitor Trade-offs

| Pro | Con |
|---|---|
| Adding new operation = new Visitor class (OCP) | Adding new element type = update ALL visitors |
| Related operations grouped in one class | Visitor methods break encapsulation (access element internals) |
| Elements don't need to know about operations | Double dispatch can be confusing |

## 3-Minute Revision Card

- Visitor = separate algorithm from object structure. New operation = new visitor class.
- Element interface has \`accept(visitor)\`. Visitor has \`visit(ElementType)\` per element type.
- Use when: element types are stable, operations change frequently.
- Don't use when: element types change frequently (you'd need to update all visitors).`;
