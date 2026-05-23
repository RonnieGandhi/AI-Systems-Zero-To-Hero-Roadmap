import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Iterator Pattern";
export const summary = "Walkthrough of the Iterator Pattern design pattern.";

export const content: ProblemContent = {
  slug: "iterator",
  title: "Iterator Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Provide a way to access elements of an aggregate object sequentially without exposing its underlying representation.</p>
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
// A custom HR profiles directory enabling client traversal without exposing
// internal list implementations.
//
// WHERE THE ITERATOR FITS IN:
// ProfileIterator acts as the Iterator interface. ProfileCollection acts as
// the Aggregate collection exposing .createIterator().
// ────────────────────────────────────────────────────────────────────────────
import java.util.ArrayList;
import java.util.List;

interface Iterator<T> {
    boolean hasNext();
    T next();
}

// --- Custom collection ---
class BrowseHistory {
    private final List<String> urls = new ArrayList<>();

    public void push(String url) { urls.add(url); }

    public Iterator<String> createIterator() {
        return new ListIterator(urls);
    }

    // --- Concrete iterator ---
    private static class ListIterator implements Iterator<String> {
        private final List<String> urls;
        private int index = 0;

        ListIterator(List<String> urls) { this.urls = urls; }

        public boolean hasNext() { return index < urls.size(); }

        public String next() {
            if (!hasNext()) throw new java.util.NoSuchElementException();
            return urls.get(index++);
        }
    }
}

// --- Client ---
public class Main {
    public static void main(String[] args) {
        BrowseHistory history = new BrowseHistory();
        history.push("google.com");
        history.push("github.com");
        history.push("stackoverflow.com");

        Iterator<String> it = history.createIterator();
        while (it.hasNext()) {
            System.out.println("  " + it.next());
        }
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: SOCIAL NETWORK ITERATOR ──────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A social network feed crawler reading friend connection pools recursively.
//
// WHERE THE ITERATOR FITS IN:
// Iterator defines the traversal interface. SocialIterator represents the
// Concrete Iterator traversing profile arrays internally.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface Iterator<T> { boolean hasNext(); T next(); }

class SocialIterator implements Iterator<String> {
    private final List<String> profiles;
    private int position = 0;
    public SocialIterator(List<String> list) { this.profiles = list; }
    public boolean hasNext() { return position < profiles.size(); }
    public String next() { return profiles.get(position++); }
}

public class Main {
    public static void main(String[] args) {
        List<String> friends = Arrays.asList("Dave", "Elena", "Frank");
        SocialIterator it = new SocialIterator(friends);
        while (it.hasNext()) {
            System.out.println("Friend: " + it.next());
        }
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
