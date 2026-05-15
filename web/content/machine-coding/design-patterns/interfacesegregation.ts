export const title = "Interface Segregation Principle (ISP)";
export const summary = "| | |";
export const content = `# Interface Segregation Principle (ISP)

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — keeps contracts focused and reduces accidental coupling |
| **Appears in** | Every LLD problem with services interacting through repositories, stores, or APIs |

## Core Idea

Clients should not depend on methods they do not use.

## Why It Matters in Interviews

Interviewers who ask "how would you design the data access layer" expect you to think about interface boundaries. One giant \`UserRepository\` with read, write, audit, and analytics methods forces every consumer to depend on methods they never call. Changes to \`analyticsQuery()\` break the \`UserAuthService\` that only needs \`findById()\`.

## The Violation

A monolithic \`UserRepository\` interface forces every consumer to depend on methods they don't need.

## The Fix

Split into narrow, role-based interfaces.

<!-- @tabs -->
// @java
// --- Bad: Fat interface ---
interface UserRepository {
    User findById(String id);
    void save(User user);
    void delete(String id);
    void update(User user);
    List<User> findActiveUsers();
    List<UserAudit> getAuditTrail(String userId);
    AnalyticsReport getAnalytics(String query);
    void exportToCSV();
}

// Every consumer depends on all methods, even if they only need one.

// --- Good: Segregated interfaces ---
interface UserReader {
    User findById(String id);
    List<User> findActiveUsers();
}

interface UserWriter {
    void save(User user);
    void update(User user);
    void delete(String id);
}

interface UserAuditReader {
    List<UserAudit> getAuditTrail(String userId);
}

interface UserAnalyticsReader {
    AnalyticsReport getAnalytics(String query);
}

// --- Concrete implementation ---
class PostgresUserRepository implements UserReader, UserWriter, UserAuditReader, UserAnalyticsReader {
    public User findById(String id) {
        System.out.println("  [DB] SELECT * FROM users WHERE id = " + id);
        return new User(id, "alice");
    }
    public void save(User user) { System.out.println("  [DB] INSERT INTO users ..."); }
    public void update(User user) { System.out.println("  [DB] UPDATE users ..."); }
    public void delete(String id) { System.out.println("  [DB] DELETE FROM users ..."); }
    public List<User> findActiveUsers() { return List.of(new User("1", "alice"), new User("2", "bob")); }
    public List<UserAudit> getAuditTrail(String userId) {
        return List.of(new UserAudit(userId, "LOGIN", 1000L));
    }
    public AnalyticsReport getAnalytics(String query) { return new AnalyticsReport("results"); }
}

// --- Clients depend only on what they need ---
class UserAuthService {
    private final UserReader reader;
    public UserAuthService(UserReader reader) { this.reader = reader; }
    public User authenticate(String id) { return reader.findById(id); }
}

class UserRegistrationService {
    private final UserWriter writer;
    public UserRegistrationService(UserWriter writer) { this.writer = writer; }
    public void register(User user) { writer.save(user); }
}

class UserAdminService {
    private final UserAuditReader auditReader;
    public UserAdminService(UserAuditReader auditReader) { this.auditReader = auditReader; }
    public void showAudit(String userId) {
        auditReader.getAuditTrail(userId).forEach(a -> System.out.println("  Audit: " + a));
    }
}

// Utility classes for demo
record User(String id, String name) {}
record UserAudit(String userId, String action, long timestamp) {}
record AnalyticsReport(String data) {}

public class Main {
    public static void main(String[] args) {
        PostgresUserRepository repo = new PostgresUserRepository();

        UserAuthService auth = new UserAuthService(repo);
        auth.authenticate("42");

        UserRegistrationService reg = new UserRegistrationService(repo);
        reg.register(new User("99", "bob"));

        UserAdminService admin = new UserAdminService(repo);
        admin.showAudit("42");
    }
}
// @python
from abc import ABC, abstractmethod
from dataclasses import dataclass

# --- Good: Segregated interfaces ---
class UserReader(ABC):
    @abstractmethod
    def find_by_id(self, user_id: str): pass
    @abstractmethod
    def find_active_users(self): pass

class UserWriter(ABC):
    @abstractmethod
    def save(self, user): pass
    @abstractmethod
    def update(self, user): pass
    @abstractmethod
    def delete(self, user_id: str): pass

# --- Concrete implementation ---
class PostgresUserRepository(UserReader, UserWriter):
    def find_by_id(self, user_id: str):
        print(f"  [DB] SELECT * FROM users WHERE id = {user_id}")
        return User(user_id, "alice")
    def find_active_users(self):
        return [User("1", "alice"), User("2", "bob")]
    def save(self, user):
        print(f"  [DB] INSERT INTO users id={user.id}")
    def update(self, user):
        print(f"  [DB] UPDATE users ...")
    def delete(self, user_id: str):
        print(f"  [DB] DELETE FROM users WHERE id = {user_id}")

@dataclass
class User:
    id: str
    name: str

# --- Clients with minimal dependencies ---
class UserAuthService:
    def __init__(self, reader: UserReader):
        self.reader = reader
    def authenticate(self, user_id: str):
        return self.reader.find_by_id(user_id)

class UserRegistrationService:
    def __init__(self, writer: UserWriter):
        self.writer = writer
    def register(self, user: User):
        self.writer.save(user)

if __name__ == "__main__":
    repo = PostgresUserRepository()
    UserAuthService(repo).authenticate("42")
    UserRegistrationService(repo).register(User("99", "bob"))
// @c++
#include <iostream>
#include <memory>

// --- Good: Segregated interfaces ---
class UserReader {
public:
    virtual void findById(const std::string& id) = 0;
    virtual ~UserReader() = default;
};

class UserWriter {
public:
    virtual void save(const std::string& id, const std::string& name) = 0;
    virtual ~UserWriter() = default;
};

// --- Concrete ---
class PostgresUserRepository : public UserReader, public UserWriter {
public:
    void findById(const std::string& id) override {
        std::cout << "  [DB] SELECT * FROM users WHERE id = " << id << "\n";
    }
    void save(const std::string& id, const std::string& name) override {
        std::cout << "  [DB] INSERT INTO users id=" << id << " name=" << name << "\n";
    }
};

class UserAuthService {
    UserReader& reader;
public:
    UserAuthService(UserReader& r) : reader(r) {}
    void authenticate(const std::string& id) { reader.findById(id); }
};

class UserRegistrationService {
    UserWriter& writer;
public:
    UserRegistrationService(UserWriter& w) : writer(w) {}
    void registerUser(const std::string& id, const std::string& name) { writer.save(id, name); }
};

int main() {
    PostgresUserRepository repo;
    UserAuthService(repo).authenticate("42");
    UserRegistrationService(repo).registerUser("99", "bob");
    return 0;
}
<!-- @endtabs -->

## When to Split

| Signal | Action |
|---|---|
| Interface has "and" in its name | \`UserReadAndWriteAndAudit\` → split |
| A method is only used by 20% of consumers | That method belongs in a separate interface |
| Changes to one method require recompiling many consumers | That consumer needs a narrower contract |
| \`throw new UnsupportedOperationException\` in any implementation | The interface is too broad for that implementor |

## Interview Checklist

1. Start from USE CASES (what each client needs), not ENTITIES
2. Design narrow interfaces around workflows
3. Inject the smallest required contract in each service
4. Combine interfaces only in concrete implementations (they implement multiple small interfaces)

## Where This Appears in LLD Problems

- **Splitwise** (#5): \`ExpenseReader\`, \`ExpenseWriter\`, \`BalanceCalculator\` (segregate from a monolithic \`ExpenseManager\`)
- **ATM** (#13): \`CashDispenser\`, \`CardReader\`, \`AccountReader\`, \`TransactionWriter\`
- **Library Management** (#12): \`BookCatalogReader\`, \`BorrowingManager\`, \`NotificationDispatcher\`
- **Cab Sharing** (#23): \`TripReader\`, \`TripMatcher\`, \`PaymentCollector\`

## 3-Minute Revision Card

- ISP: don't depend on methods you don't call
- Fat interface → many \`throw UnsupportedOperationException\` → split
- Design from CLIENT needs, not ENTITY structure
- Concrete classes implement MANY small interfaces (not one large one)`;
