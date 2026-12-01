import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Visitor Pattern";
export const summary = "The Visitor pattern moves an operation out of a set of element classes and into a separate visitor class, so new operations can be added without editing the elements. Use it when the element types are stable but the operations over them keep growing, such as analytics, export or tax calculation.";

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
          <p>You have a stable set of element types, for example <code>Book</code>, <code>Electronics</code> and <code>Clothing</code>, and you want to add new operations such as <code>calculateTax()</code>, <code>generateReport()</code> and <code>exportToJson()</code> without modifying each element class. Visitor lets you define a new operation in its own class. Each element only needs an <code>accept(visitor)</code> method that calls back the visit method matching its own type, which is called double dispatch.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Visitor Trade-offs",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Visitor trades one kind of change for another. It makes new operations cheap and new element types expensive, so use it only when the element types rarely change.</p>
          <ContentTable
            headers={["Pro", "Con"]}
            rows={[
              {
                "Pro": <>Adding a new operation means writing one new visitor class, which follows the <Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle</Link></>,
                "Con": "Adding a new element type means updating every existing visitor"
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
      type: "additional-considerations",
      title: "Where Visitor Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Only one problem in this set needs a visitor, because most element hierarchies here are small enough that a polymorphic method on the element is simpler.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/43-survey-monkey" className="content-internal-link">Survey Monkey (Survey System)</Link> uses <code>QuestionVisitor</code> with <code>ChoiceQuestion</code>, <code>ScaleQuestion</code> and <code>TextQuestion</code> as the stable element types. Each question implements <code>accept(visitor)</code>, and <code>AnalyticsAggregator</code> is the visitor that counts choice answers, averages scale answers and collects text answers. A reporting rule therefore never leaks into the question classes, and a new report is one new visitor class.</li>
          </ul>
          <p>That problem also shows the cost named above. Adding a ranking question type means adding one more <code>visit</code> overload to <code>QuestionVisitor</code> and implementing it in every visitor.</p>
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
// Shopping cart items (book, electronics, clothing) that get tax and discount
// calculated by separate visitors, so the item classes never change.
//
// WHERE THE VISITOR FITS IN:
// ItemElement is the Element interface with accept(). Book, Electronics and
// Clothing are the Concrete Elements. ShoppingCartVisitor is the Visitor with
// one visit() overload per element. TaxCalculator and DiscountCalculator are
// the Concrete Visitors.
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
// The smallest version of the pattern, with one element type (Book) and one
// visitor that returns the price with tax added.
//
// WHERE THE VISITOR FITS IN:
// CartVisitor is the Visitor interface. Item is the Element interface. Book is
// the only Concrete Element. TaxCalculator is the Concrete Visitor.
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
        return book.getPrice() * 1.05; // price plus 5% tax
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
