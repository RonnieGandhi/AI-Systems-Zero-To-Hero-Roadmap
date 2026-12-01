import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Interface Segregation Principle (ISP)";
export const summary = "The Interface Segregation Principle says a class should depend only on the methods it actually calls, so large interfaces are split into small role-based ones. Reach for it when consumers stub out methods they never use or recompile whenever an unrelated method changes.";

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
          <p>Clients should not depend on methods they do not use. When one interface bundles several roles, every implementor must provide every method and every consumer is coupled to methods it never calls. The fix is to give each role its own small interface, so a class depends only on the contract it needs. A class that plays several roles can still implement several small interfaces.</p>
        </div>
      ),
    },
    {
      type: "requirements-scope",
      title: "The Violation",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>A monolithic <code>UserRepository</code> interface that mixes lookups, writes, audit trails and exports forces every consumer to depend on methods they do not need. A read-only report service must still see <code>delete</code>, and any change to the export method touches every class that uses the interface.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "When to Split",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Splitting every interface is as bad as never splitting. These four signals tell you when a split is worth the extra types.</p>
          <ContentTable
            headers={["Signal", "Action"]}
            rows={[
              {
                "Signal": "Interface has \"and\" in its name",
                "Action": "Split `UserReadAndWriteAndAudit` into `UserReader`, `UserWriter` and `UserAuditor`"
              },
              {
                "Signal": "A method is used by only a small share of consumers",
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
          <p>The last signal is also a break of the <Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle</Link>, because a caller cannot safely use that implementation wherever the interface is expected. Segregation also supports the <Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle</Link>, since each small interface describes one reason to change.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Interview Checklist",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>Use these four steps to apply the principle when you design a service layer in an interview.</p>
          <ol>
            <li>Start from use cases, meaning what each client needs, and not from entities.</li>
            <li>Design narrow interfaces around workflows.</li>
            <li>Inject the smallest required contract into each service.</li>
            <li>Combine interfaces only in concrete implementations, which can implement several small interfaces.</li>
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
          <p>Most LLD problems already use small interfaces, so few of them need an explicit split of a fat one. The clearest form of the principle in the problem set is the one-method role interface, where each collaborator sees only the single method it calls.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/109-helpdesk-ticketing" className="content-internal-link">Helpdesk Ticketing System</Link> gives each collaborator its own narrow contract. <code>Dispatcher</code> asks only an <code>AssignmentStrategy</code> to <code>pick</code> an agent, <code>SlaTracker</code> notifies only an <code>SlaListener</code> through <code>onSlaEvent</code>, and the <code>Clock</code> interface exposes only <code>now</code>. <code>EscalationObserver</code> implements <code>SlaListener</code> alone, so it is never forced to provide assignment or time methods.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/106-traffic-signal-controller" className="content-internal-link">Traffic Signal Controller</Link> depends on three tiny contracts. <code>Clock</code> supplies only <code>nowMs</code>, <code>TimingPlan</code> supplies only <code>greenMs</code> so that <code>FixedTimePlan</code> and <code>ActuatedPlan</code> can be swapped, and <code>SignalListener</code> receives only <code>phaseChanged</code> with an immutable <code>Snapshot</code> instead of the mutable intersection.</li>
          </ul>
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
// A user repository where each client depends only on the operations it uses.
//
// WHERE THE PRINCIPLE FITS IN:
// The fat UserRepository interface is split into cohesive interfaces:
// UserReader, UserWriter, UserAuditReader and UserAnalyticsReader.
// PostgresUserRepository implements all four. UserAuthService takes only a
// UserReader, UserRegistrationService only a UserWriter and UserAdminService
// only a UserAuditReader.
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
