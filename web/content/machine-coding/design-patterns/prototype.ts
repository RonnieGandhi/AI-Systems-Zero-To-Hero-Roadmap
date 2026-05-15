export const title = "Prototype Pattern";
export const summary = "| | |";
export const content = `# Prototype Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — useful when object creation is expensive |
| **Appears in** | Cache (clone cached objects), Document editor (duplicate shapes), Game dev (spawn enemies), Config templates |

## What Problem It Solves

Creating a copy of an object is expensive (DB query, network call) or complex (deep graph of nested objects). Instead of re-creating from scratch, clone an existing instance and modify what's different.

## The Pattern

<!-- @tabs -->
// @java
// --- Prototype interface ---
interface ClonableDocument<T> {
    T clone();
}

// --- Concrete prototype ---
class ReportDocument implements ClonableDocument<ReportDocument> {
    private final String title;
    private final String author;
    private final java.util.List<String> sections;
    private final java.util.Map<String, Object> metadata;

    public ReportDocument(String title, String author) {
        this.title = title;
        this.author = author;
        this.sections = new java.util.ArrayList<>();
        this.metadata = new java.util.HashMap<>();
        // Simulated expensive load
        loadFromDatabase();
    }

    private void loadFromDatabase() {
        System.out.println("  [DB] Loading report template...");
        sections.add("Executive Summary");
        sections.add("Findings");
        sections.add("Recommendations");
        metadata.put("template", "annual");
        metadata.put("version", "v2");
    }

    // Private copy constructor — the actual prototype mechanism
    private ReportDocument(ReportDocument source) {
        this.title = source.title;
        this.author = source.author;
        this.sections = new java.util.ArrayList<>(source.sections);  // Deep copy
        this.metadata = new java.util.HashMap<>(source.metadata);
    }

    public ReportDocument clone() {
        System.out.println("  [Clone] Creating copy (no DB load)");
        return new ReportDocument(this);
    }

    public void setTitle(String title) { this.title = title; }

    @Override
    public String toString() {
        return "Report{title='" + title + "', author='" + author +
               "', sections=" + sections + "}";
    }
}

public class Main {
    public static void main(String[] args) {
        // Expensive creation — happens once
        ReportDocument template = new ReportDocument("Annual Report", "Default");

        // Cheap clones — customize each
        ReportDocument report1 = template.clone();
        report1.setTitle("2024 Annual Report");

        ReportDocument report2 = template.clone();
        report2.setTitle("2025 Annual Report");

        System.out.println(report1);
        System.out.println(report2);
    }
}
// @python
import copy

class ReportDocument:
    def __init__(self, title: str, author: str):
        self.title = title
        self.author = author
        self.sections = []
        self.metadata = {}
        self._load_from_db()

    def _load_from_db(self):
        print("  [DB] Loading report template...")
        self.sections = ["Executive Summary", "Findings", "Recommendations"]
        self.metadata = {"template": "annual", "version": "v2"}

    def clone(self):
        print("  [Clone] Creating copy (no DB load)")
        return copy.deepcopy(self)

    def __repr__(self):
        return f"Report(title={self.title})"

if __name__ == "__main__":
    template = ReportDocument("Annual Report", "Default")
    r1 = template.clone()
    r1.title = "2024 Annual Report"
    r2 = template.clone()
    r2.title = "2025 Annual Report"
    print(r1, r2)
// @c++
#include <iostream>
#include <string>
#include <vector>
#include <memory>

class ReportDocument {
    std::string title, author;
    std::vector<std::string> sections;
public:
    ReportDocument(const std::string& title, const std::string& author)
        : title(title), author(author) {
        std::cout << "  [DB] Loading...\n";
        sections = {"Summary", "Findings", "Recommendations"};
    }

    // Copy constructor (the clone)
    ReportDocument(const ReportDocument& other)
        : title(other.title), author(other.author), sections(other.sections) {
        std::cout << "  [Clone] Copying (no DB)\n";
    }

    std::unique_ptr<ReportDocument> clone() const {
        return std::make_unique<ReportDocument>(*this);
    }

    void setTitle(const std::string& t) { title = t; }

    friend std::ostream& operator<<(std::ostream& os, const ReportDocument& d) {
        return os << "Report(title=" << d.title << ")";
    }
};

int main() {
    ReportDocument template("Annual Report", "Default");
    auto r1 = template.clone(); r1->setTitle("2024 Annual");
    auto r2 = template.clone(); r2->setTitle("2025 Annual");
    std::cout << *r1 << "\n" << *r2 << "\n";
    return 0;
}
<!-- @endtabs -->

## Shallow vs Deep Copy

| | Shallow | Deep |
|---|---|---|
| **Copies** | References only | Creates new independent objects |
| **Risk** | Mutations affect both original and clone | Safe — independent |
| **Performance** | Fast | Slower for deep graphs |
| **Use when** | Immutable children, or read-only shared state | Full isolation needed |

## Where Prototype Appears in LLD

- **Cache** (#31): Clone a cached response instead of re-fetching
- **Document Editor** (not in problems, but common): Duplicate shapes/objects
- **Config** (#15): Clone default config, modify specific values

## 3-Minute Revision Card

- Prototype = clone instead of create from scratch
- Use when: creation is expensive (DB/network) or object structure is complex
- Shallow copy for immutable children, deep copy for mutable state
- Java: Cloneable + copy constructor (safer than \`Object.clone()\`). Python: \`copy.deepcopy\`. C++: copy constructor.`;
