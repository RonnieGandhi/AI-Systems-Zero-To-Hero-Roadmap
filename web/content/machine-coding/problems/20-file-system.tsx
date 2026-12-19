import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "File System (Unix-like)";
export const summary = "Design an in-memory Unix-like file system using the Composite Pattern to manage directories and files uniformly, supported by fine-grained read-write locks for safe concurrent operations and recursive resolution.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Composite Pattern, Concurrent Read/Write Locks, Hierarchical Path Resolution";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.locks.*;

abstract class FileSystemNode {
    protected final String name;
    protected Directory parent;
    protected final long creationTime;
    protected long lastModifiedTime;

    public FileSystemNode(String name) {
        this.name = name;
        this.creationTime = System.currentTimeMillis();
        this.lastModifiedTime = this.creationTime;
    }

    public String getName() { return name; }
    public Directory getParent() { return parent; }
    public void setParent(Directory parent) { this.parent = parent; }

    public abstract boolean isDirectory();
    public abstract int getSize();
}

class File extends FileSystemNode {
    private String content = "";
    private final ReadWriteLock rwLock = new ReentrantReadWriteLock();

    public File(String name) {
        super(name);
    }

    @Override
    public boolean isDirectory() { return false; }

    public String read() {
        rwLock.readLock().lock();
        try {
            return content;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public void write(String newContent) {
        rwLock.writeLock().lock();
        try {
            this.content = newContent;
            this.lastModifiedTime = System.currentTimeMillis();
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    @Override
    public int getSize() {
        rwLock.readLock().lock();
        try {
            return content.length();
        } finally {
            rwLock.readLock().unlock();
        }
    }
}

class Directory extends FileSystemNode {
    private final Map<String, FileSystemNode> children = new HashMap<>();
    private final ReadWriteLock rwLock = new ReentrantReadWriteLock();

    public Directory(String name) {
        super(name);
    }

    @Override
    public boolean isDirectory() { return true; }

    public Map<String, FileSystemNode> getChildren() {
        rwLock.readLock().lock();
        try {
            return new HashMap<>(children);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public void addChild(FileSystemNode node) {
        rwLock.writeLock().lock();
        try {
            node.setParent(this);
            children.put(node.getName(), node);
            this.lastModifiedTime = System.currentTimeMillis();
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void removeChild(String name) {
        rwLock.writeLock().lock();
        try {
            FileSystemNode removed = children.remove(name);
            if (removed != null) {
                removed.setParent(null);
                this.lastModifiedTime = System.currentTimeMillis();
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    @Override
    public int getSize() {
        rwLock.readLock().lock();
        try {
            int totalSize = 0;
            for (FileSystemNode child : children.values()) {
                totalSize += child.getSize();
            }
            return totalSize;
        } finally {
            rwLock.readLock().unlock();
        }
    }
}

class FileSystem {
    private final Directory root = new Directory("/");
    private final ReadWriteLock globalLock = new ReentrantReadWriteLock();

    public Directory getRoot() { return root; }

    public FileSystemNode resolvePath(String path) {
        globalLock.readLock().lock();
        try {
            if (path == null || path.isEmpty()) return null;
            if (path.equals("/")) return root;

            String[] tokens = path.split("/");
            FileSystemNode current = root;

            for (String token : tokens) {
                if (token.isEmpty() || token.equals(".")) continue;
                if (token.equals("..")) {
                    current = current.getParent() != null ? current.getParent() : root;
                    continue;
                }

                if (!current.isDirectory()) return null;
                
                Directory currentDir = (Directory) current;
                current = currentDir.getChildren().get(token);
                if (current == null) return null;
            }
            return current;
        } finally {
            globalLock.readLock().unlock();
        }
    }

    public void mkdir(String path, boolean recursive) {
        globalLock.writeLock().lock();
        try {
            String[] tokens = path.split("/");
            Directory current = root;

            for (int i = 0; i < tokens.length; i++) {
                String token = tokens[i];
                if (token.isEmpty() || token.equals(".") || token.equals("..")) continue;

                FileSystemNode next = current.getChildren().get(token);
                if (next == null) {
                    if (i == tokens.length - 1 || recursive) {
                        Directory newDir = new Directory(token);
                        current.addChild(newDir);
                        current = newDir;
                    } else {
                        throw new IllegalArgumentException("Path directory does not exist: " + token);
                    }
                } else if (next.isDirectory()) {
                    current = (Directory) next;
                } else {
                    throw new IllegalStateException("Name conflict: " + token + " is a file");
                }
            }
        } finally {
            globalLock.writeLock().unlock();
        }
    }

    public void createFile(String path, String content) {
        globalLock.writeLock().lock();
        try {
            int lastSlash = path.lastIndexOf('/');
            String parentPath = path.substring(0, Math.max(1, lastSlash));
            String fileName = path.substring(lastSlash + 1);

            mkdir(parentPath, true);
            FileSystemNode parent = resolvePath(parentPath);
            if (parent != null && parent.isDirectory()) {
                Directory parentDir = (Directory) parent;
                File newFile = new File(fileName);
                newFile.write(content);
                parentDir.addChild(newFile);
            }
        } finally {
            globalLock.writeLock().unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== In-Memory File System Driver ===");
        FileSystem fs = new FileSystem();

        fs.createFile("/etc/hosts", "127.0.0.1 localhost");
        fs.createFile("/var/log/syslog", "System started successfully.");

        Directory varDir = (Directory) fs.resolvePath("/var");
        System.out.println("Resolved /var/log/syslog content: " + ((File) fs.resolvePath("/var/log/syslog")).read());
        System.out.println("Total space used in /var directory: " + varDir.getSize() + " bytes");

        // Concurrent reads/writes
        new Thread(() -> {
            File syslog = (File) fs.resolvePath("/var/log/syslog");
            syslog.write("Append content securely in concurrent thread.");
        }).start();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export abstract class FileSystemNode {
  public creationTime = Date.now();
  public lastModifiedTime = Date.now();
  public parent: Directory | null = null;

  constructor(public readonly name: string) {}

  public abstract isDirectory(): boolean;
  public abstract getSize(): number;
}

export class File extends FileSystemNode {
  private content = "";

  public isDirectory(): boolean { return false; }

  public read(): string {
    return this.content;
  }

  public write(newContent: string): void {
    this.content = newContent;
    this.lastModifiedTime = Date.now();
  }

  public getSize(): number {
    return this.content.length;
  }
}

export class Directory extends FileSystemNode {
  public readonly children = new Map<string, FileSystemNode>();

  public isDirectory(): boolean { return true; }

  public getChildren(): Map<string, FileSystemNode> {
    return new Map(this.children);
  }

  public addChild(node: FileSystemNode): void {
    node.parent = this;
    this.children.set(node.name, node);
    this.lastModifiedTime = Date.now();
  }

  public removeChild(name: string): void {
    const node = this.children.get(name);
    if (node) {
      node.parent = null;
      this.children.delete(name);
      this.lastModifiedTime = Date.now();
    }
  }

  public getSize(): number {
    let totalSize = 0;
    this.children.forEach((child) => {
      totalSize += child.getSize();
    });
    return totalSize;
  }
}

export class FileSystem {
  private readonly root = new Directory("/");

  public getRoot(): Directory {
    return this.root;
  }

  public resolvePath(path: string): FileSystemNode | null {
    if (!path) return null;
    if (path === "/") return this.root;

    const tokens = path.split("/").filter(Boolean);
    let current: FileSystemNode = this.root;

    for (const token of tokens) {
      if (token === ".") continue;
      if (token === "..") {
        current = current.parent || this.root;
        continue;
      }

      if (!current.isDirectory()) return null;
      const child = (current as Directory).getChildren().get(token);
      if (!child) return null;
      current = child;
    }
    return current;
  }

  public mkdir(path: string, recursive = false): void {
    const tokens = path.split("/").filter(Boolean);
    let current = this.root;

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      let next = current.getChildren().get(token);

      if (!next) {
        if (i === tokens.length - 1 || recursive) {
          const newDir = new Directory(token);
          current.addChild(newDir);
          current = newDir;
        } else {
          throw new Error(\`Path directory segment \${token} does not exist\`);
        }
      } else if (next.isDirectory()) {
        current = next as Directory;
      } else {
        throw new Error(\`Name conflict: \${token} is a file\`);
      }
    }
  }

  public createFile(path: string, content: string): void {
    const lastSlash = path.lastIndexOf("/");
    const parentPath = path.substring(0, Math.max(1, lastSlash));
    const fileName = path.substring(lastSlash + 1);

    this.mkdir(parentPath, true);
    const parent = this.resolvePath(parentPath);
    if (parent && parent.isDirectory()) {
      const file = new File(fileName);
      file.write(content);
      (parent as Directory).addChild(file);
    }
  }
}

export function runDriver(): void {
  console.log("=== In-Memory File System TS Simulation ===");
  const fs = new FileSystem();

  fs.createFile("/etc/hosts", "127.0.0.1 localhost");
  fs.createFile("/var/log/syslog", "System boot log info.");

  const syslogFile = fs.resolvePath("/var/log/syslog") as File;
  console.log(\`Resolved File (/var/log/syslog) content: \${syslogFile.read()}\`);

  const varDir = fs.resolvePath("/var") as Directory;
  console.log(\`Total space in /var: \${varDir.getSize()} bytes\`);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import threading

class FileSystemNode:
    def __init__(self, name: str):
        self.name = name
        self.creation_time = int(time.time() * 1000)
        self.last_modified_time = self.creation_time
        self.parent = None

    def is_directory(self) -> bool:
        pass

    def get_size(self) -> int:
        pass

class File(FileSystemNode):
    def __init__(self, name: str):
        super().__init__(name)
        self._content = ""
        self._lock = threading.Lock()

    def is_directory(self) -> bool:
        return False

    def read(self) -> str:
        with self._lock:
            return self._content

    def write(self, new_content: str):
        with self._lock:
            self._content = new_content
            self.last_modified_time = int(time.time() * 1000)

    def get_size(self) -> int:
        with self._lock:
            return len(self._content)

class Directory(FileSystemNode):
    def __init__(self, name: str):
        super().__init__(name)
        self.children = {}
        self._lock = threading.Lock()

    def is_directory(self) -> bool:
        return True

    def get_children(self) -> dict:
        with self._lock:
            return dict(self.children)

    def add_child(self, node: FileSystemNode):
        with self._lock:
            node.parent = self
            self.children[node.name] = node
            self.last_modified_time = int(time.time() * 1000)

    def remove_child(self, name: str):
        with self._lock:
            removed = self.children.pop(name, None)
            if removed:
                removed.parent = None
                self.last_modified_time = int(time.time() * 1000)

    def get_size(self) -> int:
        with self._lock:
            total_size = 0
            for child in self.children.values():
                total_size += child.get_size()
            return total_size

class FileSystem:
    def __init__(self):
        self.root = Directory("/")
        self._global_lock = threading.Lock()

    def resolve_path(self, path: str) -> FileSystemNode | None:
        with self._global_lock:
            if not path:
                return None
            if path == "/":
                return self.root

            tokens = [t for t in path.split("/") if t]
            current = self.root

            for token in tokens:
                if token == ".":
                    continue
                if token == "..":
                    current = current.parent if current.parent else self.root
                    continue

                if not current.is_directory():
                    return None

                children = current.get_children()
                child = children.get(token)
                if not child:
                    return None
                current = child

            return current

    def mkdir(self, path: str, recursive: bool = False):
        with self._global_lock:
            tokens = [t for t in path.split("/") if t]
            current = self.root

            for idx, token in enumerate(tokens):
                children = current.get_children()
                next_node = children.get(token)

                if not next_node:
                    if idx == len(tokens) - 1 or recursive:
                        new_dir = Directory(token)
                        current.add_child(new_dir)
                        current = new_dir
                    else:
                        raise ValueError(f"Path segment '{token}' does not exist")
                elif next_node.is_directory():
                    current = next_node
                else:
                    raise FileExistsError(f"Name conflict: '{token}' is a file")

    def create_file(self, path: str, content: str):
        last_slash = path.rfind("/")
        parent_path = path[:max(1, last_slash)]
        file_name = path[last_slash + 1:]

        if not self.resolve_path(parent_path):
            self.mkdir(parent_path, recursive=True)

        parent = self.resolve_path(parent_path)
        if parent and parent.is_directory():
            f = File(file_name)
            f.write(content)
            parent.add_child(f)

if __name__ == "__main__":
    fs = FileSystem()
    fs.mkdir("/usr/local/bin", recursive=True)
    fs.create_file("/usr/local/bin/script.sh", "echo 'Hello World'")
    
    script = fs.resolve_path("/usr/local/bin/script.sh")
    print(f"Content of script: {script.read()}")
    
    usr_dir = fs.resolve_path("/usr")
    print(f"Total size in /usr: {usr_dir.get_size()} bytes")
`;

export const content: ProblemContent = {
  slug: "20-file-system",
  quickCard: {
    kind: "lld",
    entities: [
      "FileSystem",
      "FileSystemNode",
      "File",
      "Directory",
    ],
    patterns: [
      { pattern: "Composite", where: "`File` is the leaf and `Directory` is the composite, both extend `FileSystemNode`, so `getSize()` sums children with no type checks." },
      { pattern: "Single Responsibility", where: "`File` owns content and its lock, `Directory` owns the children map, `FileSystem` owns path parsing and traversal." },
      { pattern: "Per-node read-write lock", where: "Each `File` and `Directory` holds a `ReentrantReadWriteLock`, so reads run in parallel and writes are exclusive." },
    ],
    keyIdea: "Treat `.` and `..` as ordinary tokens with special transitions in one linear walk from the root, with `..` clamped at the root so paths never escape. Let `getSize()` fold the tree through the shared node contract.",
    hazard: "Concurrent edits corrupting a directory's child map. `addChild` and `removeChild` hold that directory's write lock, `getChildren()` returns a copy under the read lock, and `mkdir` takes the `globalLock` write lock.",
    extensions: [
      "Add symlinks as a new `FileSystemNode` leaf holding a target path, resolved through `resolvePath` with a hop limit to stop loops.",
      "Cache each directory's size and invalidate it up the `parent` chain on write, so `getSize()` stops walking whole subtrees.",
      "Implement `mv` by taking both parent directories' write locks in a fixed order, such as sorted by path, so two moves cannot deadlock.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "How would you add symlinks without breaking resolvePath?",
        answer: "Add a SymLink class extending FileSystemNode that holds a target path string, with getSize returning zero or the path length. In FileSystem.resolvePath, when the current node is a SymLink, call resolvePath again on its target and continue the walk. The risk is a loop such as a to b to a, so keep a hop counter and throw after something like 40 hops. Because resolvePath holds the global read lock, the recursive call is safe, as read locks can be taken again by the same thread.",
        level: "senior",
      },
      {
        question: "Implement mv between two directories. What goes wrong?",
        answer: "A move is removeChild on the old parent and addChild on the new one, and each takes only its own directory write lock. Between the two calls the node is in neither place, and a reader sees it vanish. Two opposite moves could also deadlock if both locks are held together in different orders. Take the global write lock for mv, as mkdir does, or lock both directories in sorted path order. Also reject moving a Directory into its own descendant, or the tree gets a cycle.",
        level: "staff",
      },
      {
        question: "A thread writes a file while another is inside Directory.getSize. What happens?",
        answer: "Directory.getSize holds the directory read lock and calls getSize on each child. For a File child that takes the file read lock, so it waits only if a write is in progress, and then returns a consistent length. The result is a snapshot of each file at a slightly different moment, not of the whole tree at one instant. That is acceptable for a size report. A true tree snapshot would need the global write lock, which blocks all other traffic.",
        level: "senior",
      },
      {
        question: "Why does createFile work while holding the global write lock and calling mkdir?",
        answer: "createFile takes globalLock.writeLock, then calls mkdir, which takes the same write lock, and then resolvePath, which takes the read lock. ReentrantReadWriteLock allows the thread that owns the write lock to take the write lock again and also the read lock. So no deadlock occurs. If globalLock were swapped for a plain lock type that is not reentrant, createFile would hang forever on its own mkdir call, so the lock choice is part of the design.",
        level: "senior",
      },
      {
        question: "The global lock serialises every mkdir. How would you scale it?",
        answer: "Drop the single global write lock and use hand over hand locking. Walk from the root and hold the write lock of only the directory being changed, after taking the child lock and releasing the parent when safe. Directory already has its own rwLock, so the pieces exist. The cost is that operations touching two directories, like mv, need a fixed lock order. The failure mode is a path changed under a reader, so resolvePath must lock each step as it descends.",
        level: "staff",
      },
      {
        question: "How do you test the dot dot clamping and concurrent createFile deterministically?",
        answer: "For paths, call resolvePath with inputs like /a/../../b and assert it lands on /b, because getParent of the root is null and the code clamps to root. Test a file used as a directory, and expect null. For concurrency, start many threads with a CountDownLatch that all call createFile in the same new directory with different names, then assert getChildren has every name. Repeat the loop many times, because a race shows up only occasionally.",
        level: "senior",
      },
      {
        question: "Cached directory sizes were suggested. What breaks?",
        answer: "Directory.getSize walks the whole subtree on every call. Adding a cachedSize field makes reads cheap, but every File.write must push the size delta up the parent chain, taking each ancestor write lock. That means a write to a deep file contends with every ancestor, and lock order must be child then parent consistently, while getSize takes parent then child. That mismatch can deadlock, so update the totals with atomic counters instead of holding locks on the way up.",
        level: "staff",
      },
    ],
  },
  title: "File System (Unix-like)",
  order: 20,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Composite Directory Trees</strong>: Treat directories and files uniformly under a common <code>FileSystemNode</code> base.</li>
              <li><strong>Recursive Path Resolving</strong>: Support complex navigation with absolute path tokens (<code>.</code>, <code>..</code>).</li>
              <li><strong>Safe Concurrency Strategy</strong>: Fine-grained locks on nodes and directories to allow simultaneous read navigation with isolated write controls.</li>
              <li><strong>Dynamic Metric aggregation</strong>: Calculate composite directory sizes dynamically from all recursive children.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Physical Hard Drive Block Mapping</strong>: Does not write partition maps, raw disk inodes, or swap file sectors to physical hardware.</li>
              <li><strong>No Advanced File Compression Algorithms</strong>: Overwriting ignores dynamic zip, gzip, or compression pipeline integrations.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>This is the Composite pattern in its purest form: an abstract <code>FileSystemNode</code> is the shared base, a <code>File</code> is the leaf, and a <code>Directory</code> is the composite that holds more nodes. The <code>FileSystem</code> owns the root and resolves paths by walking children. Because leaves and composites share one interface, operations like size work recursively without type checks. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
File System (Unix-like)  ·  UML Class Diagram
====================================================================================================

  ┌────────────────────────────────────────────────────────┐
  │                       FileSystem                       │
  ├────────────────────────────────────────────────────────┤
  │ - root: Directory                                      │
  │ - globalLock: ReadWriteLock                            │
  ├────────────────────────────────────────────────────────┤
  │ + resolvePath(path): FileSystemNode  «AHA token walk»  │
  │ + mkdir(path, recursive): void                         │
  │ + createFile(path, content): void                      │
  └───────────────────────────┬────────────────────────────┘
                              │ owns root / resolves
                              ▼
            ┌─────────────────────────────────────────┐
            │               «abstract»                │
            │             FileSystemNode              │
            ├─────────────────────────────────────────┤
            │ # name: String                          │⟲─────────────────────────┐
            │ # parent: Directory                     │                          │
            │ # creationTime, lastModifiedTime: long  │                          │
            ├─────────────────────────────────────────┤                          │
            │ + isDirectory(): boolean  «abstract»    │                          │
            │ + getSize(): int  «abstract»            │                          │ aggregates many FileSystemNode (recursion)
            └────────────────────△────────────────────┘                          │
                                 ┊                                               │
                ┌────────────────┴────────────────────────────────┐              │
                ┊ extends (leaf)              extends (composite) ┊              │
                ┊                                                 ┊              │
  ┌─────────────┴────────────┐              ┌─────────────────────┴──────────────┴─────┐
  │           File           │              │                Directory                 │
  ├──────────────────────────┤              ├──────────────────────────────────────────┤
  │ - content: String        │              │ - children: Map<String, FileSystemNode>  │
  │ - rwLock: ReadWriteLock  │              │ - rwLock: ReadWriteLock                  │
  ├──────────────────────────┤              ├──────────────────────────────────────────┤
  │ + read(): String         │              │ + addChild(node): void                   │
  │ + write(content): void   │              │ + removeChild(name): void                │
  │ + getSize(): int         │              │ + getSize(): int  «sum children»         │
  └──────────────────────────┘              └──────────────────────────────────────────┘


  AHA: Composite pattern. File = leaf, Directory = composite, both are FileSystemNode.
  getSize() recurses with no type checks: a directory just sums getSize() of children.

  Legend:   ◆── owns    ──▶ resolves    △── extends abstract    ⟲ self-aggregation (tree)
`} />
          <ul>
            <li><strong>Uniform node contract</strong>: callers invoke <code>getSize</code> on any node, and a directory simply sums its children, so a file and a folder are handled by the same code.</li>
            <li><strong>Self-referential composite</strong>: a <code>Directory</code> holds a map of <code>FileSystemNode</code>, which is what gives the tree arbitrary depth.</li>
            <li><strong>Read-write locking per node</strong>: files and directories each carry a read-write lock, so many concurrent reads proceed while a write takes exclusive access.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Composite Design Pattern (Directories / Files)</strong>:
              By forcing directories and files to inherit from the same <code>FileSystemNode</code> class, callers treat folders and leaf files uniformly, satisfying both SRP and OCP.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/liskovsubstitution" className="content-internal-link">Liskov Substitution Principle (LSP)</Link> (Node Contract)</strong>:
              <code>FileSystemNode</code> declares only <code>isDirectory()</code> and <code>getSize()</code>, which both <code>File</code> and <code>Directory</code> can honor. <code>Directory.getSize()</code> sums its children by calling <code>getSize()</code> on each without asking what kind of node it is. Operations that exist on one kind only, such as <code>read()</code> and <code>write()</code> on <code>File</code> and <code>addChild</code> on <code>Directory</code>, stay off the base class, so no node has to fake an operation it cannot do.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility Principle (SRP)</Link></strong>:
              <code>File</code> manages raw content access and locks; <code>Directory</code> maintains children collections and structure; <code>FileSystem</code> coordinates parsing and traversal operations.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Path Resolution & Recursive Size",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two algorithms define the file system: resolving a textual path into a node, and computing the size of a subtree. Both exploit the composite structure.</p>
          <h3>Token-by-Token Path Resolution</h3>
          <ol>
            <li>Split the path on the separator and discard empty segments so that leading and trailing slashes are harmless.</li>
            <li>Start at the root and consume one token at a time. A <code>.</code> is skipped and a <code>..</code> climbs to the parent, clamped at the root so paths can never escape above it.</li>
            <li>For a normal token, confirm the current node is a directory, then descend into the named child. If any step fails, the path does not exist and resolution returns null.</li>
          </ol>
          <p>The aha moment is treating <code>..</code> and <code>.</code> as ordinary tokens with special transitions rather than pre-parsing the path: this keeps resolution a simple linear walk and makes relative navigation fall out naturally.</p>
          <h3>Recursive Size as a Composite Fold</h3>
          <p>Size is where the Composite pattern pays off. A file returns its content length directly, while a directory returns the sum of <code>getSize()</code> over its children. Because both expose the same method, the recursion needs no type branching: the tree folds into a single number, and the same call works whether you ask a single file or the entire root.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Path Navigation Sequence</h3>
          <ol>
            <li>Caller requests path lookup: <code>resolvePath("/var/log/syslog")</code>.</li>
            <li>Split path input string using <code>/</code> boundaries.</li>
            <li>Traverse hierarchical child lists starting from the root folder:
              <ol type="a">
                <li>If intermediate elements are files instead of directories, abort resolving and return null.</li>
                <li>Verify next element coordinates exist in child directory maps.</li>
              </ol>
            </li>
            <li>Return target <code>FileSystemNode</code> once final segment is successfully resolved.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            When multiple threads navigate, edit, or delete files concurrently within the directory tree, structural conflicts can occur:
          </p>
          <ul>
            <li><strong>Fine-Grained ReadWriteLocks</strong>: Guard individual files and directories with read-write locks (<code>ReentrantReadWriteLock</code>) to allow parallel reads while ensuring exclusive writes. The <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> page describes the pattern, and here <code>File.read</code> and <code>Directory.getChildren</code> take the read lock while <code>File.write</code>, <code>addChild</code> and <code>removeChild</code> take the write lock.</li>
            <li><strong>Global Tree Lock</strong>: In Java, <code>FileSystem</code> also holds one global read-write lock. <code>resolvePath</code> takes the read lock, and <code>mkdir</code> and <code>createFile</code> take the write lock. <code>createFile</code> calls <code>mkdir</code> and <code>resolvePath</code> while it holds the write lock, which works only because <code>ReentrantReadWriteLock</code> lets the owner of the write lock acquire the write or read lock again.</li>
            <li><strong>Atomic Subtree Locks</strong>: Directory edits (adding or removing children) acquire target directory locks exclusively to prevent list corruption.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Practical reference designs showing Unix-like file hierarchies with composite nodes and read-write locking in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A file system is the archetypal tree-of-components design, so it links to other hierarchical and storage-oriented problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory Key-Value Store</Link> is another in-memory storage design with concurrent access concerns.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> shares the sink-to-file write path and infrastructure focus.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/composite" className="content-internal-link">Composite</Link> lets files and directories be treated uniformly in one tree.</li>
          </ul>
        </div>
      ),
    },
  ],
};
