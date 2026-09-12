import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, gitObjectAscii, storageLayerAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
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

const capacityRows = [
  { metric: "Repositories", calculation: "Given", value: "200M" },
  { metric: "Developers (DAU)", calculation: "Given", value: "100M" },
  { metric: "Git fetch/clone ops/day", calculation: "Given", value: "1B" },
  { metric: "Peak git reads/sec", calculation: "1B ÷ 86400 × 3 (peak factor)", value: "~35K reads/s" },
  { metric: "Git push ops/day", calculation: "~5% of reads", value: "50M" },
  { metric: "Peak git writes/sec", calculation: "50M ÷ 86400 × 3", value: "~1.7K writes/s" },
  { metric: "Storage (Git objects)", calculation: "Given", value: "100+ PB (deduplicated)" },
  { metric: "Open PRs", calculation: "Given", value: "50M active" },
  { metric: "Web UI page views/sec", calculation: "Given", value: "500K" },
];

const mergeConflictFlow = `PR merge conflict resolution:

1. User opens PR: feature-branch → main
2. Background worker runs trial merge:
   git merge-base main feature-branch
   git merge-tree $(merge-base) main feature-branch
3. If conflict:
   - Store conflict markers in hidden ref refs/pull/123/merge
   - UI shows "Resolve conflicts" with 3-way diff (base, ours, theirs)
   - User resolves in web editor OR locally: git fetch && git merge main
4. If clean merge:
   - Cache diff HTML in Redis (key: pr:123:diff_sha)
   - Store merge commit SHA in refs/pull/123/merge for fast re-renders
5. On "Merge" click:
   - Fast-forward or merge commit pushed via receive-pack
   - Kafka event triggers CI, webhooks, branch protection checks
6. Scale: diff computation is O(changed files); cache by (base_sha, head_sha) pair`;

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
    "arch25": "Git RPC architecture rather than NFS. Router maps repository to storage shard. Metadata in PostgreSQL, objects on local NVMe.",
    "arch50": "Focus on how Git objects are stored and transferred over the network (SSH/HTTPS).",
    "arch75": "Staff angles: How to scale a monolithic Git repo (like Linux kernel), replication strategies (Gitaly), and handling massive clone traffic."
  },
  "preamble": {
    "prompt": "Design GitHub for 200M repositories, 100M developers, ~35K git read ops/sec peak, 100+ PB of Git object storage, and 50M open pull requests, separating web metadata from the Git RPC storage tier.",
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
      "question": "How do you detect and surface merge conflicts in a pull request at scale?",
      "answer": "A background worker computes merge-base and runs a trial merge using git merge-tree when a PR opens or the base branch advances. The system stores the result in hidden reference refs/pull/{id}/merge. When conflicts arise, the UI renders a 3-way diff between base, ours, and theirs. For a clean merge, the diff HTML is cached in Redis keyed by the (base_sha, head_sha) pair. With 50M open PRs, the server never recomputes diffs on each page view, invalidating the cache only when the head or base branch advances. Clicking Merge pushes via receive-pack once branch protection checks succeed.",
      "level": "staff"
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
        <>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Git hosting only</strong>: Gitaly storage, pull requests, and web UI. Full CI/CD platform capabilities (runners, DAG execution, and build artifacts) are covered in <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform (GitLab CI / GitHub Actions)</Link>.
            </p>
          </div>
          <p>Start by asking your interviewer whether CI/CD is in scope; for this discussion it is treated as a separate system (as covered in our <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link> design). Confirm monorepo scale, fork deduplication requirements, and whether Git LFS is needed before splitting web metadata from Git RPC storage.</p>
        <ul>
          <li><strong>Git Operations</strong>: Support <code>git push</code>, <code>git pull</code>, and <code>git clone</code> over SSH and HTTPS.</li>
          <li><strong>Web Interface</strong>: Users can browse the repository file tree, view commit history, and read file contents.</li>
          <li><strong>Pull Requests</strong>: Users can create PRs, diff code, and leave line-by-line comments.</li>
          <li><strong>Issues & Collaboration</strong>: Issue tracking, starring, and forking repositories.</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test the read:write ratio (~20:1 for Git operations) and whether packfile generation survives viral clone traffic. They will also probe why NFS failed and how Gitaly RPC on local NVMe solves random I/O over the network.</p>
          <ul>
          <li><strong>High Availability</strong>: Source code must always be accessible for CI/CD pipelines.</li>
          <li><strong>High Read Throughput</strong>: <code>git clone</code> and <code>git fetch</code> (reads) vastly outnumber <code>git push</code> (writes).</li>
          <li><strong>Storage Efficiency</strong>: Repositories can grow to tens of gigabytes; storage must be deduplicated and compressed.</li>
          <li><strong>Data Integrity</strong>: Zero tolerance for source code corruption.</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Size the Git RPC tier for peak clone traffic rather than average volume, because a viral open-source release can spike packfile generation 100-fold while the push rate remains steady.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The read-to-write ratio is approximately 20:1 for Git operations. A viral open-source release can spike clone traffic 100-fold.
            Because packfile generation is CPU-bound (taking 500ms to 2s per clone), cache pre-computed packfiles for popular references and serve them directly from the CDN edge.
            Fork deduplication via object pools means 10K forks of a 3 GB repo cost ~3 GB plus deltas, rather than 30 TB.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            GitHub is two products sharing a URL: a web application for metadata (PRs, issues, permissions) and
            a Git RPC storage tier for content-addressable object graphs. Push and pull are I/O-intensive protocol
            operations that cannot run through a shared NFS mount. Instead, the storage node executes native Git binaries
            on local NVMe and returns aggregated results over gRPC.
          </p>
          <p>
            Read traffic dominates (~20:1 clone-to-push ratio); a viral open-source release can spike packfile
            generation 100-fold. The router maps each repository to a storage shard with three-way replication; PostgreSQL
            holds only pointers and relational metadata while <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka</Link> fans out post-receive hooks to webhooks and CI triggers.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Split the web tier (PostgreSQL metadata, PRs) from the Git storage tier (Gitaly RPC on local NVMe) in your first sketch. Serving git from shared NFS is the classic pitfall, because random I/O over the network degrades clone latency at scale.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            The interview narrative moves from Git internals (blobs, trees, commits, and refs) through the NFS-to-RPC
            storage evolution, sharded routing, and the PR merge path where trial merges and diff caching prevent
            recomputation on every page view across 50M open pull requests.
          </p>
          <section>
            <h3>1. Understanding Git Internals (Content-Addressable Storage)</h3>
            <p>
              Git is content-addressable storage where blobs, trees, commits, and refs form the four primary object types that every push and pull operation manipulates, structured as a directed acyclic graph as discussed in <Link prefetch={false} href="/system-design/core-concepts/27-merkle-tree" className="content-internal-link">Merkle Tree</Link> architectures.
            </p>
            <p>Git is fundamentally a content-addressable file system. Every piece of data is hashed (SHA-1/SHA-256) and stored as an immutable object in a key-value store where the key is the hash.</p>
            <AsciiDiagram diagram={gitObjectAscii} />
            <ul>
              <li><strong>Blob</strong>: The raw binary contents of a file. Filenames are NOT stored here.</li>
              <li><strong>Tree</strong>: A directory listing. It maps filenames and permissions to Blob SHAs or other sub-Tree SHAs.</li>
              <li><strong>Commit</strong>: Immutable metadata (author, message, timestamp, parent commit SHA) and a pointer to the root Tree SHA representing the state of the repository at that exact moment.</li>
              <li><strong>Ref (Branch/Tag)</strong>: A mutable, human-readable pointer (for example, <code>refs/heads/main</code>) pointing to a specific Commit SHA. Pushing to a branch just updates this text file pointer.</li>
            </ul>
          </section>

          <section>
            <h3>2. The Storage Layer Evolution (NFS vs RPC) ⭐</h3>
            <p>
              The NFS-to-RPC evolution represents a core architectural pivot: moving the Git binary directly to the storage node ensures that random DAG traversals hit local NVMe rather than contending over network-mounted disks, aligning with modern <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Block, File, and Object Storage</Link> design.
            </p>
            <p>
              Originally, GitHub and GitLab stored raw <code>.git</code> folders on massive Network File Systems (NFS/NAS). 
              Stateless Web workers would mount the NFS drive over the network and run Git binaries locally.
            </p>
            <p>
              <strong>The Bottleneck:</strong> Git commands (like <code>git log</code>) perform thousands of tiny, random disk reads to traverse the commit DAG. Doing this over a network mount introduces massive latency per file read, causing severe IOPS starvation on the NFS appliance.
            </p>
            <p>
              <strong>The RPC Solution (Gitaly / DGit):</strong> 
              Move the Git binary to the storage node. Instead of mounting a disk over the network, the Web Worker makes a single gRPC call to the Storage Node (such as <code>GetCommitHistory()</code>). The Storage Node runs the native Git binary directly on its local SSD/NVMe and returns the final aggregated result over the wire, eliminating network IOPS bottlenecks entirely.
            </p>
            <AsciiDiagram diagram={storageLayerAscii} />
          </section>

          <section>
            <h3>3. Routing and Sharding (Git Router)</h3>
            <p>
              Repositories shard across thousands of storage nodes, with an intelligent Git Router mapping each repository URL to its corresponding storage shard using a cached routing table.
            </p>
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
            <h3>4. Pull Requests, Merge Conflicts, and Diff Caching</h3>
            <p>
              Pull request pages are read-heavy, where asynchronous trial merges and diff caching by (base_sha, head_sha) pairs prevent expensive recomputation on every page view across 50M open pull requests. Learn more about effective caching tiers in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.
            </p>
            <p>
              PR pages are read-heavy; merge computation is write-once per (base_sha, head_sha) pair. A background
              worker runs trial merges when the PR opens or the base branch advances, caches clean diffs in Redis,
              and surfaces conflict markers through hidden refs so the web UI never blocks on git merge-tree.
            </p>
            <CodeBlock language="text" code={mergeConflictFlow} />
          </section>

          <section>
            <h3>5. Forking (Zero-Cost Copy via Object Pools)</h3>
            <p>
              Forks utilize shared object pools via Git alternates, achieving instant fork creation and restricting storage overhead to net-new deltas rather than duplicating entire repository histories.
            </p>
            <p>
              If 10,000 users fork an open-source repository (for example, the Linux kernel at ~3GB), duplicating the repository 10,000 times would waste 30 Terabytes of expensive SSD storage.
            </p>
            <ul>
              <li><strong>Git Alternates / Object Pools</strong>: When you click &quot;Fork&quot;, GitHub does not copy the Git objects. It creates an empty repository that symlinks (via <code>objects/info/alternates</code>) to a shared &quot;Object Pool&quot; belonging to the upstream repository network.</li>
              <li>When a user pushes a new commit uniquely to their fork, only that new delta is saved in their isolated folder.</li>
              <li>This deduplication makes forking instantaneous (O(1) time complexity) and incredibly storage-efficient.</li>
            </ul>
          </section>

          <section>
            <h3>6. Read Replica Offloading for Clone Traffic</h3>
            <p>
              Push traffic routes strictly to the primary replica for strong consistency, while clone and fetch requests load-balance across read secondaries to absorb CI thundering herd traffic.
            </p>
            <p>
              Push traffic must hit the primary replica for strong consistency. Clone and fetch requests load-balance across secondary replicas, which is critical during CI herds where thousands of runners clone the same commit simultaneously.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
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
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>Git RPC architecture versus network file systems (8 min)</li>
                  <li>Git router routing and repository sharding (9 min)</li>
                  <li>Relational metadata in PostgreSQL and object storage on NVMe (8 min)</li>
                </ul>
              </li>
              <li>Split the web tier (PostgreSQL metadata, PRs, and issues) from the Git storage tier (Gitaly RPC on local NVMe).</li>
              <li>Explain content-addressable storage: blobs point to trees, trees point to commits, and refs act as mutable pointers updated on push.</li>
              <li>Why NFS failed: random I/O over the network during Git log DAG traversal caused severe IOPS starvation; moving the Git binary to the storage node resolved it.</li>
              <li>Router maps repository URLs to storage shards, enforcing 3-way replication with quorum consensus before acknowledging pushes.</li>
              <li>Forks leverage object pools and alternates for instant O(1) creation where storage costs reflect deltas only.</li>
              <li>PR diffs: run trial merges in the background, cache diff outputs by (base_sha, head_sha) pair, and never recompute on individual page views.</li>
              <li>Common pitfall: attempting to serve Git repositories over shared NFS mounts, where network IOPS starvation destroys clone and fetch latency at scale.</li>
            </ul>
          </section>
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
              Therefore, code hosting platforms cannot use asynchronous eventual consistency for repository storage. They must use synchronous distributed transactions (such as three-phase commit or Raft consensus) to replicate the push across a quorum of storage nodes before returning an HTTP 200 success code to the client&apos;s <code>git push</code> command. This trades write latency for absolute correctness.
            </p>
          </section>
          <section>
            <h3>Monorepo vs. Multirepo Architecture</h3>
            <p>
              While GitHub handles millions of small repositories efficiently, giant monorepos (like those at Google or Meta) break standard Git architecture. Checking out a 100GB repository to an engineer&apos;s laptop is impossible.
              To support monorepos, systems trade full decentralization for Virtual File Systems (VFS for Git / Scalar), where the client only downloads the specific files they are actively editing, lazily fetching objects from the server on-demand.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
