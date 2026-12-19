"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Git Version Control";
export const summary = "Design an in-memory version control system simulating Git. Implement Objects (Blob, Tree, Commit), hashing, branches, index (staging area), and commit history.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Facade Pattern, Hashing, Directed Acyclic Graph (DAG)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

// 1. Core Git Objects (immutable and content-addressed)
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
        // "main" starts with no commit. ConcurrentHashMap forbids null values, so we leave
        // the key absent; branches.get(head) returns null until the first commit is made.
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

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
import { createHash } from "crypto";

// 1. Core Git Objects (immutable and content-addressed)
abstract class GitObject {
  protected hash: string = "";
  public getHash(): string { return this.hash; }
  public abstract type(): string;
  public abstract serialize(): string;

  protected computeHash(): void {
    // Identity = content: the SHA-1 of the serialized bytes IS the key.
    this.hash = createHash("sha1").update(this.serialize()).digest("hex");
  }
}

class Blob extends GitObject {
  constructor(private readonly content: string) {
    super();
    this.computeHash();
  }
  public type(): string { return "blob"; }
  public serialize(): string { return \`blob \${this.content.length}\\0\${this.content}\`; }
  public getContent(): string { return this.content; }
}

class TreeEntry {
  constructor(
    public readonly mode: string,
    public readonly name: string,
    public readonly hash: string
  ) {}
}

class Tree extends GitObject {
  private readonly entries: TreeEntry[];
  constructor(entries: TreeEntry[]) {
    super();
    // Canonical sort so identical directories hash identically.
    this.entries = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    this.computeHash();
  }
  public type(): string { return "tree"; }
  public serialize(): string {
    const body = this.entries.map(e => \`\${e.mode} \${e.name}\\0\${e.hash}\`).join("");
    return \`tree \${body.length}\\0\${body}\`;
  }
}

class Commit extends GitObject {
  private readonly timestamp: number;
  constructor(
    private readonly treeHash: string,
    private readonly parentHash: string | null,
    private readonly author: string,
    private readonly message: string
  ) {
    super();
    this.timestamp = Date.now();
    this.computeHash();
  }
  public type(): string { return "commit"; }
  public serialize(): string {
    const content =
      \`tree \${this.treeHash}\\n\` +
      (this.parentHash ? \`parent \${this.parentHash}\\n\` : "") +
      \`author \${this.author} \${this.timestamp}\\n\\n\` +
      \`\${this.message}\\n\`;
    return \`commit \${content.length}\\0\${content}\`;
  }
  public getParentHash(): string | null { return this.parentHash; }
}

// 2. Object Database (content-addressed, immutable, dedupe-by-hash)
class ObjectDatabase {
  private readonly store = new Map<string, GitObject>();
  public put(obj: GitObject): void { this.store.set(obj.getHash(), obj); }
  public get(hash: string): GitObject | undefined { return this.store.get(hash); }
}

// 3. The Repository Facade
class Repository {
  private readonly odb = new ObjectDatabase();
  private readonly index = new Map<string, string>();   // path -> blob hash
  private readonly branches = new Map<string, string | null>(); // branch -> commit hash
  private head = "main";

  constructor() {
    this.branches.set("main", null);
  }

  public add(path: string, content: string): void {
    const blob = new Blob(content);
    this.odb.put(blob);
    this.index.set(path, blob.getHash());
  }

  public commit(author: string, message: string): string {
    const entries: TreeEntry[] = [];
    for (const [path, blobHash] of this.index.entries()) {
      entries.push(new TreeEntry("100644", path, blobHash));
    }
    const tree = new Tree(entries);
    this.odb.put(tree);

    const parentCommitHash = this.branches.get(this.head) ?? null;
    const commit = new Commit(tree.getHash(), parentCommitHash, author, message);
    this.odb.put(commit);

    this.branches.set(this.head, commit.getHash());
    return commit.getHash();
  }

  public log(): void {
    let curr = this.branches.get(this.head) ?? null;
    while (curr) {
      const c = this.odb.get(curr) as Commit;
      console.log("commit " + c.getHash());
      curr = c.getParentHash();
    }
  }
}

// 4. Driver
function runDemo(): void {
  const repo = new Repository();

  console.log("--- Adding and Committing First File ---");
  repo.add("hello.txt", "Hello World!");
  repo.commit("Alice <alice@example.com>", "Initial commit: added hello.txt");

  console.log("--- Adding and Committing Second File ---");
  repo.add("main.ts", "export class Main {}");
  repo.commit("Bob <bob@example.com>", "Added main.ts class");

  console.log("--- Git Log ---");
  repo.log();
}

runDemo();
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
            lines = decoded.split('\\n')
            for line in lines:
                if line.startswith('author '):
                    print(f"Author: {line[7:]}")
                    break
            parts = decoded.split('\\n\\n')
            if len(parts) > 1:
                print(f"\\n    {parts[1].strip()}\\n")
            curr = getattr(c, 'parent_hash', None)

# 4. Main Driver Class
if __name__ == "__main__":
    repo = Repository()
    
    print("--- Adding and Committing First File ---")
    repo.add("hello.txt", "Hello World!")
    repo.commit("Alice <alice@example.com>", "Initial commit: added hello.txt")
    
    print("\\n--- Adding and Committing Second File ---")
    repo.add("main.py", "def main(): pass")
    repo.commit("Bob <bob@example.com>", "Added main.py")
    
    print("\\n--- Git Log ---")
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
  quickCard: {
    kind: "lld",
    entities: [
      "Repository",
      "ObjectDatabase",
      "GitObject",
      "Blob",
      "Tree",
      "Commit",
    ],
    patterns: [
      { pattern: "Facade", where: "`Repository` is the one entry point. `add`, `commit` and `log` hide the `ObjectDatabase`, the staging index and the branch map." },
      { pattern: "Content-addressable storage", where: "Every object is keyed by the SHA-1 of its serialized form, so identical content collapses to one object." },
      { pattern: "Directed acyclic graph", where: "`Commit` objects link through `parentHash`, and a branch is a mutable pointer to one commit hash." },
    ],
    keyIdea: "Identity equals content. Each `GitObject` is keyed by the SHA-1 of its serialized bytes, so duplicates dedupe and corruption changes the hash. A commit is a tree hash plus a parent hash, and only branch pointers mutate.",
    hazard: "Concurrent commits to one branch losing a pointer update. `add()` and `commit()` are `synchronized` over `ConcurrentHashMap` stores. Objects are immutable so reads need no lock. A server would use atomic ref updates or `.lock` files.",
    extensions: [
      "Add branch and checkout by creating a `branches` entry at the current commit hash and moving `head`.",
      "Add merge commits with two parent hashes, finding the common ancestor by walking the DAG.",
      "Diff two commits by comparing tree entries and skipping any subtree whose hash is unchanged.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two threads commit to the same branch at the same time. What guarantees no commit is lost?",
        answer: "Repository.commit is synchronized, so building the Tree, reading branches.get(head) as the parent, creating the Commit and calling branches.put happen as one step. The second commit sees the first as its parent, so history stays a straight chain. Without that lock both would read the same parent and one branch update would overwrite the other. The cost is one lock per Repository. A real server would use a compare and set on the ref, or a lock file per branch.",
        level: "senior",
      },
      {
        question: "Add branch and checkout. Which fields and methods change?",
        answer: "branches already maps a branch name to a commit hash and head is the current branch name, so branch(name) puts the current commit hash under a new key and checkout(name) sets head. The catch is checkout must also rebuild the index from the target Commit's Tree, otherwise the next commit would write the old branch's files. That needs a way to read TreeEntry values back from a Tree, which the blueprint does not expose. Detached head needs head to hold a hash, not a name.",
        level: "senior",
      },
      {
        question: "Why do two commits of identical content get different hashes, and is that right?",
        answer: "Commit.serialize includes the timestamp from System.currentTimeMillis, the author and the parent hash, so the same tree committed twice produces different commit hashes. That matches real Git. Blob and Tree have no timestamp, so identical file content gives the same Blob hash and ObjectDatabase.store just overwrites with an equal object, which is the deduplication. For a deterministic test I would inject a clock so commit hashes are repeatable.",
        level: "senior",
      },
      {
        question: "The Tree is flat and keyed by the full path string. What breaks with real directories, and how do you fix it?",
        answer: "Repository.commit turns every index entry into a TreeEntry with the whole path as its name, so src/a.txt is one entry in the root Tree. Changing one file rewrites the single big tree, and you cannot skip an unchanged folder when diffing. I would build nested trees by splitting paths on slash, so each directory is its own Tree with a TreeEntry of mode 040000 pointing at a child hash. A diff then skips any subtree whose hash matches. The cost is a recursive build.",
        level: "staff",
      },
      {
        question: "How would you add merge, and what does the current Commit class lack?",
        answer: "Commit holds one parentHash, so a merge commit needs a list of parents, and serialize must emit one parent line for each. Finding the common ancestor means walking both parent chains from two branch heads in ObjectDatabase until they meet, using a visited set. Then a three way compare of the Tree entries for base, ours and theirs, where equal hashes mean no conflict. log also must stop assuming a single chain. The cost is conflict handling for files changed on both sides.",
        level: "staff",
      },
      {
        question: "The repository goes to many processes sharing disk or a server. What breaks?",
        answer: "synchronized and ConcurrentHashMap only work inside one JVM. Two server processes could both read the same branch tip and both write a child, so one commit is orphaned. Objects are safe to write twice because the key is the content hash, so retries are idempotent. Only the branches pointer needs a compare and set, so the second writer fails, refetches the tip and retries or reports a non fast forward error. Real Git uses a lock file on the ref.",
        level: "staff",
      },
      {
        question: "How would you test commit and log without depending on real time?",
        answer: "Commit calls System.currentTimeMillis in its constructor, so I would pass a clock into Repository and on into Commit. Then a test can add a file, commit, add a second file, commit, and assert the second Commit's parentHash equals the first hash and that log prints two entries newest first. I would also assert that adding the same content twice leaves one Blob in ObjectDatabase. For the race, run many commits from a thread pool and assert the chain length equals the commit count.",
        level: "senior",
      },
    ],
  },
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
          <p>A repository owns an object database plus a staging index and branch pointers. Blob, Tree, and Commit all extend an abstract GitObject keyed by the SHA-1 of their own content, so identical content deduplicates and commits chain into a DAG through parent hashes. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Git Version Control  ·  UML Class Diagram
========================================================================================================================

                              ┌────────────────────────────────────────────────────┐
                              │                     Repository                     │
                              ├────────────────────────────────────────────────────┤
                              │ - odb: ObjectDatabase                              │
                              │ - index: Map<String, String>  (path to blob hash)  │
                              │ - branches: Map<String, String>  head: String      │
                              ├────────────────────────────────────────────────────┤
                              │ + add(path, content)  «hash blob + stage»          │
                              │ + commit(author, message)  «AHA tree + DAG»        │
                              │ + log()  walk parent links                         │
                              └──────────────────────────┬─────────────────────────┘
                                                         │ owns
                                                         ▼
                                       ┌──────────────────────────────────┐
                                       │          ObjectDatabase          │
                                       ├──────────────────────────────────┤
                                       │ - store: Map<String, GitObject>  │
                                       ├──────────────────────────────────┤
                                       │ + store(obj)  get(hash)          │
                                       └─────────────────┬────────────────┘
                                                         │ stores (content-addressed)
                                                         ▼
                                   ┌──────────────────────────────────────────┐
                                   │                 abstract                 │
                                   │                GitObject                 │
                                   ├──────────────────────────────────────────┤
                                   │ - hash: String                           │
                                   ├──────────────────────────────────────────┤
                                   │ + type()  serialize()                    │
                                   │ # computeHash()  «AHA SHA-1 of content»  │
                                   └─────────────────────△────────────────────┘
                                                         ┊
                                              extends    ┊
                   ┌─────────────────────────────────────┼──────────────────────────────────────┐
                   ┊                                     ┊                                      ┊
  ┌────────────────┴───────────────┐      ┌──────────────┴──────────────┐      ┌────────────────┴────────────────┐
  │              Blob              │      │            Tree             │      │             Commit              │
  ├────────────────────────────────┤      ├─────────────────────────────┤      ├─────────────────────────────────┤
  │ - content: String              │      │ - entries: List<TreeEntry>  │      │ - treeHash, parentHash: String  │
  ├────────────────────────────────┤      ├─────────────────────────────┤      │ - author, message: String       │
  │ + serialize(): blob + content  │      │ + serialize(): dir listing  │      │ - timestamp: long               │
  └────────────────────────────────┘      └─────────────────────────────┘      ├─────────────────────────────────┤
                                                                               │ + getParentHash()               │
                                                                               └─────────────────────────────────┘

  AHA: identity = content. Each object is keyed by the SHA-1 of its serialized bytes, so identical files collapse to ONE object and any corruption changes the hash.
  add() hashes a Blob and stages path to hash; commit() snapshots the index into a hashed Tree, then a Commit referencing (tree, parent).
  Commits form a DAG via parentHash. Branches are just mutable pointers to a commit hash; shared history is literally shared immutable objects.

  Legend:   ▼ owns/stores    △ inheritance (is-a)    ──▶ association    content-addressed = key is SHA-1 of content
`} />
          <ul>
            <li><strong>Repository</strong>: Holds the object database, staging index, and branch map, and drives add, commit, and log over the content-addressed store.</li>
            <li><strong>GitObject hierarchy</strong>: Blob (content), Tree (directory entries), and Commit (tree plus parent) all hash their own serialized form, giving content-addressable, immutable storage.</li>
            <li><strong>ObjectDatabase</strong>: A hash-to-object map; because every object is immutable and self-named, reads are naturally safe and duplicates collapse.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Content-Addressable Hashing, Tree Snapshots & the Commit DAG",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Git looks like magic until you see its one idea repeated three ways: name everything by the hash of its content. That single choice gives deduplication, integrity, and cheap history.</p>
          <h3>Content-Addressable Hashing</h3>
          <p>Every object is serialized and its SHA-1 becomes its key in the object database. The aha moment is that identity equals content: two files with the same bytes produce the same hash and therefore occupy one slot, and any corruption changes the hash and is instantly detectable. Objects are immutable, so the store is append-only and safe to read without locks.</p>
          <h3>Tree Snapshots and Staging</h3>
          <p>Adding a file creates a blob, stores it, and records the path to blob-hash mapping in the index. Committing turns that index into a tree object, a directory listing of name-to-hash entries, which is itself hashed and stored. Because a tree references its blobs by hash, one tree hash names the whole staged snapshot. The blueprint keeps this tree flat, with one entry per staged path and the full path as the entry name. Real Git nests one tree per directory, so changing one file rewrites only the trees on its path. That nested form is the first extension to try.</p>
          <h3>The Commit DAG</h3>
          <p>A commit points to one tree (the snapshot) and to its parent commit, forming a directed acyclic graph of history. Branches are just mutable pointers to a commit hash, and committing advances the current branch to the new commit. Walking parent links replays history, and the immutable hashes make branching and later merging cheap because shared history is literally shared objects.</p>
          <ol>
            <li>Serialize each object and key it by the SHA-1 of its content.</li>
            <li>Add stores a blob and maps the path to its hash in the index.</li>
            <li>Commit snapshots the index into a hashed tree, then a commit referencing tree and parent.</li>
            <li>Advance the branch pointer, then traverse parents to replay history.</li>
          </ol>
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
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade Pattern</Link> (Repository)</strong>: <code>Repository</code> is the single entry point. <code>add</code>, <code>commit</code> and <code>log</code> hide the <code>ObjectDatabase</code>, the staging index and the branch map, so a caller never builds a <code>Blob</code>, <code>Tree</code> or <code>Commit</code> by hand.</li>
            <li><strong>Content-Addressable Storage (<Link prefetch={false} href="/machine-coding/design-patterns/flyweight" className="content-internal-link">Flyweight</Link>)</strong>: Objects are uniquely identified by their content's SHA-1 hash. Identical file contents naturally deduplicate and resolve to the exact same hash, saving massive amounts of storage space.</li>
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
          <p>Below is a clean, multi-language codebase blueprint showcasing our design patterns and thread-safety strategies in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },

    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A version control system is a content-addressed, immutable object store with a commit DAG, so it connects to backups, in-memory stores, and consistency concerns.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/98-backup-manager" className="content-internal-link">Backup Manager</Link> shares content-addressed snapshots and parent chains.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory KV Store</Link> shares the hash-keyed object store foundation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/99-feature-store" className="content-internal-link">Feature Store</Link> shares versioned, point-in-time state retrieval.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade Pattern</Link> is the role <code>Repository</code> plays over the object database, the index and the branch map.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/flyweight" className="content-internal-link">Flyweight</Link> deduplicates identical content under one shared hash.</li>
          </ul>
        </div>
      ),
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
