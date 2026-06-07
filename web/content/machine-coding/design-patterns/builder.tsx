import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Builder Pattern";
export const summary = "Walkthrough of the Builder Pattern design pattern.";

export const content: ProblemContent = {
  slug: "builder",
  title: "Builder Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>When an object has 8+ parameters (many optional), constructors become unreadable and error-prone. <code>new House(4, 2, true, false, true, null, null, "tile")</code> — is that 4 bedrooms or 4 bathrooms? Builder solves this with named, chainable setters.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Builder vs Constructor",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={[ "Aspect", "Constructor / Telescoping", "Builder" ]}
            rows={[
            {
              "Aspect": "**Readability**",
              "Constructor / Telescoping": "Positional — easy to misorder params",
              "Builder": "Named methods — self-documenting"
            },
            {
              "Aspect": "**Optional params**",
              "Constructor / Telescoping": "Many overloads (explosive)",
              "Builder": "Only set what you need"
            },
            {
              "Aspect": "**Immutability**",
              "Constructor / Telescoping": "Yes (final fields)",
              "Builder": "Yes (build() creates immutable object)"
            },
            {
              "Aspect": "**Validation**",
              "Constructor / Telescoping": "At construction",
              "Builder": "In `build()` method"
            }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Builder Appears in LLD",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**Hotel Booking (#16)**: Search filters (city, dates, guests, amenities, price range)</li>
            <li>**Email (#57)**: <code>new EmailBuilder().to("x").subject("y").body("z").attach("f").build()</code></li>
            <li>**Logger Config (#15)**: <code>LoggerConfig.builder().level("INFO").format("JSON").output("stdout").build()</code></li>
            <li>**Search (#25)**: Query builder with filters, sorting, pagination</li>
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
// A complex rich-text Document exporter assembling headers, bodies, and
// footers step-by-step.
//
// WHERE THE PATTERN FITS IN:
// DocumentBuilder acts as the Builder interface, defining individual assembly
// operations. Document is the Product being built.
// ────────────────────────────────────────────────────────────────────────────
// --- Product ---
class HotelBooking {
    private final String city;
    private final String checkIn;
    private final String checkOut;
    private final int guests;
    private final boolean breakfast;
    private final boolean parking;
    private final boolean poolAccess;
    private final String roomType;

    // Private constructor — only called by Builder
    private HotelBooking(String city, String checkIn, String checkOut, int guests,
                         boolean breakfast, boolean parking, boolean poolAccess, String roomType) {
        this.city = city; this.checkIn = checkIn; this.checkOut = checkOut;
        this.guests = guests; this.breakfast = breakfast;
        this.parking = parking; this.poolAccess = poolAccess; this.roomType = roomType;
    }

    public static class Builder {
        // Required params
        private final String city;
        private final String checkIn;
        private final String checkOut;

        // Optional params with defaults
        private int guests = 1;
        private boolean breakfast = false;
        private boolean parking = false;
        private boolean poolAccess = false;
        private String roomType = "STANDARD";

        public Builder(String city, String checkIn, String checkOut) {
            this.city = city;
            this.checkIn = checkIn;
            this.checkOut = checkOut;
        }

        public Builder guests(int guests) { this.guests = guests; return this; }
        public Builder breakfast(boolean v) { this.breakfast = v; return this; }
        public Builder parking(boolean v) { this.parking = v; return this; }
        public Builder poolAccess(boolean v) { this.poolAccess = v; return this; }
        public Builder roomType(String type) { this.roomType = type; return this; }

        public HotelBooking build() {
            if (checkIn.compareTo(checkOut) >= 0) throw new IllegalArgumentException("check-out must be after check-in");
            return new HotelBooking(city, checkIn, checkOut, guests, breakfast, parking, poolAccess, roomType);
        }
    }

    @Override
    public String toString() {
        return "HotelBooking{city=" + city + ", dates=" + checkIn + " to " + checkOut +
               ", guests=" + guests + ", room=" + roomType +
               ", breakfast=" + breakfast + ", parking=" + parking + "}";
    }
}

public class Main {
    public static void main(String[] args) {
        // Readable, intentional, no wrong-order bugs
        HotelBooking booking = new HotelBooking.Builder("Mumbai", "2025-06-01", "2025-06-05")
            .guests(2)
            .breakfast(true)
            .parking(true)
            .roomType("DELUXE")
            .build();

        System.out.println(booking);
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: PIZZA ORDERING BUILDER ─────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A dynamic Pizza ordering system enabling highly customized toppings and
// crust sizes.
//
// WHERE THE PATTERN FITS IN:
// The static nested class Pizza.Builder is the Builder, allowing method
// chaining before calling .build() to produce a Pizza Product.
// ────────────────────────────────────────────────────────────────────────────
class Pizza {
    private final String size;
    private final boolean cheese;
    private final boolean pepperoni;
    
    private Pizza(Builder builder) {
        this.size = builder.size;
        this.cheese = builder.cheese;
        this.pepperoni = builder.pepperoni;
    }
    
    public String getDescription() {
        return size + " Pizza with" + (cheese ? " Cheese" : "") + (pepperoni ? " Pepperoni" : "");
    }
    
    public static class Builder {
        private final String size;
        private boolean cheese = false;
        private boolean pepperoni = false;
        
        public Builder(String size) { this.size = size; }
        public Builder addCheese() { this.cheese = true; return this; }
        public Builder addPepperoni() { this.pepperoni = true; return this; }
        public Pizza build() { return new Pizza(this); }
    }
}

public class Main {
    public static void main(String[] args) {
        Pizza pizza = new Pizza.Builder("Large")
            .addCheese()
            .addPepperoni()
            .build();
        System.out.println(pizza.getDescription());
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
