import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Iterator Pattern";
export const summary = "An iterator walks the elements of a collection one at a time through hasNext and next, without exposing how the collection stores them. Reach for it when callers must traverse, or safely remove from, a structure whose layout may change, or when each reader needs its own position.";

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
          <p>An iterator provides a way to access the elements of an aggregate object one after another without exposing its underlying representation. Callers ask the collection for an iterator and then loop with <code>hasNext</code> and <code>next</code>, so the same loop works whether the data sits in an array, a linked list, a tree or a remote page.</p>
          <ContentTable
            headers={[ "Role", "Meaning", "Example in Java" ]}
            rows={[
              { "Role": "**Iterator**", "Meaning": "Interface with `hasNext` and `next`, and often `remove`", "Example in Java": "`java.util.Iterator`" },
              { "Role": "**Concrete iterator**", "Meaning": "Holds the current position inside one collection", "Example in Java": "The iterator returned by `ArrayList.iterator()`" },
              { "Role": "**Aggregate**", "Meaning": "The collection that creates its own iterator", "Example in Java": "`Iterable` and its `iterator()` method" }
            ]}
          />
          <p>Because the position lives in the iterator and not in the collection, two loops can walk the same collection independently. An iterator also gives a safe way to remove elements during traversal, since calling <code>remove</code> on the collection inside a loop usually fails with a <code>ConcurrentModificationException</code>. In an interview you almost never write an iterator from scratch. You use the one the language gives you and explain why.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Iterator Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>These problems really use an iterator or an iterator style cursor. Most use the standard Java iterator, because the language already supplies the pattern.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/110-restaurant-reservation" className="content-internal-link">Restaurant Reservation System</Link> walks its waitlist with an explicit <code>Iterator</code> in <code>promoteFromWaitlist</code>. When a waiting guest gets a table, <code>it.remove()</code> drops the entry in the middle of the loop, which a <code>for each</code> loop cannot do safely.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory SQL Database</Link> deletes rows in <code>Table.delete</code> by iterating over the row list and calling <code>iterator.remove()</code> on every row that matches the predicate, then updating the indexes for that row.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/62-railway-booking" className="content-internal-link">Railway Booking System</Link> promotes waitlisted bookings in <code>processWaitlistPromotions</code> by iterating a <code>CopyOnWriteArrayList</code>. That list hands out a snapshot iterator, so the loop can call <code>waitlist.remove</code> on the list without a <code>ConcurrentModificationException</code>. The snapshot iterator itself does not support <code>remove</code>.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/31-in-memory-cache-lru" className="content-internal-link">In-Memory Cache (LRU/LFU)</Link> keeps keys in a <code>LinkedHashSet</code> inside <code>LRUEvictionStrategy</code> and calls <code>order.iterator().next()</code> to read the oldest key, so the strategy never needs to know how the set stores its order.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Pub-Sub System (Kafka-lite)</Link> uses a cursor in the same spirit rather than an <code>Iterator</code> class. Each <code>ConsumerGroup</code> stores its own offset per partition, and <code>poll</code> reads from that offset with <code>getMessagesFrom</code> and then commits the new position. Position lives outside the log, so every group reads the same messages independently.</li>
          </ul>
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
// A browser history that lets the client walk the visited URLs without
// exposing the internal list.
//
// WHERE THE ITERATOR FITS IN:
// Iterator is the Iterator interface. BrowseHistory is the Aggregate exposing
// createIterator(). Its private nested ListIterator is the Concrete Iterator.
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
// A friends list that is walked one name at a time.
//
// WHERE THE ITERATOR FITS IN:
// Iterator defines the traversal interface. SocialIterator is the Concrete
// Iterator over a List of profile names. There is no separate Aggregate class,
// the client builds the iterator directly from the list.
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
