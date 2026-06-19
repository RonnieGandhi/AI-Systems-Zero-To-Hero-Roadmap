import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "107-code-hosting-platform-github",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on how Git objects are stored and transferred over the network (SSH/HTTPS).",
      "arch75": "Staff angles: How to scale a monolithic Git repo (like Linux kernel), replication strategies (Gitaly), and handling massive clone traffic."
  },
  preamble: {
    prompt: "Design a Code Hosting Platform (like GitHub or GitLab).",
    clarifyingQuestions: [
      { question: "What scale are we designing for?", why: "Millions of repos require a distributed storage tier, not just a single NFS mount." },
      { question: "Are we focusing on Git operations or the web UI?", why: "Git operations (Push/Pull) are I/O and network intensive; the Web UI is a standard CRUD application." },
      { question: "How large are the repositories?", why: "Large repos require delta compression, shallow clones, and specialized Git backend tuning." },
    ],
    inScope: [
      "Git Push and Pull operations over SSH/HTTPS",
      "Distributed storage of Git repositories",
      "Web interface for browsing code and commits",
      "High availability and disaster recovery",
    ],
    outOfScope: [
      "CI/CD pipelines and runners",
      "Issue tracking and project management boards",
      "Detailed GitHub Actions implementation",
    ],
    assumptions: [
      "Read traffic (git pull / clone) heavily outweighs write traffic (git push)",
      "Git is a decentralized system; the server acts as a central remote",
      "Security and access control are paramount",
    ],
  },
  probes: [
    {
      question: "How do you store millions of Git repositories efficiently across a cluster?",
      answer: "You cannot mount a massive NFS drive. We use a specialized Git RPC service (like GitLab's Gitaly or GitHub's Spokes). A routing database maps a repository ID to a specific storage node. Git operations are handled locally on that node via RPC, rather than over a network file system.",
      level: "senior",
    },
    {
      question: "How does GitHub ensure high availability for a repository if a storage node crashes?",
      answer: "Repositories are replicated across multiple storage nodes (e.g., 3 replicas) using a consensus protocol or application-level replication (like Spokes using a transactional coordinator). When a user pushes, the write is replicated to all healthy nodes. If the primary goes down, the router redirects traffic to a replica.",
      level: "staff",
    },
    {
      question: "When a popular open-source project is cloned thousands of times a minute, how do you prevent the storage nodes from melting?",
      answer: "Git clone is CPU intensive because the server dynamically generates a packfile of compressed objects. We cache these packfiles for popular public repos. Additionally, shallow clones and partial clones can be encouraged, and a CDN/Edge proxy can serve the cached packfiles directly.",
      level: "staff",
    },
    {
      question: "How do you handle Pull Requests (Merge Requests) computationally?",
      answer: "When a PR is created, a background worker performs a 'git merge-base' and attempts a trial merge. The result is cached. If there are conflicts, they are surfaced to the user. The merged state is stored in a hidden ref so the diff can be rendered quickly in the UI without recomputing it on every page load.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Standard NFS Mounts",
      description: "App servers execute `git` commands directly against repositories stored on a shared NFS drive.",
      components: ["NFS Server", "Ruby/Go App Servers", "PostgreSQL for Metadata"],
      trigger: "NFS becomes a massive I/O bottleneck and single point of failure.",
    },
    {
      phase: "Phase 2: RPC Storage Tier",
      description: "Eliminate NFS. Create a dedicated storage tier where nodes manage local disk repositories and expose Git operations via gRPC.",
      components: ["Gitaly / Spokes (RPC Service)", "Routing Database", "Local NVMe storage"],
      trigger: "Need for high availability; a single node crash takes down thousands of repos.",
    },
    {
      phase: "Phase 3: Replication & Global Edge",
      description: "Implement 3-way replication for all repositories, and deploy edge nodes to cache packfiles for global users.",
      components: ["Three-way Replication Coordinator", "Edge Packfile Cache", "Kafka for webhooks/events"],
      trigger: "Global latency is too high; enterprise users require strict disaster recovery guarantees.",
    },
  ],
  operational: {
    slos: [
      { metric: "Web UI Latency", target: "99% < 300ms", rationale: "Developers expect instantaneous browsing of code." },
      { metric: "Git Push Success Rate", target: "99.99%", rationale: "Failing a push disrupts developer workflows and CI/CD triggers." },
      { metric: "Repository Durability", target: "99.999999999%", rationale: "Losing source code is an existential failure for a hosting platform." },
    ],
    incidents: [
      {
        scenario: "DDoS attack via massive repository clones",
        detection: "Network egress spikes; CPU on storage nodes hits 100% generating packfiles.",
        mitigation: "Rate limit by IP or user. Enable packfile caching. Serve a static 429 Too Many Requests response at the HAProxy layer.",
      },
      {
        scenario: "Split Brain in Storage Replication",
        detection: "Users see inconsistent commit histories depending on which replica serves their read.",
        mitigation: "The replication coordinator must strictly enforce quorum (e.g., 2 out of 3 writes must succeed). Use strong leader election per repository to resolve write conflicts.",
      },
      {
        scenario: "Database Migration locks a critical table",
        detection: "Web UI becomes completely unresponsive; 502 Bad Gateway errors spike.",
        mitigation: "Kill the blocking migration transaction immediately. All schema changes must use online schema migration tools (like gh-ost) to avoid long table locks.",
      },
    ],
    costDrivers: [
      "Storage costs (Petabytes of Git data, though highly compressed)",
      "Network Egress (Git clones transfer massive amounts of data)",
      "Compute for CI/CD runners (if included in scope)",
    ],
    multiRegion: "Metadata (users, PRs) can be globally distributed, but the Git repository itself usually lives in one primary region with asynchronous replicas in other regions. Writes are always routed to the primary region's storage node.",
  },
};
