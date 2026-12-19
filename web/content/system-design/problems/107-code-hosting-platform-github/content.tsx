import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, gitObjectAscii, storageLayerAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const gitMetadataApiSignatures = `type RepositoryId = string & { readonly __brand: "RepositoryId" };
type PullRequestId = string & { readonly __brand: "PullRequestId" };
type RefName = string & { readonly __brand: "RefName" };
type ObjectId = string & { readonly __brand: "ObjectId" };

type RepositoryVisibility = "public" | "private" | "internal";

type PullRequestStatus = "OPEN" | "MERGED" | "CLOSED";

interface RepositorySummary {
  repositoryId: RepositoryId;
  ownerId: string;
  name: string;
  defaultBranch: RefName;
  visibility: RepositoryVisibility;
}

interface CreatePullRequestRequest {
  repositoryId: RepositoryId;
  baseRepositoryId: RepositoryId;
  baseRef: RefName;
  headRepositoryId: RepositoryId;
  headRef: RefName;
  title: string;
  description?: string;
}

interface MergePullRequestRequest {
  pullRequestId: PullRequestId;
  expectedBaseObjectId: ObjectId;
  expectedHeadObjectId: ObjectId;
  mergeMethod: "merge" | "squash" | "rebase";
}

interface PullRequestResponse {
  pullRequestId: PullRequestId;
  status: PullRequestStatus;
  mergeable: boolean;
  baseObjectId: ObjectId;
  headObjectId: ObjectId;
}

interface CodeHostingMetadataService {
  getRepository(repositoryId: RepositoryId): Promise<RepositorySummary>;
  createPullRequest(request: CreatePullRequestRequest): Promise<PullRequestResponse>;
  mergePullRequest(request: MergePullRequestRequest): Promise<PullRequestResponse>;
}`;

const gitCloneRequests = `GET /user/repo.git/info/refs?service=git-upload-pack
POST /user/repo.git/git-upload-pack`;

const gitObjectDataModel = `// Git Object Storage (On Disk / Gitaly)
// Git content is represented by immutable, content addressed objects.
// Object formats can use SHA-1 or SHA-256 object IDs depending on repository format.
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

// Refs are mutable metadata pointers, not Git objects.
// Example: refs/heads/main -> commit object ID`;

const gitDataModel = `// Relational Metadata (PostgreSQL)
CREATE TABLE repositories (
    id BIGSERIAL PRIMARY KEY,
    owner_id UUID REFERENCES users(id),
    name VARCHAR(255) NOT NULL,
    storage_shard_id VARCHAR(50) NOT NULL,
    default_branch VARCHAR(255) NOT NULL,
    visibility VARCHAR(20) NOT NULL CHECK (visibility IN ('public', 'private', 'internal'))
);

-- Authoritative Git refs remain in the repository storage tier.
-- PostgreSQL may cache selected head object IDs for web metadata, but ref updates are committed by the Git storage leader.

CREATE TABLE repository_memberships (
    repo_id BIGINT REFERENCES repositories(id),
    user_id UUID REFERENCES users(id),
    role VARCHAR(32) NOT NULL,
    PRIMARY KEY (repo_id, user_id)
);

CREATE TABLE pull_requests (
    id BIGSERIAL PRIMARY KEY,
    head_repo_id BIGINT REFERENCES repositories(id),
    base_repo_id BIGINT REFERENCES repositories(id),
    base_branch VARCHAR(255) NOT NULL,
    head_branch VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('OPEN', 'MERGED', 'CLOSED')),
    base_object_id VARCHAR(64) NOT NULL,
    head_object_id VARCHAR(64) NOT NULL
);

CREATE TABLE branch_protection_rules (
    id BIGSERIAL PRIMARY KEY,
    repo_id BIGINT REFERENCES repositories(id),
    branch_pattern VARCHAR(255) NOT NULL,
    require_reviews BOOLEAN NOT NULL DEFAULT FALSE,
    require_status_checks BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE issues (
    id BIGSERIAL PRIMARY KEY,
    repo_id BIGINT REFERENCES repositories(id),
    author_id UUID REFERENCES users(id),
    title VARCHAR(512) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);`

