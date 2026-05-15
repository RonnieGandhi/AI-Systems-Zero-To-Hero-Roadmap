export const title = "Iterator Pattern";
export const summary = "| | |";
export const content = `# Iterator Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low — built into every modern language, but the design is important for custom collections |
| **Appears in** | Custom collection traversal, tree traversal (in-order, pre-order), paginated data access |

## What Problem It Solves

Provide a way to access elements of an aggregate object sequentially without exposing its underlying representation.

## The Pattern

<!-- @tabs -->
// @java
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
}
// @python
from typing import List, Iterator as IterType

class BrowseHistory:
    def __init__(self):
        self._urls: List[str] = []

    def push(self, url: str):
        self._urls.append(url)

    def __iter__(self) -> IterType[str]:
        return iter(self._urls)

if __name__ == "__main__":
    history = BrowseHistory()
    history.push("google.com")
    history.push("github.com")
    for url in history:
        print(f"  {url}")
// @c++
#include <iostream>
#include <vector>

template<typename T>
class Iterator {
public:
    virtual bool hasNext() = 0;
    virtual T next() = 0;
    virtual ~Iterator() = default;
};

class BrowseHistory {
    std::vector<std::string> urls;
public:
    void push(const std::string& url) { urls.push_back(url); }

    class ListIterator : public Iterator<std::string> {
        const std::vector<std::string>& urls;
        size_t index = 0;
    public:
        ListIterator(const std::vector<std::string>& u) : urls(u) {}
        bool hasNext() override { return index < urls.size(); }
        std::string next() override { return urls[index++]; }
    };

    ListIterator createIterator() { return ListIterator(urls); }
};

int main() {
    BrowseHistory h;
    h.push("google.com");
    h.push("github.com");
    auto it = h.createIterator();
    while (it.hasNext()) std::cout << "  " << it.next() << "\n";
    return 0;
}
<!-- @endtabs -->

## 3-Minute Revision Card

- Iterator = sequential access to collection elements without exposing the internal structure
- Java: \`java.util.Iterator<T>\`, Python: \`__iter__\` + \`__next__\`
- Custom iterators enable different traversal strategies (depth-first, breadth-first, sorted order)`;
