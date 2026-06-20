"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Git Version Control";
export const summary = "Design an in-memory version control system simulating Git. Implement Objects (Blob, Tree, Commit), hashing, branches, index (staging area), and commit history.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Composite Pattern, Hashing, Directed Acyclic Graph (DAG)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

// 1. Core Git Objects (Composite Pattern)
abstract class GitObject {
    protected String hash;
    public String getHash() { return hash; }
    public abstract String type();
    public abstract String serialize();
    
    protected void computeHash() {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            byte[] hashBytes = digest.digest(serialize().getBytes());
            StringBuilder sb = new StringBuilder();
            for (byte b : hashBytes) {
                sb.append(String.format("%02x", b));
            }
            this.hash = sb.toString();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}

class Blob extends GitObject {
    private final String content;

    public Blob(String content) {
        this.content = content;
        computeHash();
    }

    @Override public String type() { return "blob"; }
    @Override public String serialize() { return "blob " + content.length() + "\\0" + content; }
    public String getContent() { return content; }
}

class TreeEntry {
    public final String mode;
    public final String name;
    public final String hash;
    public TreeEntry(String mode, String name, String hash) {
        this.mode = mode; this.name = name; this.hash = hash;
    }
}

class Tree extends GitObject {
    private final List<TreeEntry> entries = new ArrayList<>();

    public Tree(List<TreeEntry> entries) {
        this.entries.addAll(entries);
        this.entries.sort(Comparator.comparing(e -> e.name)); // Canonical sort
        computeHash();
    }

    @Override public String type() { return "tree"; }
    @Override public String serialize() {
        StringBuilder sb = new StringBuilder();
        for (TreeEntry e : entries) sb.append(e.mode).append(" ").append(e.name).append("\\0").append(e.hash);
        return "tree " + sb.length() + "\\0" + sb.toString();
    }
}

class Commit extends GitObject {
    private final String treeHash;
    private final String parentHash;
    private final String author;
    private final String message;
    private final long timestamp;

    public Commit(String treeHash, String parentHash, String author, String message) {
        this.treeHash = treeHash;
        this.parentHash = parentHash;
        this.author = author;
        this.message = message;
        this.timestamp = System.currentTimeMillis();
        computeHash();
    }

    @Override public String type() { return "commit"; }
    @Override public String serialize() {
        String content = "tree " + treeHash + "\\n" +
                (parentHash != null ? "parent " + parentHash + "\\n" : "") +
                "author " + author + " " + timestamp + "\\n\\n" +
                message + "\\n";
        return "commit " + content.length() + "\\0" + content;
    }
    public String getParentHash() { return parentHash; }
}

// 2. Object Database
class ObjectDatabase {
    private final Map<String, GitObject> store = new ConcurrentHashMap<>();

    public void store(GitObject obj) { store.put(obj.getHash(), obj); }
    public GitObject get(String hash) { return store.get(hash); }
}

// 3. The Repository Facade
class Repository {
    private final ObjectDatabase odb = new ObjectDatabase();
    private final Map<String, String> index = new ConcurrentHashMap<>(); // path -> blob hash
    private final Map<String, String> branches = new ConcurrentHashMap<>(); // branch -> commit hash
    private volatile String head = "main"; // current branch

    public Repository() {
        branches.put("main", null);
    }

    public synchronized void add(String path, String content) {
        Blob blob = new Blob(content);
        odb.store(blob);
        index.put(path, blob.getHash());
    }

    public synchronized String commit(String author, String message) {
        List<TreeEntry> entries = new ArrayList<>();
        for (Map.Entry<String, String> entry : index.entrySet()) {
            entries.add(new TreeEntry("100644", entry.getKey(), entry.getValue()));
        }
        Tree tree = new Tree(entries);
        odb.store(tree);

        String parentCommitHash = branches.get(head);
        Commit commit = new Commit(tree.getHash(), parentCommitHash, author, message);
        odb.store(commit);

        branches.put(head, commit.getHash());
        return commit.getHash();
    }

