import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Interface Segregation Principle (ISP)";
export const summary = "Walkthrough of the Interface Segregation Principle (ISP) design pattern.";

export const content: ProblemContent = {
  slug: "interfacesegregation",
  title: "Interface Segregation Principle (ISP)",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "Core Idea",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Clients should not depend on methods they do not use.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A monolithic <code>UserRepository</code> interface forces every consumer to depend on methods they don't need.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Split",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Signal", "Action"]}
            rows={[
              {
                "Signal": "Interface has \"and\" in its name",
                "Action": "`UserReadAndWriteAndAudit` → split"
              },
              {
                "Signal": "A method is only used by 20% of consumers",
                "Action": "That method belongs in a separate interface"
              },
              {
                "Signal": "Changes to one method require recompiling many consumers",
                "Action": "That consumer needs a narrower contract"
              },
              {
                "Signal": "`throw new UnsupportedOperationException` in any implementation",
                "Action": "The interface is too broad for that implementor"
              }
            ]}
          />
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Interview Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <ol>
            <li>Start from USE CASES (what each client needs), not ENTITIES</li>
            <li>Design narrow interfaces around workflows</li>
            <li>Inject the smallest required contract in each service</li>
            <li>Combine interfaces only in concrete implementations (they implement multiple small interfaces)</li>
          </ol>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where This Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**Splitwise (#5)**: <code>ExpenseReader</code>, <code>ExpenseWriter</code>, <code>BalanceCalculator</code> (segregate from a monolithic <code>ExpenseManager</code>)</li>
            <li>**ATM (#13)**: <code>CashDispenser</code>, <code>CardReader</code>, <code>AccountReader</code>, <code>TransactionWriter</code></li>
            <li>**Library Management (#12)**: <code>BookCatalogReader</code>, <code>BorrowingManager</code>, <code>NotificationDispatcher</code></li>
            <li>**Cab Sharing (#23)**: <code>TripReader</code>, <code>TripMatcher</code>, <code>PaymentCollector</code></li>
          </ul>
          </RichText>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "The Fix",
      icon: "💻",
      content: (
        <>
          <div className="stack-md">
            <p>Split into narrow, role-based interfaces.</p>
          </div>
          <div className="stack-md">
            <CodeTabs
              tabs={[
                {
                  label: "example1.java",
                  language: "java",
                  code: `// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// A smart multifunction printer system where specialized machines implement
// only what they actually do.
//
// WHERE THE PRINCIPLE FITS IN:
// Split the monolithic Machine interface into highly cohesive interfaces:
// Printer, Scanner, and Fax. A basic printer implements only Printer,
// preventing unused methods.
// ────────────────────────────────────────────────────────────────────────────
import java.util.List;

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
}`
                }
              ]}
            />
          </div>
        </>
      ),
    }
  ],
};
