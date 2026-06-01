import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Mediator Pattern";
export const summary = "Walkthrough of the Mediator Pattern design pattern.";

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
          <p>Multiple objects interact in complex ways. Without Mediator, every object knows about every other object (many-to-many coupling). With Mediator, objects only know about the mediator (many-to-one). The mediator encapsulates the interaction logic.</p>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Mediator vs Observer",
      icon: "⚖",
      content: (
        <div className="stack-md">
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
                "Observer": "Unidirectional (subject → observer)"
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
// An aviation control tower regulating flight paths and runway clearances for
// multiple landing airplanes.
//
// WHERE THE MEDIATOR FITS IN:
// AirportControlTower acts as the Mediator. Flight acts as the Colleague
// interface. Planes communicate solely through the tower to prevent
// collisions.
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
// A network chatroom server routing text messages across multiple active
// client screens.
//
// WHERE THE MEDIATOR FITS IN:
// ChatMediator is the Mediator. User is the Colleague interface. Users send
// messages via the central hub instead of coupling directly.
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