    public void log() {
        String curr = branches.get(head);
        while (curr != null) {
            Commit c = (Commit) odb.get(curr);
            System.out.println("commit " + c.getHash());
            System.out.println("Author: " + c.serialize().split("\\n")[2]);
            System.out.println("\\n    " + c.serialize().split("\\n\\n")[1]);
            curr = c.getParentHash();
        }
    }
}

// 4. Main Driver Class
public class GitRunner {
    public static void main(String[] args) {
        Repository repo = new Repository();
        
        System.out.println("--- Adding and Committing First File ---");
        repo.add("hello.txt", "Hello World!");
        repo.commit("Alice <alice@example.com>", "Initial commit: added hello.txt");
        
        System.out.println("\\n--- Adding and Committing Second File ---");
        repo.add("main.java", "public class Main {}");
        repo.commit("Bob <bob@example.com>", "Added main.java class");
        
        System.out.println("\\n--- Git Log ---");
        repo.log();
    }
}
`;


const pythonCode = `# ─── PYTHON BLUEPRINT ───────────────────────────────────────────────────────────
import hashlib
import time
import threading

class GitObject:
    def __init__(self):
        self.hash = None
        
    def type(self) -> str: pass
    def serialize(self) -> bytes: pass
    
    def compute_hash(self):
        data = self.serialize()
        self.hash = hashlib.sha1(data).hexdigest()

class Blob(GitObject):
    def __init__(self, content: str):
        super().__init__()
        self.content = content.encode('utf-8')
        self.compute_hash()
        
    def type(self): return 'blob'
    def serialize(self):
        header = f"blob {len(self.content)}\\0".encode()
        return header + self.content

class Tree(GitObject):
    def __init__(self, entries: list[dict]):
        super().__init__()
        self.entries = sorted(entries, key=lambda x: x['name'])
        self.compute_hash()
        
    def type(self): return 'tree'
    def serialize(self):
        content = b""
        for e in self.entries:
            content += f"{e['mode']} {e['name']}\\0{e['hash']}".encode()
        header = f"tree {len(content)}\\0".encode()
        return header + content

class Commit(GitObject):
    def __init__(self, tree_hash, parent_hash, author, message):
        super().__init__()
        self.tree_hash = tree_hash
        self.parent_hash = parent_hash
        self.author = author
        self.message = message
        self.timestamp = int(time.time())
        self.compute_hash()
        
    def type(self): return 'commit'
    def serialize(self):
        parent_line = f"parent {self.parent_hash}\\n" if self.parent_hash else ""
        content = f"tree {self.tree_hash}\\n{parent_line}author {self.author} {self.timestamp}\\n\\n{self.message}\\n"
        content_bytes = content.encode('utf-8')
        return f"commit {len(content_bytes)}\\0".encode() + content_bytes

class Repository:
    def __init__(self):
        self.odb = {}
        self.index = {}  # path -> blob_hash
        self.branches = {'main': None}
        self.head = 'main'
        self.lock = threading.Lock()
        
    def add(self, path: str, content: str):
        blob = Blob(content)
        with self.lock:
            self.odb[blob.hash] = blob
            self.index[path] = blob.hash
        
    def commit(self, author: str, message: str) -> str:
        with self.lock:
            entries = [{'mode': '100644', 'name': k, 'hash': v} for k, v in self.index.items()]
            tree = Tree(entries)
            self.odb[tree.hash] = tree
            
            parent = self.branches.get(self.head)
            commit = Commit(tree.hash, parent, author, message)
            self.odb[commit.hash] = commit
            
            self.branches[self.head] = commit.hash
            return commit.hash
        
