import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, gitObjectAscii, storageLayerAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const gitCloneCommand = `git clone https://github.com/user/repo.git

1. Client sends GET /user/repo.git/info/refs?service=git-upload-pack
   - Router routes to the Primary Storage Node for 'repo.git'.
   - Node spawns 'git-upload-pack' and returns the list of references (branches/tags) and their commit SHAs.

2. Client calculates what objects it needs.
3. Client sends POST /user/repo.git/git-upload-pack
   - Includes "want <commit-sha>" and "have <commit-sha>".
   - Storage Node dynamically generates a highly compressed 'packfile' containing only the missing objects.
   - Streams the packfile back to the client.`;

const gitPushCommand = `git push origin main

1. Client sends POST /user/repo.git/git-receive-pack
   - Client sends a stream containing a 'packfile' of the new commits/trees/blobs.
   - Storage Node receives the packfile, unpacks or stores it, and updates the branch reference (ref/heads/main).
2. Once the ref is updated, a post-receive hook fires.
   - Emits an event to Kafka (e.g., "push_event").
   - Async workers pick this up to trigger CI/CD (Actions), update PRs, and send webhooks.`;

const gitDataModel = `// 1. Git Object Storage (On Disk / Gitaly)
// Everything in Git is hashed via SHA-1 (or SHA-256) into an object.
Blob {
    length: size_t
    content: byte[]   // The actual file contents
}
Tree {
    entries: [
        { mode: 100644, type: "blob", sha: "abc1234...", name: "index.js" },
        { mode: 040000, type: "tree", sha: "def5678...", name: "src" }
    ]
}
Commit {
    tree_sha: "xyz9876..."
    parent_shas: ["prev123..."]
    author: "Ronnie <ronnie@example.com>"
    message: "Fix bug"
}

// 2. Relational Metadata (PostgreSQL)
CREATE TABLE repositories (
    id SERIAL PRIMARY KEY,
    owner_id UUID REFERENCES users(id),
    name VARCHAR(255),
    storage_shard_id VARCHAR(50) -- Crucial: Tells the router which Gitaly node holds the Git data
);

CREATE TABLE pull_requests (
    id SERIAL PRIMARY KEY,
    repo_id INT REFERENCES repositories(id),
    base_branch VARCHAR(255),  -- e.g. "main"
    head_branch VARCHAR(255),  -- e.g. "feature-branch"
    status ENUM('OPEN', 'MERGED', 'CLOSED')
);`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "107-code-hosting-platform-github",
      stars: 5,
  category: "observability-devops",
  difficulty: "hard",
  companies: ["GitHub","GitLab","Atlassian","Microsoft"],
  seniorDepth: {
  "slug": "107-code-hosting-platform-github",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Focus on how Git objects are stored and transferred over the network (SSH/HTTPS).",
    "arch75": "Staff angles: How to scale a monolithic Git repo (like Linux kernel), replication strategies (Gitaly), and handling massive clone traffic."
  },
  "preamble": {
    "prompt": "Design a Code Hosting Platform (like GitHub or GitLab).",
    "clarifyingQuestions": [
      {
        "question": "What scale are we designing for?",
        "why": "Millions of repos require a distributed storage tier, not just a single NFS mount."
      },
      {
        "question": "Are we focusing on Git operations or the web UI?",
        "why": "Git operations (Push/Pull) are I/O and network intensive; the Web UI is a standard CRUD application."
      },
      {
        "question": "How large are the repositories?",
        "why": "Large repos require delta compression, shallow clones, and specialized Git backend tuning."
      }
    ],
    "inScope": [
      "Git Push and Pull operations over SSH/HTTPS",
      "Distributed storage of Git repositories",
      "Web interface for browsing code and commits",
      "High availability and disaster recovery"
    ],
    "outOfScope": [
      "CI/CD pipelines and runners",
      "Issue tracking and project management boards",
      "Detailed GitHub Actions implementation"
    ],
    "assumptions": [
      "Read traffic (git pull / clone) heavily outweighs write traffic (git push)",
      "Git is a decentralized system; the server acts as a central remote",
      "Security and access control are paramount"
    ]
  },
  "probes": [
    {
      "question": "How do you store millions of Git repositories efficiently across a cluster?",
      "answer": "You cannot mount a massive NFS drive. We use a specialized Git RPC service (like GitLab's Gitaly or GitHub's Spokes). A routing database maps a repository ID to a specific storage node. Git operations are handled locally on that node via RPC, rather than over a network file system.",
      "level": "senior"
    },
    {
      "question": "How does GitHub ensure high availability for a repository if a storage node crashes?",
      "answer": "Repositories are replicated across multiple storage nodes (e.g., 3 replicas) using a consensus protocol or application-level replication (like Spokes using a transactional coordinator). When a user pushes, the write is replicated to all healthy nodes. If the primary goes down, the router redirects traffic to a replica.",
      "level": "staff"
    },
    {
      "question": "When a popular open-source project is cloned thousands of times a minute, how do you prevent the storage nodes from melting?",
      "answer": "Git clone is CPU intensive because the server dynamically generates a packfile of compressed objects. We cache these packfiles for popular public repos. Additionally, shallow clones and partial clones can be encouraged, and a CDN/Edge proxy can serve the cached packfiles directly.",
      "level": "staff"
    },
    {
      "question": "How do you handle Pull Requests (Merge Requests) computationally?",
      "answer": "When a PR is created, a background worker performs a 'git merge-base' and attempts a trial merge. The result is cached. If there are conflicts, they are surfaced to the user. The merged state is stored in a hidden ref so the diff can be rendered quickly in the UI without recomputing it on every page load.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: Standard NFS Mounts",
      "description": "App servers execute `git` commands directly against repositories stored on a shared NFS drive.",
      "components": [
        "NFS Server",
        "Ruby/Go App Servers",
        "PostgreSQL for Metadata"
      ],
      "trigger": "NFS becomes a massive I/O bottleneck and single point of failure."
    },
    {
      "phase": "Phase 2: RPC Storage Tier",
      "description": "Eliminate NFS. Create a dedicated storage tier where nodes manage local disk repositories and expose Git operations via gRPC.",
      "components": [
        "Gitaly / Spokes (RPC Service)",
        "Routing Database",
        "Local NVMe storage"
      ],
      "trigger": "Need for high availability; a single node crash takes down thousands of repos."
    },
    {
      "phase": "Phase 3: Replication & Global Edge",
      "description": "Implement 3-way replication for all repositories, and deploy edge nodes to cache packfiles for global users.",
      "components": [
        "Three-way Replication Coordinator",
        "Edge Packfile Cache",
        "Kafka for webhooks/events"
      ],
      "trigger": "Global latency is too high; enterprise users require strict disaster recovery guarantees."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Web UI Latency",
        "target": "99% < 300ms",
        "rationale": "Developers expect instantaneous browsing of code."
      },
      {
        "metric": "Git Push Success Rate",
        "target": "99.99%",
        "rationale": "Failing a push disrupts developer workflows and CI/CD triggers."
      },
      {
        "metric": "Repository Durability",
        "target": "99.999999999%",
        "rationale": "Losing source code is an existential failure for a hosting platform."
      }
    ],
    "incidents": [
      {
        "scenario": "DDoS attack via massive repository clones",
        "detection": "Network egress spikes; CPU on storage nodes hits 100% generating packfiles.",
        "mitigation": "Rate limit by IP or user. Enable packfile caching. Serve a static 429 Too Many Requests response at the HAProxy layer."
      },
      {
        "scenario": "Split Brain in Storage Replication",
        "detection": "Users see inconsistent commit histories depending on which replica serves their read.",
        "mitigation": "The replication coordinator must strictly enforce quorum (e.g., 2 out of 3 writes must succeed). Use strong leader election per repository to resolve write conflicts."
      },
      {
        "scenario": "Database Migration locks a critical table",
        "detection": "Web UI becomes completely unresponsive; 502 Bad Gateway errors spike.",
        "mitigation": "Kill the blocking migration transaction immediately. All schema changes must use online schema migration tools (like gh-ost) to avoid long table locks."
      }
    ],
    "costDrivers": [
      "Storage costs (Petabytes of Git data, though highly compressed)",
      "Network Egress (Git clones transfer massive amounts of data)",
      "Compute for CI/CD runners (if included in scope)"
    ],
    "multiRegion": "Metadata (users, PRs) can be globally distributed, but the Git repository itself usually lives in one primary region with asynchronous replicas in other regions. Writes are always routed to the primary region's storage node."
  }
} as any,
  title: "Design a Code Hosting Platform (GitHub)",
  order: 107,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Git Operations</strong>: Support <code>git push</code>, <code>git pull</code>, and <code>git clone</code> over SSH and HTTPS.</li>
          <li><strong>Web Interface</strong>: Users can browse the repository file tree, view commit history, and read file contents.</li>
          <li><strong>Pull Requests</strong>: Users can create PRs, diff code, and leave line-by-line comments.</li>
          <li><strong>Issues & Collaboration</strong>: Issue tracking, starring, and forking repositories.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: Source code must always be accessible for CI/CD pipelines.</li>
          <li><strong>High Read Throughput</strong>: <code>git clone</code> and <code>git fetch</code> (reads) vastly outnumber <code>git push</code> (writes).</li>
          <li><strong>Storage Efficiency</strong>: Repositories can grow to tens of gigabytes; storage must be deduplicated and compressed.</li>
          <li><strong>Data Integrity</strong>: Zero tolerance for source code corruption.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            GitHub separates its Web/API tier (which handles UI, PRs, Issues, and DB metadata) from its Git Storage Tier. We can structure this into three distinct layers:
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <ul>
            <li><strong>API / Gateway Layer</strong>: The HAProxy / Nginx load balancers and SSH entry nodes that terminate connections and route HTTP/SSH Git commands to the appropriate backend routers.</li>
            <li><strong>Service Layer</strong>: Includes the <em>Web Fleet</em> (Ruby on Rails apps handling the UI, Pull Requests, and Issues), the <em>Git Router</em> (maps repo URLs to internal storage nodes), and background <em>CI/CD Worker fleets</em>.</li>
            <li><strong>Data / Storage Layer</strong>: The most critical tier. It consists of <em>PostgreSQL</em> for relational metadata (users, PRs), <em>Redis</em> for caching and Sidekiq queues, and <em>Gitaly (Git Storage Nodes)</em> for highly-available, RPC-based storage of the actual Git commit DAGs.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Understanding Git Internals (Content-Addressable Storage)</h3>
            <p>Git is fundamentally a content-addressable file system. Every piece of data is hashed (SHA-1/SHA-256) and stored as an immutable object in a key-value store where the key is the hash.</p>
            <AsciiDiagram diagram={gitObjectAscii} />
            <ul>
              <li><strong>Blob</strong>: The raw binary contents of a file. Filenames are NOT stored here.</li>
              <li><strong>Tree</strong>: A directory listing. It maps filenames and permissions to Blob SHAs or other sub-Tree SHAs.</li>
              <li><strong>Commit</strong>: Immutable metadata (author, message, timestamp, parent commit SHA) and a pointer to the root Tree SHA representing the state of the repository at that exact moment.</li>
              <li><strong>Ref (Branch/Tag)</strong>: A mutable, human-readable pointer (e.g., <code>refs/heads/main</code>) pointing to a specific Commit SHA. Pushing to a branch just updates this text file pointer.</li>
            </ul>
          </section>

          <section>
            <h3>2. The Storage Layer Evolution (NFS vs RPC) ⭐</h3>
            <p>
              Originally, GitHub and GitLab stored raw `.git` folders on massive Network File Systems (NFS/NAS). 
              Stateless Web workers would mount the NFS drive over the network and run Git binaries locally. 
              <br/><strong>The Bottleneck:</strong> Git commands (like <code>git log</code>) perform thousands of tiny, random disk reads to traverse the commit DAG. Doing this over a network mount introduces massive latency per file read, causing severe IOPS starvation on the NFS appliance.
            </p>
            <p>
              <strong>The RPC Solution (Gitaly / DGit):</strong> 
              Move the Git binary <em>to</em> the storage node. Instead of mounting a disk over the network, the Web Worker makes a single gRPC call to the Storage Node (e.g., <code>GetCommitHistory()</code>). The Storage Node runs the native Git binary directly on its local SSD/NVMe and returns the final aggregated result over the wire. This eliminated network IOPS bottlenecks entirely.
            </p>
            <AsciiDiagram diagram={storageLayerAscii} />
          </section>

          <section>
            <h3>3. Routing and Sharding (Git Router)</h3>
            <p>
              A single massive cluster cannot hold all repositories. Repositories must be sharded across thousands of Storage Nodes.
            </p>
            <ul>
              <li>When a request arrives for <code>torvalds/linux.git</code>, the <strong>Git Router</strong> acts as an L7 reverse proxy.</li>
              <li>It looks up the repository location in a fast routing database (Redis or a highly cached PostgreSQL).</li>
              <li>It discovers that <code>linux.git</code> is hosted on <code>Storage Node 402</code> and seamlessly proxies the SSH/HTTPS connection or gRPC call there.</li>
            </ul>
          </section>

          <section>
            <h3>4. Forking (Zero-Cost Copy via Object Pools)</h3>
            <p>
              If 10,000 users fork an open-source repository (e.g., Linux kernel at ~3GB), duplicating the repository 10,000 times would waste 30 Terabytes of expensive SSD storage.
            </p>
            <ul>
              <li><strong>Git Alternates / Object Pools</strong>: When you click "Fork", GitHub does not copy the Git objects. It creates an empty repository that symlinks (via <code>objects/info/alternates</code>) to a shared "Object Pool" belonging to the upstream repository network.</li>
              <li>When a user pushes a new commit uniquely to their fork, only that new delta is saved in their isolated folder.</li>
              <li>This deduplication makes forking instantaneous (O(1) time complexity) and incredibly storage-efficient.</li>
            </ul>
          </section>

          <section>
            <h3>5. Pull Requests and Caching Diff Computations</h3>
            <p>
              To render a Pull Request UI, the web tier needs the diff between two commits.
              Because the upstream repo and the fork share the same underlying Object Pool on the same physical Storage Node, the node can easily run a local <code>git diff SHA1 SHA2</code>.
              Diff calculation is highly CPU-intensive. Once calculated, the resulting HTML/JSON is heavily cached in Redis/Memcached so subsequent PR reviewers load the page instantly.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design (Smart HTTP Protocol)",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Standard REST APIs are used for PRs and Issues, but actual Git code transfer uses the specialized Git Smart HTTP Protocol to minimize bandwidth.</p>
          <section>
            <h3>Git Clone / Fetch (Read)</h3>
            <CodeBlock language="text" code={gitCloneCommand} />
          </section>

          <section>
            <h3>Git Push (Write)</h3>
            <CodeBlock language="text" code={gitPushCommand} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A Code Hosting Platform requires a strict separation of concerns between Git Object Data (stored in the storage tier) and Relational Metadata (stored in PostgreSQL).</p>
          <CodeBlock language="sql" code={gitDataModel} />
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "Storage Node Failure", "System Solution Design": "Each repo is replicated to 3 nodes using a Raft-based consensus protocol for Git updates. If the Primary fails, a Secondary is instantly elected as the new Primary." },
              { "Failure Case": "Network Partition", "System Solution Design": "If a Primary cannot reach the Quorum, it steps down to prevent Split-Brain writes. Pushes will temporarily fail until a new Primary is established." },
              { "Failure Case": "Heavy CI/CD Clone Traffic", "System Solution Design": "Read traffic (Clones) can be load-balanced across the Secondary replicas to protect the Primary, which is busy handling Git Pushes and PR merges." },
            ]}
          />
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Strong Consistency vs. Eventual Consistency</h3>
            <p>
              Git <strong>must</strong> be strongly consistent. If a developer pushes a commit to <code>main</code> and a CI server immediately clones the repo 100 milliseconds later, the new commit <em>must</em> be present. 
              Therefore, code hosting platforms cannot use asynchronous eventual consistency for repository storage. They must use synchronous distributed transactions (e.g., three-phase commit or Raft consensus) to replicate the push across a quorum of storage nodes before returning an HTTP 200 "Success" to the user's <code>git push</code> command. This trades write latency for absolute correctness.
            </p>
          </section>
          <section>
            <h3>Monorepo vs. Multirepo Architecture</h3>
            <p>
              While GitHub handles millions of small repositories efficiently, giant monorepos (like those at Google/Meta) break standard Git architecture. Checking out a 100GB repository to an engineer's laptop is impossible.
              To support monorepos, systems trade full decentralization for Virtual File Systems (VFS for Git / Scalar), where the client only downloads the specific files they are actively editing, lazily fetching objects from the server on-demand.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
