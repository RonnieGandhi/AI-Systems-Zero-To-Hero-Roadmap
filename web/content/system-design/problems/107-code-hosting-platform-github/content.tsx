import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, gitObjectAscii, storageLayerAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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

const commonApiErrors = buildApiErrorsForProblem("107-github");

export const content: ProblemContent = {
  slug: "107-code-hosting-platform-github",
  category: "infrastructure",
  difficulty: "hard",
  stars: 5,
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
            GitHub separates its Web/API tier (which handles UI, PRs, Issues, and DB metadata) from its Git Storage Tier (which handles the raw binary Git protocols).
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <h3>1. Understanding Git Internals</h3>
            <p>Git is a content-addressable file system. Every piece of data is hashed (SHA-1) and stored as an object.</p>
            <AsciiDiagram diagram={gitObjectAscii} />
            <ul>
              <li><strong>Blob</strong>: The raw contents of a file.</li>
              <li><strong>Tree</strong>: A directory listing (maps filenames to Blob SHAs or other Tree SHAs).</li>
              <li><strong>Commit</strong>: Metadata (author, message, parent commit SHA) and a pointer to the root Tree SHA.</li>
              <li><strong>Ref</strong>: A human-readable pointer (e.g., <code>refs/heads/main</code>) pointing to a Commit SHA.</li>
            </ul>
          </section>

          <section>
            <h3>2. The Storage Layer Evolution (NFS vs RPC) ⭐</h3>
            <p>
              Originally, GitHub and GitLab stored repositories on massive Network File Systems (NFS). 
              Web workers would mount the NFS drive and run Git commands locally. 
              <strong>Problem:</strong> Git performs thousands of tiny random disk reads to traverse objects. Doing this over a network (NFS) causes extreme latency.
            </p>
            <p>
              <strong>The Solution (Gitaly / DGit):</strong> 
              Move the Git binary <em>to</em> the storage node. Instead of mounting a disk over the network, the Web Worker makes a single gRPC call to the Storage Node (e.g., <code>GetCommitHistory()</code>). The Storage Node runs Git on its local SSD and returns the aggregated result.
            </p>
            <AsciiDiagram diagram={storageLayerAscii} />
          </section>

          <section>
            <h3>3. Routing and Sharding</h3>
            <p>
              When a request comes in for <code>torvalds/linux.git</code>, the <strong>Git Router</strong> looks up the repository in a routing database (Redis or PostgreSQL). 
              It finds that <code>linux.git</code> lives on <code>Storage Node 402</code> and proxies the TCP connection there.
            </p>
          </section>

          <section>
            <h3>4. Forking (Deduplication)</h3>
            <p>
              If 10,000 users fork an open-source repository, duplicating the 1 GB repository 10,000 times wastes 10 TB of disk space.
            </p>
            <ul>
              <li><strong>Git Alternates / Object Pools</strong>: The forks do not copy the Git objects. They simply reference an "Object Pool" belonging to the upstream repository.</li>
              <li>Only new commits pushed uniquely to the fork consume extra storage.</li>
              <li>This makes forking instantaneous and incredibly storage-efficient.</li>
            </ul>
          </section>

          <section>
            <h3>5. Pull Requests and Diffing</h3>
            <p>
              To render a Pull Request, the system needs to compare two commits.
              Because the upstream repo and the fork share the same Object Pool, the Storage Node can simply run a local <code>git diff SHA1 SHA2</code>.
              The output is cached in Redis so subsequent viewers of the PR don't re-trigger the CPU-heavy diff calculation.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "Git Protocol Walkthrough",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Git Clone (Read)</h3>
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
              Git <strong>must</strong> be strongly consistent. If a user pushes a commit and immediately clones the repo from a different machine, the new commit <em>must</em> be there. 
              Therefore, GitHub cannot use eventual consistency for repository storage. They use distributed transactions (e.g., three-phase commit or Raft) across the 3 replicas before returning a "Success" to the <code>git push</code> command.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