    def log(self):
        curr = self.branches.get(self.head)
        while curr:
            c = self.odb.get(curr)
            if not c:
                break
            print(f"commit {c.hash}")
            decoded = c.serialize().decode('utf-8', errors='ignore')
            lines = decoded.split('\n')
            for line in lines:
                if line.startswith('author '):
                    print(f"Author: {line[7:]}")
                    break
            parts = decoded.split('\n\n')
            if len(parts) > 1:
                print(f"\n    {parts[1].strip()}\n")
            curr = getattr(c, 'parent_hash', None)

# 4. Main Driver Class
if __name__ == "__main__":
    repo = Repository()
    
    print("--- Adding and Committing First File ---")
    repo.add("hello.txt", "Hello World!")
    repo.commit("Alice <alice@example.com>", "Initial commit: added hello.txt")
    
    print("\n--- Adding and Committing Second File ---")
    repo.add("main.py", "def main(): pass")
    repo.commit("Bob <bob@example.com>", "Added main.py")
    
    print("\n--- Git Log ---")
    repo.log()
`;

const problemDesc = `
<h3>1. System Scope</h3>
<p>
  Design an in-memory version control system that mimics Git's object model and basic commands.
  This is a classic problem that tests your understanding of data modeling, hashing, and Directed Acyclic Graphs (DAGs).
</p>
<ul>
  <li><strong>Git Objects</strong>: Implement Blob (file contents), Tree (directory structure), and Commit (snapshot metadata).</li>
  <li><strong>Object Database (ODB)</strong>: A key-value store mapping SHA-1 hashes to <code>GitObject</code> instances.</li>
  <li><strong>Index (Staging Area)</strong>: A staging environment holding file paths mapped to blob hashes.</li>
  <li><strong>Commands</strong>: Implement <code>add(path, content)</code>, <code>commit(author, message)</code>, and <code>log()</code>.</li>
</ul>

<h3>2. The Git Object Model</h3>
<p>
  Git is fundamentally a content-addressable file system. Every object is hashed using SHA-1 based on its content.
  If the content is identical, the hash is identical.
</p>
<pre><code>[Commit A] ──────► [Tree] ──────► [Blob] (file.txt)
     │                │
     │                └───► [Tree] (src/) ────► [Blob] (main.js)
     ▼
[Commit B] (Parent)
</code></pre>

<h3>3. Key Requirements</h3>
<ul>
  <li><strong>Hashing</strong>: Calculate SHA-1 hashes correctly by prepending the object type and byte length (e.g., <code>blob 14\\0Hello World!</code>).</li>
  <li><strong>Immutability</strong>: Once created, a GitObject cannot be changed.</li>
  <li><strong>Branching</strong>: A branch is simply a named pointer to a commit hash. <code>HEAD</code> points to the active branch.</li>
</ul>
`;



export const content: ProblemContent = {
  slug: "104-git-version-control",
  title,
  order: 104,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>The Git Version Control system must support:</p>
          <ul>
            <li>Initializing a repository (<code>init</code>)</li>
            <li>Adding files to a staging area (<code>add</code>)</li>
            <li>Committing staged files with metadata (<code>commit</code>)</li>
            <li>Viewing the commit history (<code>log</code>)</li>
          </ul>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Structural layout showing clean encapsulation of state and the DAG-based object model:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                     Repository                       │
  ├──────────────────────────────────────────────────────┤
  │ - odb: ObjectDatabase                                │
  │ - index: Map<String, String>                         │
  │ - branches: Map<String, String>                      │
  │ - head: String                                       │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── owns ──► (1) ObjectDatabase

  ┌──────────────────────────────────────────────────────┐
  │                   ObjectDatabase                     │
  ├──────────────────────────────────────────────────────┤
  │ - store: Map<String, GitObject>                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── stores ──► (Many) GitObject

  ┌──────────────────────────────────────────────────────┐
  │                      GitObject                       │
  ├──────────────────────────────────────────────────────┤
  │ - hash: String                                       │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] inherited by: Blob
   ├──► [is-a] inherited by: Tree
   └──► [is-a] inherited by: Commit

  ┌──────────────────────────────────────────────────────┐
  │                        Blob                          │
  ├──────────────────────────────────────────────────────┤
  │ - content: byte[] / String                           │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                        Tree                          │
  ├──────────────────────────────────────────────────────┤
  │ - entries: List<TreeEntry>                           │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                       Commit                         │
  ├──────────────────────────────────────────────────────┤
  │ - treeHash: String                                   │
  │ - parentHash: String                                 │
  │ - author: String                                     │
  │ - message: String                                    │
  │ - timestamp: long                                    │
  └──────────────────────────────────────────────────────┘
`
          } />
          <ul>
            <li><strong>Polymorphic Git Objects</strong>: All core version-controlled entities (Blob, Tree, Commit) inherit from the abstract <code>GitObject</code> base, enabling them to be stored uniformly in the <code>ObjectDatabase</code> key-value map.</li>
            <li><strong>Encapsulated Repo State</strong>: <code>Repository</code> isolates the staging `index` and active `branches` pointers from the immutable object store (<code>odb</code>).</li>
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
            <li><strong>Composite Pattern</strong>: The Git Object model follows a composite pattern where a <code>Tree</code> contains references to <code>Blob</code>s and other <code>Tree</code>s, forming a recursive file system directory structure.</li>
            <li><strong>Content-Addressable Storage (Flyweight)</strong>: Objects are uniquely identified by their content's SHA-1 hash. Identical file contents naturally deduplicate and resolve to the exact same hash, saving massive amounts of storage space.</li>
            <li><strong>Directed Acyclic Graph (DAG)</strong>: <code>Commit</code> objects form a DAG via parent hash references. This immutable graph structure elegantly enables branching, merging, and prevents infinite loops in history traversal.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>1. Adding a File to Staging</h3>
          <ol>
            <li>Read the file content from the local disk.</li>
            <li>Create a new <code>Blob</code> object and compute its SHA-1 hash based on its serialized content.</li>
            <li>Store the <code>Blob</code> in the Object Database (<code>odb</code>).</li>
            <li>Update the <code>index</code> (staging area) mapping the file path to the newly generated <code>Blob</code>'s hash.</li>
          </ol>
          
          <h3>2. Committing Staged Files</h3>
          <ol>
            <li>Iterate over the <code>index</code> to gather all staged file paths and their associated blob hashes.</li>
            <li>Create a <code>Tree</code> object representing this root directory structure, compute its hash, and store it in the <code>odb</code>.</li>
            <li>Retrieve the current <code>HEAD</code> commit hash to act as the parent for the new commit.</li>
            <li>Create a <code>Commit</code> object referencing the <code>Tree</code> hash, the parent hash, author metadata, and the commit message.</li>
            <li>Store the <code>Commit</code> in the <code>odb</code>.</li>
            <li>Update the active branch pointer to point to this newly created <code>Commit</code> hash.</li>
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
            While a local Git implementation is typically single-user, simulating a central version control server (like GitHub) requires strict concurrency control to prevent branch corruption during simultaneous pushes.
          </p>
          <ul>
            <li><strong>Immutable Objects</strong>: Once any <code>GitObject</code> (Blob, Tree, Commit) is created and hashed, it is entirely immutable. This makes reading from the <code>ObjectDatabase</code> inherently thread-safe without requiring read locks.</li>
            <li><strong>Atomic Pointer Updates</strong>: Updating branch references (e.g., advancing <code>HEAD</code> or a specific branch pointer) is a critical section. Concurrent commits to the same branch could lead to a race condition (lost updates). This is mitigated using atomic reference updates or lock files (e.g., <code>.lock</code> files on branch refs in actual Git).</li>
            <li><strong>Concurrent Collections</strong>: In a multi-threaded JVM/in-memory model, the <code>ObjectDatabase</code> store and the <code>branches</code> mapping should use <code>ConcurrentHashMap</code> to handle concurrent read/write throughput securely.</li>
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
          <p>Below is a clean, multi-language codebase blueprint showcasing our design patterns and thread-safety strategies in Java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "illustration",
      title: "Git Object DAG Illustration",
      icon: "⑆",
      content: (
        <div className="stack-md">
          <p>Visualizing the Directed Acyclic Graph (DAG) formed by Git objects during sequential commits:</p>
          <AsciiDiagram diagram={
            `
Git Object DAG & Branch Pointers:
======================================================

 [ HEAD ] ───► [ Branch: "main" ]
                      │
                      ▼
               ┌─────────────┐
               │  Commit C3  │
               │ (Hash: 9f4d)│
               └─────────────┘
                 │         │
       (parent)  │         │ (tree)
                 ▼         ▼
     ┌─────────────┐     ┌─────────────┐
     │  Commit C2  │     │   Tree T3   │ ───► [ Blob: "main.java" (v2) ]
     │ (Hash: 3b1a)│     │ (Hash: 7a2b)│ ───► [ Blob: "hello.txt" (v1) ]
     └─────────────┘     └─────────────┘
       │         │
       │         │
       ▼         ▼
 ┌─────────┐   ┌─────────┐
 │Commit C1│   │ Tree T2 │ ───► [ Blob: "hello.txt" (v1) ]
 │(Initial)│   └─────────┘
 └─────────┘
`
          } />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
  ],
};

