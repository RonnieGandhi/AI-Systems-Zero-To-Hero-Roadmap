import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "Composite Pattern";
export const summary = "Composite gives the leaves and the containers of a tree one shared interface, so an operation such as getSize works the same on a single file or on a whole directory and a container just applies it to each child. Reach for it when a problem has nested groups and you want recursion without type checks.";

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
          <p>Many problems contain a tree with two kinds of node. Leaves do real work and containers hold other nodes. A file system is the classic case, where a directory contains files and other directories. Without a shared interface, every caller has to check whether a node is a file or a directory before it can ask for a size or print a name.</p>
          <p>Composite gives both kinds of node the same interface. Operations such as <code>getSize()</code> or <code>display()</code> work identically on a leaf (a file) and on a container (a directory), and a container simply applies the operation to each of its children.</p>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Where Composite Appears in LLD Problems",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>Three problems genuinely build a composite. Each line names the classes that play the component, leaf and composite roles in the Java blueprint.</p>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">File System (Unix-like)</Link> is the purest case. <code>FileSystemNode</code> is the component, <code>File</code> is the leaf and <code>Directory</code> is the composite. <code>Directory.getSize()</code> adds up <code>getSize()</code> over its children, so asking the root for its size needs no type checks.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/35-smart-home-system" className="content-internal-link">Smart Home System</Link> composes commands instead of nodes. <code>MacroCommand</code> implements <code>Command</code> and holds a list of other commands. Its <code>execute()</code> runs each child in order and its <code>undo()</code> runs them in reverse, so a Good Night scene reaches <code>RemoteControl</code> as one command. See the <Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command Pattern</Link> for the other half of this design.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management System</Link> composes rules. <code>AndSpecification</code> implements <code>CouponSpecification</code> and holds a list of other specifications, and its <code>isSatisfiedBy</code> is true only when every child is. A <code>Coupon</code> can therefore hold one <code>MinAmountSpecification</code> or an <code>AndSpecification</code> of several without knowing the difference.</li>
          </ul>
          <p>Tree shaped data alone is not Composite. The <Link prefetch={false} href="/machine-coding/problems/57-email-client" className="content-internal-link">Email Client</Link> and <Link prefetch={false} href="/machine-coding/problems/65-image-gallery" className="content-internal-link">Image Gallery</Link> keep folders in a map linked by parent ids, and <Link prefetch={false} href="/machine-coding/problems/83-quora-lld" className="content-internal-link">Quora (LLD)</Link> does the same for topics. Their nodes are plain data classes with no shared leaf and container interface, and any recursion lives in a service method, so they are ordinary trees.</p>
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
// FileSystemNode is the Component. FileNode is the Leaf. DirectoryNode is the
// Composite holding a list of child nodes.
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
// An organization chart that prints a manager and everyone reporting to them.
//
// WHERE THE COMPONENT FITS IN:
// Employee is the Component interface. Developer is the Leaf. Manager is the
// Composite holding a list of subordinate employees.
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