const capacityRows = [
  { metric: "Repositories", calculation: "Given", value: "200M" },
  { metric: "Developers (DAU)", calculation: "Given", value: "100M" },
  { metric: "Git fetch/clone ops/day", calculation: "Given", value: "1B" },
  { metric: "Peak git reads/sec", calculation: "1B ÷ 86400 x 3 (peak factor)", value: "~35K reads/s" },
  { metric: "Git push ops/day", calculation: "~5% of reads", value: "50M" },
  { metric: "Peak git writes/sec", calculation: "50M ÷ 86400 x 3", value: "~1.7K writes/s" },
  { metric: "Logical Git object storage", calculation: "Given", value: "100+ PB deduplicated" },
  { metric: "Replicated physical storage", calculation: "100+ PB x 3 full replicas", value: "~300+ PB before other overhead" },
  { metric: "Open PRs", calculation: "Given", value: "50M active" },
  { metric: "Web UI page views/sec", calculation: "Given", value: "500K" },
];

export const content: ProblemContent = {
  slug: "107-code-hosting-platform-github",
  quickCard: {
    kind: "hld",
    archetype: "Two products behind one URL: PostgreSQL metadata for PRs and issues, and a sharded Git RPC tier running native git on local NVMe, not NFS.",
    decisions: [
      { choice: "Git RPC storage nodes instead of NFS mounts", why: "Commands like `git log` make many small reads, so running git on the node removes per file network IOPS." },
      { choice: "Three synchronous replicas with a fenced leader", why: "A push acks after quorum commit, and a fencing epoch stops a stale primary from taking writes after failover." },
      { choice: "Compare-and-swap ref update on push", why: "The expected old object ID is the condition, so concurrent pushes cannot silently overwrite each other." },
      { choice: "Forks share object pools through alternates", why: "Fork creation is mostly metadata, and storage grows by new objects only, not 30 TB of full copies." },
      { choice: "Trial merges in the background, diffs cached in Redis", why: "Keyed by base and head SHA, so 50M open pull requests never recompute on page view." },
    ],
    numbers: [
      { label: "repositories", value: "200M" },
      { label: "peak git reads per second", value: "~35K reads/s" },
      { label: "peak git writes per second", value: "~1.7K writes/s" },
      { label: "logical Git object storage", value: "100+ PB deduplicated" },
    ],
    failures: [
      { what: "Viral clones or a DDoS peg storage CPU on packfiles", fix: "Edge cache immutable packfiles for public refs, rate limit by IP or user, and fetch from replicas within lag policy." },
      { what: "Split brain between storage replicas", fix: "Enforce a 2 of 3 write quorum with per repository leader election so a stale primary cannot accept pushes." },
      { what: "Silent object corruption on one replica", fix: "Integrity checks compare checksums, quarantine the bad replica, and repair it from a good one before it serves again." },
    ],
    followUps: [
      "CI clones a commit pushed 100 ms ago. How do you give read after write without a primary hotspot?",
      "How do you serve a 100GB monorepo to developers who cannot materialize it locally?",
      "How does garbage collection avoid deleting objects that another replica or fork still needs?",
    ],
  },
  stars: 5,
  category: "observability-devops",
  difficulty: "hard",
  companies: ["GitHub", "GitLab", "Atlassian", "Microsoft"],
  seniorDepth: {
    "slug": "107-code-hosting-platform-github",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Use a Git RPC architecture rather than NFS. The router maps each repository to a storage shard. Metadata lives in PostgreSQL, while Git objects live on local NVMe.",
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
          "why": "Git operations such as push and pull are I/O and network intensive. the Web UI is a standard CRUD application."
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
        "Advanced project management boards and workflow automation",
        "Detailed GitHub Actions implementation"
      ],
      "assumptions": [
        "Read traffic (git pull / clone) heavily outweighs write traffic (git push)",
        "Git is a decentralized system, and the server acts as a central remote",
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
        "question": "How does the platform ensure high availability for a repository if a storage node crashes?",
        "answer": "Each repository has multiple storage replicas with a single authoritative writer for the ref namespace. Within the synchronous failure domain, the write path commits the immutable objects and the target ref update to the configured quorum before acknowledging success. A fencing epoch prevents a stale primary from accepting writes after failover. If the primary fails, the router promotes a healthy replica that has the committed ref state and redirects writes to the new primary. Cross region replicas can remain asynchronous, so the design makes the recovery point objective explicit rather than pretending geographic replication is free.",
        "level": "staff"
      },
      {
        "question": "When a popular open source project is cloned thousands of times a minute, how do you prevent the storage nodes from melting?",
        "answer": "Git clone can be CPU intensive because the server may negotiate and generate a compressed packfile. For popular public repositories, cache immutable packfiles for common refs and clone profiles at an edge tier rather than caching arbitrary authenticated responses. Reachability bitmaps, commit graphs, multi pack indexes, and scheduled repacking reduce object traversal and pack generation cost. Shallow and partial clones further reduce transferred data. Read replicas absorb remaining fetch and clone traffic so the primary can concentrate on writes and ref updates.",
        "level": "staff"
      },
      {
        "question": "How do you detect and surface merge conflicts in a pull request at scale?",
        "answer": "A background worker computes merge-base and runs a trial merge using git merge-tree when a PR opens or the base branch advances. The merge result is stored as durable PR state, and a synthetic hidden ref can hold a tested merge result when that is useful for fast inspection. When conflicts arise, the UI renders a 3-way diff between base, ours, and theirs. For a clean merge, diff output can be cached in Redis keyed by the (base_sha, head_sha) pair. With 50M open PRs, cache invalidation occurs when the relevant base or head changes, and cold requests recompute only when necessary. Clicking Merge revalidates branch protection and the current base before performing an atomic ref update.",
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
        "trigger": "Need for high availability. A single node crash takes down thousands of repositories."
      },
      {
        "phase": "Phase 3: Replication & Global Edge",
        "description": "Implement three storage replicas per repository within the primary failure domain, add asynchronous cross region replicas for disaster recovery, and deploy edge nodes to cache packfiles for common public clone patterns.",
        "components": [
          "Three-way Replication Coordinator",
          "Edge Packfile Cache",
          "Kafka for webhooks/events"
        ],
        "trigger": "Global latency is too high. Enterprise users require strict disaster recovery guarantees."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Web UI latency",
          "target": "99% < 300ms",
          "rationale": "Developers expect responsive browsing of code."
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
          "detection": "Network egress spikes. CPU on storage nodes reaches 100% while generating packfiles.",
          "mitigation": "Rate limit by IP or user. Enable packfile caching. Serve a static 429 Too Many Requests response at the HAProxy layer."
        },
        {
          "scenario": "Split Brain in Storage Replication",
          "detection": "Users see inconsistent commit histories because different replicas expose different repository versions.",
          "mitigation": "The replication coordinator must strictly enforce quorum (e.g., 2 out of 3 writes must succeed). Use strong leader election per repository to resolve write conflicts."
        },
        {
          "scenario": "Database Migration locks a critical table",
          "detection": "The web UI becomes unresponsive. 502 Bad Gateway errors spike.",
          "mitigation": "Terminate the blocking migration only after protecting active writes. Use PostgreSQL compatible expand and contract migrations, online index creation, and short metadata locks to avoid long table locks."
        }
      ],
      "costDrivers": [
        "Storage costs for petabytes of Git data, including replica capacity and pack maintenance",
        "Network egress because Git clones can transfer large packfiles",
        "Downstream CI/CD compute when integrated with the platform, although runner implementation is outside this design's scope"
      ],
      "multiRegion": "Metadata such as users and pull requests can be globally distributed. Each Git repository has a primary storage region with synchronous replicas inside its configured failure domain and asynchronous replicas in other regions. Writes are routed to the current fenced primary, while cross region replication is asynchronous and therefore has an explicit recovery point objective."
    }
  },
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
          <p>Start by asking your interviewer whether CI/CD is in scope. For this discussion it is treated as a separate system, as covered in our <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI/CD Platform</Link> design. Confirm monorepo scale, fork sharing requirements, and whether Git LFS is needed before splitting web metadata from Git RPC storage.</p>
          <ul>
            <li><strong>Git Operations</strong>: Support <code>git push</code>, <code>git pull</code>, and <code>git clone</code> over SSH and HTTPS.</li>
            <li><strong>Web Interface</strong>: Users can browse the repository file tree, view commit history, and read file contents.</li>
            <li><strong>Pull Requests</strong>: Users can create PRs, diff code, and leave line-by-line comments.</li>
            <li><strong>Issues & Collaboration</strong>: Issue tracking, starring, commenting, and forking repositories.</li>
            <li><strong>Large File Support</strong>: Support Git LFS for large binaries so repository object storage is not dominated by frequently changing media files.</li>
            <li><strong>Access Control</strong>: Enforce repository visibility, membership roles, branch protection, and transport authentication across both the web tier and Git RPC tier.</li>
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
          <p>Your interviewer will stress test the roughly 20 to 1 read to write ratio and whether packfile generation survives viral clone traffic. They will also probe why NFS failed and how Gitaly RPC on local NVMe moves Git traversal away from network mounted storage.</p>
          <ul>
            <li><strong>High Availability</strong>: Source code should remain accessible to Git clients and downstream automation during individual node and region failures.</li>
            <li><strong>High Read Throughput</strong>: <code>git clone</code> and <code>git fetch</code> (reads) vastly outnumber <code>git push</code> (writes).</li>
            <li><strong>Storage Efficiency</strong>: Repositories can grow to tens of gigabytes. Storage must be deduplicated and compressed.</li>
            <li><strong>Data Integrity</strong>: Zero tolerance for source code corruption, with object verification, repository repair workflows, and integrity checks during replication.</li>
            <li><strong>Security</strong>: Authenticate Git transport and web requests, authorize repository actions, and isolate private repository data from public cache paths.</li>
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
          <p>Size the Git RPC tier for peak clone traffic rather than average volume. A viral open source release can increase packfile generation by 100 fold while the push rate remains steady.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The read to write ratio is approximately 20 to 1 for Git operations. A viral open source release can spike clone traffic 100 fold.
            Because packfile generation can be CPU intensive and may take 500ms to 2s per clone, cache precomputed packfiles for popular public references and common clone profiles, then serve those immutable responses from the edge.
            Fork deduplication through object pools means 10K forks of a 3 GB repository can share the common object history, so storage growth is dominated by new objects and deltas rather than 30 TB of full copies.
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
            GitHub is two products sharing a URL: a web application for metadata such as pull requests, issues, and permissions, and a Git RPC storage tier for content addressed object graphs. Push and pull are I/O intensive protocol operations that should not run through a shared NFS mount. Instead, the storage node executes native Git operations against local NVMe and returns aggregated results over RPC.
          </p>
          <p>
            Read traffic dominates at roughly a 20 to 1 clone to push ratio, and a viral open source release can increase packfile generation by 100 fold. The router maps each repository to a storage shard with three synchronous replicas inside the primary failure domain. PostgreSQL holds relational metadata and routing pointers, while <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka</Link> distributes durable repository events to webhooks, search, pull request workflows, and CI integrations.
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
          <section>
            <h3>1. Understanding Git Internals (Content-Addressable Storage)</h3>
            <p>
              The interview narrative moves from Git internals such as blobs, trees, commits, and refs through the NFS to RPC storage evolution, sharded routing, and the pull request merge path. Trial merges and diff caching prevent expensive recomputation on every page view across 50M open pull requests.
            </p>
            <p>
              Git uses content addressed objects for blobs, trees, and commits, while refs are mutable pointers to object IDs. These objects form a directed acyclic graph that connects repository history, as discussed in <Link prefetch={false} href="/system-design/core-concepts/27-merkle-tree" className="content-internal-link">Merkle Tree</Link> architectures.
            </p>
            <p>Git uses a content addressed object database. Git objects are identified by SHA-1 or SHA-256 object IDs and stored as immutable objects whose identities are derived from their contents.</p>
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
              The NFS to RPC evolution represents a core architectural pivot: moving the Git binary directly to the storage node ensures that random DAG traversals hit local NVMe rather than contending over network mounted disks, aligning with modern <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Block, File, and Object Storage</Link> design.
            </p>
            <p>
              Originally, GitHub and GitLab stored raw <code>.git</code> folders on massive Network File Systems (NFS/NAS).
              Stateless Web workers would mount the NFS drive over the network and run Git binaries locally.
            </p>
            <p>
              <strong>The Bottleneck:</strong> Git commands such as <code>git log</code> can perform many metadata and object accesses while traversing repository history. When those accesses cross a network file system boundary, latency and shared IOPS contention can become dominant bottlenecks for large repositories.
            </p>
            <p>
              <strong>The RPC Solution (Gitaly / DGit):</strong>
              Move Git operations to the storage node. Instead of mounting a repository over the network, the Web tier sends an RPC request to the storage service. The storage service runs native Git operations against local SSD or NVMe and returns an aggregated result, removing per file network IOPS from the Git execution path.
            </p>
            <AsciiDiagram diagram={storageLayerAscii} />
          </section>

          <section>
            <h3>3. Routing and Sharding (Git Router)</h3>
            <p>
              Repositories shard across many storage nodes, with a Git Router mapping each repository URL to its storage shard through a cached routing table. The routing decision also carries the current replica and fencing information needed to protect the write path.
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
              Pull request pages are read heavy, where asynchronous trial merges and diff caching by (base_sha, head_sha) pairs prevent expensive recomputation on every page view across 50M open pull requests. Learn more about effective caching tiers in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.
            </p>
            <p>
              PR pages are read heavy, while merge computation can be reused for a given (base_sha, head_sha) pair. A background worker runs trial merges when the PR opens or the base branch advances. It caches clean diffs in Redis and records merge test state so the web UI does not block on git merge-tree.
            </p>
            <FlowList items={[
              { title: "Open the pull request", children: "The user opens a PR from feature-branch to main." },
              { title: "Run a trial merge", children: <>A background worker runs <code>git merge-base main feature-branch</code> and <code>git merge-tree $(merge-base) main feature-branch</code>.</> },
              { title: "Handle conflicts", children: <>Persist merge status and conflict metadata in the PR record. Optionally store a synthetic merge result in a hidden ref for fast inspection. The UI shows <q>Resolve conflicts</q> with a 3-way diff of base, ours, and theirs. The user resolves in the web editor or locally with <code>git fetch</code> and <code>git merge main</code>.</> },
              { title: "Cache a clean merge", children: <>Cache diff HTML in Redis with a key derived from <code>(base_sha, head_sha)</code>. Store the tested merge result metadata so the UI can render it without recomputing the merge on every page view.</> },
              { title: "Merge", children: "On Merge click, run branch protection checks against the current base and head state. The storage tier performs a compare-and-swap ref update and creates a fast-forward or merge commit as required. A durable repository event triggers webhooks and downstream CI integrations asynchronously." },
            ]} />
            <p>Diff computation is proportional to the changed-file set in the chosen implementation. Cache by the <code>(base_sha, head_sha)</code> pair.</p>
          </section>

          <section>
            <h3>5. Forking via Shared Object Pools</h3>
            <p>
              Forks can share repository objects through object pools and Git alternates, making fork creation mostly a metadata operation. Storage growth is then driven by new objects rather than duplicating the entire shared history.
            </p>
            <p>
              If 10,000 users fork an open source repository (for example, the Linux kernel at ~3GB), duplicating the repository 10,000 times would waste 30 Terabytes of expensive SSD storage.
            </p>
            <ul>
              <li><strong>Git Alternates / Object Pools</strong>: When you click &quot;Fork&quot;, the new repository can reference a shared object pool instead of copying the existing Git objects. The alternate object store is referenced through <code>objects/info/alternates</code>, and the pool lifecycle must ensure referenced objects remain available.</li>
              <li>When a user pushes new content to their fork, only newly introduced Git objects need to be stored separately. Existing shared objects remain in the object pool.</li>
              <li>This deduplication makes fork creation an O(1) metadata operation in the common case and keeps incremental storage close to newly introduced objects.</li>
            </ul>
          </section>

          <section>
            <h3>6. Read Replica Offloading for Clone Traffic</h3>
            <p>
              Push traffic hits the current primary for linearizable ref updates. Clone and fetch requests can load balance across healthy secondaries when their replica lag is within the read policy. Read after write requests can be pinned to the primary until the secondary has caught up to the required repository version. This is critical during CI herds where thousands of runners clone the same commit simultaneously.
            </p>
          </section>

          <section>
            <h3>7. Git LFS and Large Binary Objects</h3>
            <p>
              Large binaries should not dominate the normal Git object graph. Git LFS stores lightweight pointer files in the repository and keeps the large payloads in dedicated object storage. The web tier authenticates access and applies repository or organization quotas, while the Git storage tier continues to optimize source code history.
            </p>
          </section>

          <section>
            <h3>8. Repository Integrity and Maintenance</h3>
            <p>
              Storage workers periodically verify object reachability and pack integrity. Repository maintenance can build commit graphs, reachability bitmaps, and multi pack indexes to reduce traversal and pack generation costs. Garbage collection runs only after reachability and replication checks so objects required by another healthy replica are not deleted prematurely.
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
          <section>
            <h3>Git Clone / Fetch (Read)</h3>
            <p>Standard REST APIs serve pull requests and issues, while Git code transfer uses Git Smart HTTP or SSH so the protocol can negotiate and transfer only the object set required by the client.</p>
            <CodeBlock language="bash" code="git clone https://github.com/user/repo.git" />
            <FlowList items={[
              { title: "Discover references", children: <>The client sends <code>GET /user/repo.git/info/refs?service=git-upload-pack</code>. The router authenticates the request and maps the repository to its storage shard. The Storage Node advertises references and capabilities for the repository.</> },
              { title: "Negotiate and transfer", children: <>The client sends <code>POST /user/repo.git/git-upload-pack</code>, negotiating the objects it already has with <code>want &lt;commit-sha&gt;</code> and <code>have &lt;commit-sha&gt;</code> lines. The Storage Node traverses the reachable object graph and generates a packfile containing the negotiated objects, then streams it back over Git Smart HTTP.</> },
            ]} />
            <CodeBlock language="http" code={gitCloneRequests} />
            <p>For SSH, the same upload-pack operation runs over the authenticated SSH channel rather than Smart HTTP.</p>
          </section>

          <section>
            <h3>Git Push (Write)</h3>
            <CodeBlock language="bash" code="git push origin main" />
            <FlowList items={[
              { title: "Receive the pack", children: "The client sends the git-receive-pack request with a stream containing new commits, trees, and blobs in a packfile, together with the requested ref update." },
              { title: "Validate before publishing", children: "The Storage Node validates received objects in a quarantine area, verifies object and ref integrity, and checks branch protection policy before publishing the ref update. The branch ref update uses the expected old object ID as a compare-and-swap condition so two concurrent pushes cannot silently overwrite each other." },
              { title: "Commit the ref update", children: "The authoritative ref update commits to the repository write quorum. A durable push event is recorded after the ref update and before downstream delivery is considered complete." },
              { title: "Notify downstream systems", children: "Kafka consumers asynchronously trigger webhooks, pull request updates, and CI integrations." },
            ]} />
            <p>The push acknowledgment is tied to the authoritative repository commit point after the required write quorum is satisfied. Asynchronous consumers then propagate the change to secondary systems.</p>
          </section>

          <section>
            <h3>Web Metadata API Contracts</h3>
            <p>Typed domain contracts keep repository metadata operations separate from the binary Git transport.</p>
            <CodeBlock language="typescript" code={gitMetadataApiSignatures} />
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
          <section>
            <h3>Git Object Data and Relational Metadata</h3>
            <p>A code hosting platform separates immutable Git object data in the storage tier from relational metadata in PostgreSQL. Refs, memberships, pull requests, and branch policy remain metadata even though they determine which Git objects are reachable.</p>
            <h4>Git Object Storage (On Disk / Gitaly)</h4>
            <CodeBlock language="cpp" code={gitObjectDataModel} />
            <h4>Relational Metadata (PostgreSQL)</h4>
            <CodeBlock language="sql" code={gitDataModel} />
          </section>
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
              { "Failure Case": "Storage Node Failure", "System Solution Design": "Each repository has three synchronous replicas inside its primary failure domain. A fenced leader owns ref updates, and a healthy replica can be promoted after it has confirmed the committed repository state." },
              { "Failure Case": "Network Partition", "System Solution Design": "A primary that loses quorum is fenced from accepting writes. Pushes temporarily fail until a new leader is elected with a current fencing epoch, preventing split brain writes." },
              { "Failure Case": "Heavy CI Clone Traffic", "System Solution Design": "Clone and fetch traffic load-balance across healthy secondaries when their replica lag satisfies the read policy. The primary remains available for pushes and ref updates." },
              { "Failure Case": "Silent Object Corruption", "System Solution Design": "Background integrity checks compare repository object reachability and checksums. Corrupt replicas are quarantined and repaired from a known good replica before re-entering service." },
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
            <h3>Git LFS and Large Binary Objects</h3>
            <p>Git LFS keeps large binary payloads out of ordinary Git object transfer. The Git repository stores small pointer files, while large objects live in dedicated object storage behind authenticated URLs. This protects clone performance and keeps repository object maintenance focused on source code.</p>
          </section>

          <section>
            <h3>Repository Integrity and Maintenance</h3>
            <p>Storage workers periodically verify object reachability, pack integrity, and replica checksums. Garbage collection runs only after reachability analysis and replication safety checks, so unreachable objects are not deleted while another replica still needs them for recovery.</p>
          </section>

          <section>
            <h3>Security and Access Control</h3>
            <p>
              The Git transport must authenticate users through SSH keys or HTTPS credentials and authorize access against repository visibility and membership state before routing a request to storage. Private repository packfiles must not enter public edge caches, and authorization must be rechecked when a cached response could expose protected content.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>Git RPC architecture vs network file systems (8 min)</li>
                  <li>Git router routing and repository sharding (9 min)</li>
                  <li>Relational metadata in PostgreSQL and object storage on NVMe (8 min)</li>
                </ul>
              </li>
              <li>Split the web tier (PostgreSQL metadata, PRs, and issues) from the Git storage tier (Gitaly RPC on local NVMe).</li>
              <li>Explain content addressed storage: blobs point to trees, trees point to commits, and refs act as mutable pointers updated on push.</li>
              <li>Why NFS failed: random I/O over the network during Git log DAG traversal caused severe IOPS starvation. Moving the Git binary to the storage node resolved it.</li>
              <li>Router maps repository URLs to storage shards. The replication layer commits ref updates to a quorum before acknowledging successful pushes.</li>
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
              The authoritative repository ref state must be strongly consistent within the write domain. If a developer pushes a commit to <code>main</code> and a CI server immediately clones the repository 100 milliseconds later, the read should observe the committed ref when the product promises read after write semantics. That does not require every geographic replica to be synchronous. The design can commit the ref update to a local quorum using a consensus protocol, then route immediate reads to the primary or a replica that has confirmed the required version. Cross region replicas can remain asynchronous with an explicit recovery point objective.
            </p>
          </section>
          <section>
            <h3>Monorepo vs. Multirepo Architecture</h3>
            <p>
              Standard Git remains effective for millions of ordinary repositories, but very large monorepos can make full clone and checkout workflows expensive. A 100GB repository can be impractical to materialize on every developer workstation.
              To support monorepos, systems can use partial clone, sparse checkout, and virtual file system approaches such as Scalar so the client downloads only the objects and files needed for the current workflow.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