// Stateful Git Simulator
interface SimGitObject {
  hash: string;
  type: "blob" | "tree" | "commit";
  label: string;
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "error" | "commit";
}

function Simulator() {
  const [odb, setOdb] = useState<Record<string, SimGitObject>>({});
  const [index, setIndex] = useState<Record<string, string>>({}); // filename -> hash
  const [branches, setBranches] = useState<Record<string, string | null>>({ main: null });
  const [head, setHead] = useState<string>("main");
  
  const [filename, setFilename] = useState("hello.txt");
  const [filecontent, setFilecontent] = useState("Hello World!");
  const [commitMsg, setCommitMsg] = useState("Initial commit");

  const [logs, setLogs] = useState<ConsoleLog[]>([
    { time: new Date().toTimeString().split(" ")[0], message: "Initialized empty Git repository.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "error" | "commit" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const generateHash = (prefix: string) => `${prefix}_${Math.random().toString(36).substring(2, 8)}`;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!filename.trim()) return addLog("Filename required.", "error");

    const hash = generateHash("blob");
    const newBlob: SimGitObject = { hash, type: "blob", label: `Blob: ${filecontent.substring(0, 15)}...` };
    
    setOdb(prev => ({ ...prev, [hash]: newBlob }));
    setIndex(prev => ({ ...prev, [filename]: hash }));
    addLog(`Staged '${filename}' (hash: ${hash}).`, "success");
    setFilename(`file_${Math.floor(Math.random() * 100)}.txt`);
  };

  const handleCommit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.keys(index).length === 0) return addLog("Nothing to commit.", "error");
    if (!commitMsg.trim()) return addLog("Commit message required.", "error");

    const treeHash = generateHash("tree");
    const newTree: SimGitObject = { hash: treeHash, type: "tree", label: `Tree (${Object.keys(index).length} entries)` };

    const parentHash = branches[head] || null;
    const commitHash = generateHash("commit");
    const newCommit: SimGitObject = { hash: commitHash, type: "commit", label: `Commit: ${commitMsg}` };
    
    (newCommit as any).parentHash = parentHash;
    (newCommit as any).treeHash = treeHash;

    setOdb(prev => ({ ...prev, [treeHash]: newTree, [commitHash]: newCommit }));
    setBranches(prev => ({ ...prev, [head]: commitHash }));
    addLog(`Committed [${commitHash}]: ${commitMsg}`, "commit");
    setCommitMsg("");
  };

  const commitHistory = useMemo(() => {
    const history: SimGitObject[] = [];
    let curr = branches[head];
    while (curr && odb[curr]) {
      history.push(odb[curr]);
      curr = (odb[curr] as any).parentHash;
    }
    return history;
  }, [branches, head, odb]);

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>
      <div>
        <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ color: "#a5b4fc" }}>⚙️</span> Git Version Control Simulator
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
          Simulate staging files, creating commit objects, and building the DAG history.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>
        
        {/* Left Column: Actions */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          
          {/* Add Form */}
          <form onSubmit={handleAdd} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>➕ git add &lt;file&gt;</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Filename:</span>
              <input value={filename} onChange={(e) => setFilename(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Content:</span>
              <input value={filecontent} onChange={(e) => setFilecontent(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <button type="submit" style={{
              background: "rgba(99, 102, 241, 0.15)", border: "1px solid rgba(99, 102, 241, 0.4)", color: "#a5b4fc", padding: "8px", borderRadius: "8px", cursor: "pointer", fontWeight: "bold", fontSize: "0.8rem", marginTop: "4px"
            }}>Stage File</button>
          </form>

          {/* Commit Form */}
          <form onSubmit={handleCommit} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>💾 git commit -m</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Message:</span>
              <input value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <button type="submit" style={{
              background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", color: "#34d399", padding: "8px", borderRadius: "8px", cursor: "pointer", fontWeight: "bold", fontSize: "0.8rem", marginTop: "4px"
            }}>Commit Staged Files</button>
          </form>

        </div>

        {/* Right Column: States & History */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          
          <div style={{
            background: "rgba(255, 255, 255, 0.02)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "12px", padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📦 Staging Area (Index)</h3>
            {Object.keys(index).length === 0 ? (
              <div style={{ color: "#64748b", fontSize: "0.8rem", fontStyle: "italic" }}>No files staged.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {Object.entries(index).map(([path, hash]) => (
                  <div key={path} style={{ display: "flex", justifyContent: "space-between", background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: "6px", fontSize: "0.8rem" }}>
                    <span style={{ color: "#e2e8f0" }}>{path}</span>
                    <span style={{ color: "#94a3b8", fontFamily: "monospace" }}>{hash}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{
            background: "rgba(255, 255, 255, 0.02)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "12px", padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📜 git log (HEAD -› {head})</h3>
            {commitHistory.length === 0 ? (
              <div style={{ color: "#64748b", fontSize: "0.8rem", fontStyle: "italic" }}>No commits yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", position: "relative" }}>
                <div style={{ position: "absolute", left: "11px", top: "10px", bottom: "10px", width: "2px", background: "rgba(99, 102, 241, 0.3)", zIndex: 0 }} />
                {commitHistory.map((c, i) => (
                  <div key={c.hash} style={{ display: "flex", gap: "12px", position: "relative", zIndex: 1 }}>
                    <div style={{ width: "24px", height: "24px", borderRadius: "50%", background: i === 0 ? "#4f46e5" : "#1e1b4b", border: "2px solid #6366f1", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} />
                    <div style={{ background: "rgba(0,0,0,0.3)", padding: "10px", borderRadius: "8px", flex: 1, border: "1px solid rgba(255,255,255,0.05)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#e2e8f0" }}>{c.label}</span>
                        <span style={{ color: "#fbbf24", fontFamily: "monospace", fontSize: "0.75rem" }}>{c.hash}</span>
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Tree: {(c as any).treeHash}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Logs Terminal */}
      <div style={{ background: "#000", borderRadius: "12px", padding: "16px", border: "1px solid rgba(255,255,255,0.1)", display: "flex", flexDirection: "column", gap: "8px", maxHeight: "150px", overflowY: "auto", fontFamily: "monospace", fontSize: "0.75rem" }}>
        {logs.map((log, i) => (
          <div key={i} style={{ color: log.type === "error" ? "#ef4444" : log.type === "success" ? "#34d399" : log.type === "commit" ? "#fbbf24" : "#94a3b8" }}>
            <span style={{ color: "#64748b", marginRight: "8px" }}>[{log.time}]</span>
            {log.message}
          </div>
        ))}
      </div>
    </div>
  );
}
