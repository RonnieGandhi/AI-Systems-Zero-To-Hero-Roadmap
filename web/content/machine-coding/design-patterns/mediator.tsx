import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Mediator Pattern";
export const summary = "Mediator routes all communication between a group of peer objects through one central object, so the peers never reference each other and the interaction rules live in a single place. Reach for it when many objects interact in tangled many-to-many ways, such as users in a chat room, and you want to change how they cooperate without editing each of them.";

export const content: ProblemContent = {
  slug: "mediator",
  title: "Mediator Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>When several objects interact in complex ways, letting each one talk to the others directly means every object has to know about every other object. That is many-to-many coupling, and adding one more peer touches all the existing ones.</p>
          <p>With Mediator the objects only know the mediator, which makes the coupling many-to-one. The mediator holds the interaction logic, so a change to who talks to whom is made in one class. The cost is that the mediator collects every interaction rule and can grow into a large class that is hard to change, so keep each rule small and let the peers do their own work.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Mediator vs Observer",
      icon: "⚖",
      content: (
        <div className="stack-md">
          <p>Both patterns put a go-between in front of a group of objects, which is why they are easy to confuse. The difference is the shape of the traffic. A mediator coordinates peers that talk to one another, while the <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer Pattern</Link> broadcasts one subject's changes to listeners that never reply through it.</p>
          <ContentTable
            headers={["Aspect", "Mediator", "Observer"]}
            rows={[
              {
                "Aspect": "**Communication**",
                "Mediator": "Many-to-one (all peers through mediator)",
                "Observer": "One-to-many (subject to observers)"
              },
              {
                "Aspect": "**Direction**",
                "Mediator": "Bidirectional",
                "Observer": "Unidirectional, from the subject to its observers"
              },
              {
                "Aspect": "**Control**",
                "Mediator": "Centralized in mediator",
                "Observer": "Distributed"
              },
              {
                "Aspect": "**Coupling**",
                "Mediator": "Peers don't know each other",
                "Observer": "Subject knows observers (at interface level)"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Mediator Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Only one problem in this collection is built around a mediator, so treat it as the single genuine example and not as a common shape.</p>
          <p><Link prefetch={false} href="/machine-coding/problems/37-discord-slack" className="content-internal-link">Discord / Slack (Messaging)</Link> uses <code>MessagingService</code> as the hub. On <code>userLogin</code> it creates a <code>UserSession</code>, records presence and subscribes the session to every channel of the workspaces the user belongs to. On <code>postMessage</code> it checks workspace membership, builds the <code>Message</code>, publishes it into the right <code>Channel</code> and updates the <code>ReadReceiptTracker</code>. The sessions, channels, <code>PresenceManager</code> and tracker never call one another, so the rules for how they cooperate sit in one class.</p>
          <p>It is a looser fit than the chat room in the code tabs below. There the colleagues send messages to each other through the mediator, while in the messaging problem the service mostly coordinates helpers and the fan-out to subscribers is the <Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer Pattern</Link>.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
        <div className="stack-md">
          <p>Both tabs build the same chat room. <code>ChatRoom</code> is the concrete mediator, <code>User</code> is the colleague, and a user sends a message by calling the mediator, which delivers it to everyone except the sender.</p>
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A chat room where users send messages to each other without holding
// references to each other.
//
// WHERE THE MEDIATOR FITS IN:
// ChatMediator is the Mediator interface and ChatRoom is the concrete
// mediator. User is the Colleague. A user sends through the mediator, which
// delivers to everyone except the sender.
// ────────────────────────────────────────────────────────────────────────────
import java.util.ArrayList;
import java.util.List;

// --- Mediator ---
interface ChatMediator {
    void sendMessage(String message, User sender);
    void addUser(User user);
}

// --- Concrete mediator ---
class ChatRoom implements ChatMediator {
    private final List<User> users = new ArrayList<>();

    public void addUser(User user) {
        users.add(user);
        System.out.println("  [Room] " + user.getName() + " joined");
    }

    public void sendMessage(String message, User sender) {
        for (User user : users) {
            // Don't send back to sender
            if (user != sender) {
                user.receive(message, sender.getName());
            }
        }
    }
}

// --- Colleague ---
class User {
    private final String name;
    private final ChatMediator mediator;

    public User(String name, ChatMediator mediator) {
        this.name = name;
        this.mediator = mediator;
    }

    public String getName() { return name; }

    public void send(String message) {
        System.out.println("  [" + name + "] Sending: " + message);
        mediator.sendMessage(message, this);
    }

    public void receive(String message, String from) {
        System.out.println("  [" + name + "] Received from " + from + ": " + message);
    }
}

public class Main {
    public static void main(String[] args) {
        ChatMediator chatRoom = new ChatRoom();

        User alice = new User("Alice", chatRoom);
        User bob = new User("Bob", chatRoom);
        User charlie = new User("Charlie", chatRoom);

        chatRoom.addUser(alice);
        chatRoom.addUser(bob);
        chatRoom.addUser(charlie);

        System.out.println("\\n--- Alice sends a message ---");
        alice.send("Hello everyone!");
    }
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: CHAT HUB MEDIATOR ──────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A chat room that routes text messages between users, written more
// compactly than example 1 with an abstract User and a ChatUser subclass.
//
// WHERE THE MEDIATOR FITS IN:
// ChatMediator is the Mediator interface and ChatRoom is the concrete
// mediator. User is the abstract Colleague and ChatUser is the concrete one.
// Users send through the mediator instead of coupling directly.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface ChatMediator { void sendMessage(String msg, User user); void addUser(User u); }

abstract class User {
    protected ChatMediator mediator;
    protected String name;
    public User(ChatMediator m, String name) { this.mediator = m; this.name = name; }
    public abstract void send(String msg);
    public abstract void receive(String msg);
}

class ChatUser extends User {
    public ChatUser(ChatMediator m, String name) { super(m, name); }
    public void send(String msg) {
        System.out.println(name + " sends: " + msg);
        mediator.sendMessage(msg, this);
    }
    public void receive(String msg) {
        System.out.println(name + " received: " + msg);
    }
}

class ChatRoom implements ChatMediator {
    private final List<User> users = new ArrayList<>();
    public void addUser(User u) { users.add(u); }
    public void sendMessage(String msg, User sender) {
        for (User u : users) {
            if (u != sender) u.receive(msg);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        ChatMediator mediator = new ChatRoom();
        User u1 = new ChatUser(mediator, "George");
        User u2 = new ChatUser(mediator, "Hannah");
        mediator.addUser(u1);
        mediator.addUser(u2);
        u1.send("Hello everyone!");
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
