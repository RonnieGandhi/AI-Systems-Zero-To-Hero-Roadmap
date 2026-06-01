import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Visitor Pattern";
export const summary = "Walkthrough of the Visitor Pattern design pattern.";

export const content: ProblemContent = {
  slug: "visitor",
  title: "Visitor Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have a stable set of element types (e.g., Book, Electronics, Clothing) but you want to add new operations (e.g., <code>calculateTax()</code>, <code>generateReport()</code>, <code>exportToJson()</code>) without modifying each element class. Visitor lets you define a new operation without changing the elements.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Visitor Trade-offs",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Pro", "Con"]}
            rows={[
              {
                "Pro": "Adding new operation = new Visitor class (OCP)",
                "Con": "Adding new element type = update ALL visitors"
              },
              {
                "Pro": "Related operations grouped in one class",
                "Con": "Visitor methods break encapsulation (access element internals)"
              },
              {
                "Pro": "Elements don't need to know about operations",
                "Con": "Double dispatch can be confusing"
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
// An office suite document exporter formatting texts and diagrams to PDF or
// plain text formats cleanly.
//
// WHERE THE VISITOR FITS IN:
// DocumentElement is the Element interface accepting visitors. TextElement
// represents a Concrete Element. DocumentVisitor acts as the Visitor
// declaring visit().
// ────────────────────────────────────────────────────────────────────────────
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

        System.out.println("\\nTotal tax: $" + totalTax);
        System.out.println("Total discount: $" + totalDiscount);
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: VISITOR TAX CALCULATOR ────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A shopping cart checkout system calculating sales tax across physical
// products and downloadable eBooks.
//
// WHERE THE VISITOR FITS IN:
// CartVisitor represents the Visitor interface. Item is the Element
// interface. Book is a Concrete Element. TaxCalculator is a Concrete Visitor.
// ────────────────────────────────────────────────────────────────────────────
interface CartVisitor { double visit(Book book); }

interface Item { double accept(CartVisitor visitor); }

class Book implements Item {
    private final double price;
    public Book(double p) { this.price = p; }
    public double getPrice() { return price; }
    public double accept(CartVisitor v) { return v.visit(this); }
}

class TaxCalculator implements CartVisitor {
    public double visit(Book book) {
        return book.getPrice() * 1.05; // 5% tax
    }
}

public class Main {
    public static void main(String[] args) {
        Item book = new Book(100.0);
        CartVisitor calc = new TaxCalculator();
        System.out.println("Total price with tax: " + book.accept(calc));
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
