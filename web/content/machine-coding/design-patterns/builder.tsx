import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Builder Pattern";
export const summary = "Builder assembles a complex object through named, chainable setters and checks it in one build call, so a class with many optional fields never needs an unreadable constructor. Reach for it when an object has more than a handful of parameters and several of them are optional.";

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
          <p>When an object has eight or more parameters and many of them are optional, constructors become unreadable and error prone. Look at <code>new House(4, 2, true, false, true, null, null, "tile")</code> and ask whether the first 4 is the bedroom count or the bathroom count. Builder solves this with named, chainable setters, so each value is labeled at the call site and the optional ones can simply be left out.</p>
          <p>The builder collects the values and checks them together in <code>build()</code>, which then creates the finished object in one step. That also makes it natural to produce an immutable object that is never visible half constructed.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Builder vs Constructor",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>A telescoping constructor adds one overload per optional parameter, so the number of constructors grows quickly. The table compares it with a builder on the points that matter in an interview.</p>
          <ContentTable
            headers={[ "Aspect", "Constructor / Telescoping", "Builder" ]}
            rows={[
            {
              "Aspect": "**Readability**",
              "Constructor / Telescoping": "Positional, so parameters are easy to misorder",
              "Builder": "Named methods that document themselves"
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
          <p>The <Link prefetch={false} href="/machine-coding/problems/94-email-search" className="content-internal-link">Email Search Engine</Link> is the real example. <code>SearchQuery</code> has a private constructor and is created only through <code>SearchQuery.builder()</code>, a fluent builder with <code>keyword</code>, <code>from</code>, <code>hasAttachment</code>, <code>groupByThread</code> and <code>limit</code>. Search filters are optional by nature, so a caller sets only what it needs, as in <code>SearchQuery.builder().keyword("index").from("bob@company.com").limit(1).build()</code>.</p>
          <p>The checks live in <code>build()</code>, which throws when the keyword is blank or the limit is below 1, so an invalid query can never reach <code>QueryPlanner</code>. The Java blueprint uses a nested <code>SearchQuery.Builder</code>, while the TypeScript and Python blueprints use a <code>SearchQueryBuilder</code> class.</p>
          <p>The <Link prefetch={false} href="/machine-coding/problems/57-email-client" className="content-internal-link">Email Client</Link> shows the symptom a builder would cure. It constructs <code>Email</code> with eight positional arguments, and its demo passes <code>null</code> for the attachments and for <code>inReplyTo</code> in <code>new Email("m1", "friend@gmail.com", List.of("user@me.com"), "Weekend plans", "Hi, are we meeting up?", null, "msg-001", null)</code>. A builder would label each argument and let a caller skip the optional ones.</p>
          <p>If you are asked to design a configuration or query object with many optional fields, add a builder and say why. When the question is instead which class to create, that belongs to the <Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory Pattern</Link>.</p>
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
// A hotel booking with three required fields and several optional ones that
// would be an unreadable constructor call.
//
// WHERE THE PATTERN FITS IN:
// The static nested class HotelBooking.Builder is the Builder. Its chained
// setters fill the optional fields and build() validates the dates and returns
// the immutable HotelBooking Product.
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

    // Private constructor, only called by Builder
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
// A Pizza order with a required size and optional cheese and pepperoni
// toppings.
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
