import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Git Version Control";
export const summary = "Design an in-memory version control system simulating Git. Implement Objects (Blob, Tree, Commit), hashing, branches, index (staging area), and commit history.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Composite Pattern, Hashing, Directed Acyclic Graph (DAG)";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.security.MessageDigest;
import java.util.*;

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
    private final Map<String, GitObject> store = new HashMap<>();

    public void store(GitObject obj) { store.put(obj.getHash(), obj); }
    public GitObject get(String hash) { return store.get(hash); }
}

// 3. The Repository Facade
class Repository {
    private final ObjectDatabase odb = new ObjectDatabase();
    private final Map<String, String> index = new HashMap<>(); // path -> blob hash
    private final Map<String, String> branches = new HashMap<>(); // branch -> commit hash
    private String head = "main"; // current branch

    public Repository() {
        branches.put("main", null);
    }

    public void add(String path, String content) {
        Blob blob = new Blob(content);
        odb.store(blob);
        index.put(path, blob.getHash());
    }

    public String commit(String author, String message) {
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

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ──────────────────────────────────────────────────────
import * as crypto from 'crypto';

abstract class GitObject {
    public hash: string = "";
    
    abstract type(): string;
    abstract serialize(): string;

    protected computeHash(): void {
        const shasum = crypto.createHash('sha1');
        shasum.update(this.serialize());
        this.hash = shasum.digest('hex');
    }
}

class Blob extends GitObject {
    constructor(public content: string) {
        super();
        this.computeHash();
    }
    type() { return 'blob'; }
    serialize() { return \`blob \${this.content.length}\\0\${this.content}\`; }
}

interface TreeEntry {
    mode: string;
    name: string;
    hash: string;
}

class Tree extends GitObject {
    constructor(public entries: TreeEntry[]) {
        super();
        this.entries.sort((a, b) => a.name.localeCompare(b.name));
        this.computeHash();
    }
    type() { return 'tree'; }
    serialize() {
        const content = this.entries.map(e => \`\${e.mode} \${e.name}\\0\${e.hash}\`).join('');
        return \`tree \${content.length}\\0\${content}\`;
    }
}

class Commit extends GitObject {
    public timestamp: number;

    constructor(
        public treeHash: string,
        public parentHash: string | null,
        public author: string,
        public message: string
    ) {
        super();
        this.timestamp = Date.now();
        this.computeHash();
    }
    type() { return 'commit'; }
    serialize() {
        const parentStr = this.parentHash ? \`parent \${this.parentHash}\\n\` : '';
        const content = \`tree \${this.treeHash}\\n\${parentStr}author \${this.author} \${this.timestamp}\\n\\n\${this.message}\\n\`;
        return \`commit \${content.length}\\0\${content}\`;
    }
}

class ObjectDatabase {
    private store: Map<string, GitObject> = new Map();
    public save(obj: GitObject) { this.store.set(obj.hash, obj); }
    public get(hash: string): GitObject | undefined { return this.store.get(hash); }
}

class Repository {
    private odb = new ObjectDatabase();
    private index = new Map<string, string>(); // path -> blob hash
    private branches = new Map<string, string | null>([['main', null]]);
    private head = 'main';

    public add(path: string, content: string) {
        const blob = new Blob(content);
        this.odb.save(blob);
        this.index.set(path, blob.hash);
    }

    public commit(author: string, message: string): string {
        const entries: TreeEntry[] = Array.from(this.index.entries()).map(([name, hash]) => ({
            mode: '100644', name, hash
        }));
        
        const tree = new Tree(entries);
        this.odb.save(tree);

        const parent = this.branches.get(this.head) || null;
        const commit = new Commit(tree.hash, parent, author, message);
        this.odb.save(commit);

        this.branches.set(this.head, commit.hash);
        return commit.hash;
    }
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ───────────────────────────────────────────────────────────
import hashlib
import time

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
        
    def add(self, path: str, content: str):
        blob = Blob(content)
        self.odb[blob.hash] = blob
        self.index[path] = blob.hash
        
    def commit(self, author: str, message: str) -> str:
        entries = [{'mode': '100644', 'name': k, 'hash': v} for k, v in self.index.items()]
        tree = Tree(entries)
        self.odb[tree.hash] = tree
        
        parent = self.branches.get(self.head)
        commit = Commit(tree.hash, parent, author, message)
        self.odb[commit.hash] = commit
        
        self.branches[self.head] = commit.hash
        return commit.hash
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

const classDiagram = `
classDiagram
    class GitObject {
        <<abstract>>
        +String hash
        +String type()*
        +String serialize()*
        +void computeHash()
    }
    
    class Blob {
        +String content
        +String type()
        +String serialize()
    }
    
    class Tree {
        +List~TreeEntry~ entries
        +String type()
        +String serialize()
    }
    
    class Commit {
        +String treeHash
        +String parentHash
        +String author
        +String message
        +long timestamp
        +String type()
        +String serialize()
    }
    
    GitObject <|-- Blob
    GitObject <|-- Tree
    GitObject <|-- Commit
    
    class ObjectDatabase {
        -Map~String, GitObject~ store
        +void store(GitObject)
        +GitObject get(String hash)
    }
    
    class Repository {
        -ObjectDatabase odb
        -Map~String, String~ index
        -Map~String, String~ branches
        -String head
        +void add(path, content)
        +String commit(author, message)
        +void log()
    }
    
    Repository --> ObjectDatabase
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
      title: "Architecture & Class Diagram",
      icon: "⛙",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={classDiagram} />
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Below is a clean, multi-language codebase blueprint showcasing our design patterns and thread-safety strategies in Java, TypeScript and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
            typescript={typescriptCode}
          />
        </div>
      ),
    },
  ],
};
