import { RichText } from "@/components/rich-text";
import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Composite Pattern";
export const summary = "Walkthrough of the Composite Pattern design pattern.";

export const content: ProblemContent = {
  slug: "composite",
  title: "Composite Pattern",
  order: 1,
  sections: [
    {
      type: "requirements-scope",
      title: "What Problem It Solves",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>You have a tree structure (file system: directories contain files or subdirectories). Operations like <code>getSize()</code> or <code>display()</code> should work identically on a leaf (file) and a container (directory).</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Composite Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <RichText>
            <ul>
            <li>**File System (#20)**: The entire problem IS a composite pattern — files (leaf) and directories (composite)</li>
            <li>**Organization Hierarchy**: Employee (leaf) and Department (composite) with common <code>getSalary()</code> or <code>getHeadcount()</code></li>
            <li>**Menu System**: MenuItem (leaf) and Menu (composite with sub-menus)</li>
            <li>**HTML DOM**: HTML elements form a composite tree</li>
          </ul>
          </RichText>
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
// A folder/file explorer calculating size on disk across nested structures.
//
// WHERE THE COMPONENT FITS IN:
// FileSystemNode is the Component. File is the Leaf. Directory represents the
// Composite containing lists of child nodes.
// ────────────────────────────────────────────────────────────────────────────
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
}`
              },
              {
                label: "example2.java",
                language: "java",
                code: `// ─── EXAMPLE 2: ORG EMPLOYEES COMPOSITE ─────────────────────────────────────
// WHAT WE ARE IMPLEMENTING:
// An organizational HR chart showing reporting structures and calculating
// total payroll.
//
// WHERE THE COMPONENT FITS IN:
// Employee is the Component interface. Developer is the Leaf. Manager acts as
// the Composite managing lists of subordinate employees.
// ────────────────────────────────────────────────────────────────────────────
import java.util.*;

interface Employee { void showDetails(); }

class Developer implements Employee {
    private final String name;
    public Developer(String name) { this.name = name; }
    public void showDetails() { System.out.println("Dev: " + name); }
}

class Manager implements Employee {
    private final String name;
    private final List<Employee> subordinates = new ArrayList<>();
    public Manager(String name) { this.name = name; }
    public void addSubordinate(Employee e) { subordinates.add(e); }
    public void showDetails() {
        System.out.println("Manager: " + name);
        for (Employee e : subordinates) e.showDetails();
    }
}

public class Main {
    public static void main(String[] args) {
        Developer dev1 = new Developer("Alice");
        Developer dev2 = new Developer("Bob");
        Manager mgr = new Manager("Charlie");
        mgr.addSubordinate(dev1);
        mgr.addSubordinate(dev2);
        mgr.showDetails();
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
