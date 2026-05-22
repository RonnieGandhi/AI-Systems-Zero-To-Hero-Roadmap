export const title = "Mediator Pattern";
export const summary = "| | |";
export const content = `# Mediator Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — reduces direct coupling between interacting objects |
| **Appears in** | Chat room (users ↔ room), Air traffic control (planes ↔ tower), Dialog components (button ↔ text field ↔ dropdown), Taxi/dispatch coordination |

## What Problem It Solves

Multiple objects interact in complex ways. Without Mediator, every object knows about every other object (many-to-many coupling). With Mediator, objects only know about the mediator (many-to-one). The mediator encapsulates the interaction logic.

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from abc import ABC, abstractmethod

class ChatMediator(ABC):
    @abstractmethod
    def send_message(self, message: str, sender: 'User'): pass
    @abstractmethod
    def add_user(self, user: 'User'): pass

class ChatRoom(ChatMediator):
    def __init__(self):
        self.users = []

    def add_user(self, user: 'User'):
        self.users.append(user)
        print(f"  [Room] {user.name} joined")

    def send_message(self, message: str, sender: 'User'):
        for user in self.users:
            if user != sender:
                user.receive(message, sender.name)

class User:
    def __init__(self, name: str, mediator: ChatMediator):
        self.name = name
        self.mediator = mediator

    def send(self, message: str):
        print(f"  [{self.name}] Sending: {message}")
        self.mediator.send_message(message, self)

    def receive(self, message: str, from_name: str):
        print(f"  [{self.name}] From {from_name}: {message}")

if __name__ == "__main__":
    room = ChatRoom()
    alice = User("Alice", room)
    bob = User("Bob", room)
    room.add_user(alice)
    room.add_user(bob)
    alice.send("Hello!")
// @c++
#include <iostream>
#include <vector>
#include <string>

class User;

class ChatMediator {
public:
    virtual void sendMessage(const std::string& msg, User* sender) = 0;
    virtual ~ChatMediator() = default;
};

class User {
    std::string name;
    ChatMediator* mediator;
public:
    User(const std::string& n, ChatMediator* m) : name(n), mediator(m) {}
    std::string getName() const { return name; }
    void send(const std::string& msg) { mediator->sendMessage(msg, this); }
    void receive(const std::string& msg, const std::string& from) {
        std::cout << "  [" << name << "] from " << from << ": " << msg << "\n";
    }
};

class ChatRoom : public ChatMediator {
    std::vector<User*> users;
public:
    void addUser(User* u) { users.push_back(u); }
    void sendMessage(const std::string& msg, User* sender) override {
        for (auto* u : users)
            if (u != sender) u->receive(msg, sender->getName());
    }
};

int main() {
    ChatRoom room;
    User alice("Alice", &room), bob("Bob", &room);
    room.addUser(&alice); room.addUser(&bob);
    alice.send("Hello");
    return 0;
}
<!-- @endtabs -->

## Mediator vs Observer

| | Mediator | Observer |
|---|---|---|
| **Communication** | Many-to-one (all peers through mediator) | One-to-many (subject to observers) |
| **Direction** | Bidirectional | Unidirectional (subject → observer) |
| **Control** | Centralized in mediator | Distributed |
| **Coupling** | Peers don't know each other | Subject knows observers (at interface level) |

## 3-Minute Revision Card

- Mediator = centralizes complex communication between multiple objects
- Objects talk to mediator, not to each other → reduced coupling, centralized control
- LLD: chat room, air traffic control, dialog components, taxi dispatch
- Trade-off: mediator can become a God object if too much logic centralized`;
