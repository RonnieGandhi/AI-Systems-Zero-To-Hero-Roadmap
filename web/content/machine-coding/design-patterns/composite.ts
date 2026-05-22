export const title = "Composite Pattern";
export const summary = "| | |";
export const content = `# Composite Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — for tree structures where leaf and container are treated uniformly |
| **Appears in** | File System, Organization hierarchy, Menu/MenuItem, GUI widget tree, HTML DOM, Category tree |

## What Problem It Solves

You have a tree structure (file system: directories contain files or subdirectories). Operations like \`getSize()\` or \`display()\` should work identically on a leaf (file) and a container (directory).

## The Pattern

<!-- @tabs -->
// @java
import java.util.ArrayList;
import java.util.List;

// --- Component ---
interface FileSystemNode {
    String getName();
    int getSize();
    void display(String indent);
}

// --- Leaf ---
class FileNode implements FileSystemNode {
    private final String name;
    private final int size;

    public FileNode(String name, int size) { this.name = name; this.size = size; }

    public String getName() { return name; }
    public int getSize() { return size; }
    public void display(String indent) { System.out.println(indent + "📄 " + name + " (" + size + " bytes)"); }
}

// --- Composite ---
class DirectoryNode implements FileSystemNode {
    private final String name;
    private final List<FileSystemNode> children = new ArrayList<>();

    public DirectoryNode(String name) { this.name = name; }

    public void add(FileSystemNode node) { children.add(node); }
    public void remove(FileSystemNode node) { children.remove(node); }

    public String getName() { return name; }

    public int getSize() {
        return children.stream().mapToInt(FileSystemNode::getSize).sum();
    }

    public void display(String indent) {
        System.out.println(indent + "📁 " + name + "/ (" + getSize() + " bytes)");
        for (FileSystemNode child : children) {
            child.display(indent + "  ");
        }
    }
}

public class Main {
    public static void main(String[] args) {
        // Build tree
        DirectoryNode root = new DirectoryNode("root");

        DirectoryNode docs = new DirectoryNode("docs");
        docs.add(new FileNode("readme.md", 500));
        docs.add(new FileNode("guide.pdf", 2000));

        DirectoryNode src = new DirectoryNode("src");
        src.add(new FileNode("main.java", 1200));
        src.add(new FileNode("utils.java", 800));

        root.add(docs);
        root.add(src);
        root.add(new FileNode(".gitignore", 50));

        // Uniform operation on tree
        root.display("");
        System.out.println("\\nTotal size: " + root.getSize() + " bytes");
    }
}
// @python
from abc import ABC, abstractmethod

class FileSystemNode(ABC):
    @abstractmethod
    def get_name(self) -> str: pass
    @abstractmethod
    def get_size(self) -> int: pass
    @abstractmethod
    def display(self, indent: str = ""): pass

class FileNode(FileSystemNode):
    def __init__(self, name: str, size: int):
        self.name = name; self.size = size
    def get_name(self) -> str: return self.name
    def get_size(self) -> int: return self.size
    def display(self, indent: str = ""):
        print(f"{indent}📄 {self.name} ({self.size} bytes)")

class DirectoryNode(FileSystemNode):
    def __init__(self, name: str):
        self.name = name; self.children = []
    def add(self, node: FileSystemNode): self.children.append(node)
    def get_name(self) -> str: return self.name
    def get_size(self) -> int: return sum(c.get_size() for c in self.children)
    def display(self, indent: str = ""):
        print(f"{indent}📁 {self.name}/ ({self.get_size()} bytes)")
        for c in self.children: c.display(indent + "  ")

if __name__ == "__main__":
    root = DirectoryNode("root")
    docs = DirectoryNode("docs")
    docs.add(FileNode("readme.md", 500))
    src = DirectoryNode("src")
    src.add(FileNode("main.py", 800))
    root.add(docs)
    root.add(src)
    root.add(FileNode(".gitignore", 50))
    root.display("")
    print(f"\nTotal: {root.get_size()} bytes")
// @c++
#include <iostream>
#include <vector>
#include <memory>

class FileSystemNode {
public:
    virtual std::string getName() const = 0;
    virtual int getSize() const = 0;
    virtual void display(const std::string& indent = "") const = 0;
    virtual ~FileSystemNode() = default;
};

class FileNode : public FileSystemNode {
    std::string name;
    int size;
public:
    FileNode(const std::string& name, int size) : name(name), size(size) {}
    std::string getName() const override { return name; }
    int getSize() const override { return size; }
    void display(const std::string& indent) const override {
        std::cout << indent << name << " (" << size << " bytes)\n";
    }
};

class DirectoryNode : public FileSystemNode {
    std::string name;
    std::vector<std::unique_ptr<FileSystemNode>> children;
public:
    DirectoryNode(const std::string& name) : name(name) {}
    void add(std::unique_ptr<FileSystemNode> child) { children.push_back(std::move(child)); }
    std::string getName() const override { return name; }
    int getSize() const override {
        int total = 0;
        for (const auto& c : children) total += c->getSize();
        return total;
    }
    void display(const std::string& indent) const override {
        std::cout << indent << name << "/\n";
        for (const auto& c : children) c->display(indent + "  ");
    }
};

int main() {
    auto root = std::make_unique<DirectoryNode>("root");
    root->add(std::make_unique<FileNode>("main.cpp", 1200));
    root->display();
    return 0;
}
<!-- @endtabs -->

## Where Composite Appears in LLD Problems

- **File System** (#20): The entire problem IS a composite pattern — files (leaf) and directories (composite)
- **Organization Hierarchy**: Employee (leaf) and Department (composite) with common \`getSalary()\` or \`getHeadcount()\`
- **Menu System**: MenuItem (leaf) and Menu (composite with sub-menus)
- **HTML DOM**: HTML elements form a composite tree

## 3-Minute Revision Card

- Composite = tree of objects where leaf and composite share the same interface
- Operations (getSize, display, render) work uniformly on single items and containers
- LLD: File system, organization tree, menu hierarchy, HTML DOM`;
