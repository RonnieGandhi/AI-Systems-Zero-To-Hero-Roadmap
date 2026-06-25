import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, sandboxAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const agentPrompt = `System: You are an AI Coding Assistant.
You have access to the following local tools:
1. read_file(path, start_line, end_line)
2. search_codebase(query) // Uses local Vector DB
3. get_lsp_references(symbol) // Uses local Language Server
4. run_terminal_command(cmd) // Requires human approval

User Request: Fix the CORS bug in the API Gateway.`;

const fastApplyDiff = `// The agent streams this unified diff format back.
// The local Fast Apply algorithm fuzzily matches the SEARCH block and replaces it.

<<<<
// src/gateway.ts
app.use(cors({ origin: 'localhost' }));
====
// src/gateway.ts
app.use(cors({ origin: process.env.ALLOWED_ORIGINS || '*' }));
>>>>`;

const localIndexSchema = `// Local SQLite / Vector DB Schema

CREATE TABLE file_chunks (
    id TEXT PRIMARY KEY,
    file_path TEXT NOT NULL,
    chunk_index INTEGER,
    content TEXT NOT NULL,
    embedding BLOB, -- 1536-dimensional float array
    last_modified TIMESTAMP
);

// When a file is saved, the IDE extension hashes it. 
// If changed, it asynchronously re-chunks the AST and updates this local DB.`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "109-ai-coding-assistant-cursor",
      stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["Cursor","Anthropic","Cognition","OpenAI","GitHub"],
  seniorDepth: {
  "slug": "109-autonomous-coding-agent-devin",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Focus on the execution loop: observe, plan, act. How is the environment sandboxed?",
    "arch75": "Staff angles: Handling agent state persistence, state machine recovery, and secure multi-tenant execution."
  },
  "preamble": {
    "prompt": "Design an Autonomous Coding Agent (like Devin or SWE-agent).",
    "clarifyingQuestions": [
      {
        "question": "What actions can the agent take?",
        "why": "Read/write files, run shell commands, browse the web? Each capability expands the attack surface and orchestration complexity."
      },
      {
        "question": "How long can a single task run?",
        "why": "Long-running tasks (e.g., days) require robust state persistence so the agent can be suspended and resumed."
      },
      {
        "question": "Are we building a single-user tool or a multi-tenant SaaS?",
        "why": "Multi-tenant SaaS requires strict network and compute isolation between agent environments."
      }
    ],
    "inScope": [
      "Agent orchestration loop (ReAct pattern)",
      "Secure, stateful execution environments (Sandboxing)",
      "Context and memory management for the LLM",
      "Real-time streaming of agent actions to the frontend"
    ],
    "outOfScope": [
      "Training the foundational coding LLM",
      "IDE UI implementation details"
    ],
    "assumptions": [
      "We rely on a powerful LLM (like GPT-4 or Claude 3.5 Sonnet) for reasoning",
      "The agent requires access to the internet to read docs and fetch packages",
      "Code execution must be completely isolated from the host system"
    ]
  },
  "probes": [
    {
      "question": "An agent needs to run arbitrary shell commands. How do you secure this?",
      "answer": "We provision an isolated sandbox per session. We cannot use standard Docker if we allow the agent to use `sudo` or run complex networking. We use hardware-virtualized MicroVMs (like Firecracker) or secure containers (gVisor). We must also restrict network egress to prevent the agent from participating in DDoS attacks or cryptocurrency mining.",
      "level": "senior"
    },
    {
      "question": "How do you handle the massive context window bloat as the agent reads thousands of lines of code and shell output?",
      "answer": "We must implement aggressive context management. We maintain a 'scratchpad' of the agent's current plan. For shell output, we truncate long outputs (e.g., keeping only the first and last 50 lines). For codebase exploration, we provide tools to search and summarize (like `grep` or an AST parser) rather than dumping whole files into the prompt.",
      "level": "staff"
    },
    {
      "question": "If a user closes their browser and returns 2 hours later, how does the system recover the agent's exact state?",
      "answer": "The agent's state is modeled as an event-sourced state machine. Every action (tool call, LLM thought, shell execution) is appended to a database (like PostgreSQL). The sandbox environment (the MicroVM) can be snapshotted to disk (using Firecracker snapshots) and resumed instantly when the user reconnects.",
      "level": "staff"
    },
    {
      "question": "How do you stream the agent's thought process and terminal output to the user in real-time?",
      "answer": "We use WebSockets or Server-Sent Events. As the LLM streams its response, the orchestrator parses the tokens. If it detects a 'thought', it streams it to the UI. If it detects a tool call, it executes it and streams the stdout/stderr from the sandbox back through the WebSocket.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: Local CLI Tool",
      "description": "A Python script running locally on the user's machine, executing commands directly in their shell.",
      "components": [
        "OpenAI API",
        "Subprocess execution",
        "Local file system"
      ],
      "trigger": "Requires moving to the cloud for SaaS monetization; local execution is too dangerous."
    },
    {
      "phase": "Phase 2: Cloud Sandbox SaaS",
      "description": "Agents run in isolated Docker containers in the cloud. Context is managed in memory.",
      "components": [
        "Docker containers",
        "Node.js Orchestrator",
        "WebSockets for UI"
      ],
      "trigger": "Docker is not secure enough for untrusted code; memory context limits hit quickly."
    },
    {
      "phase": "Phase 3: Persistent MicroVMs & Advanced Memory",
      "description": "Hardware-isolated MicroVMs that can be paused/resumed. Vector databases for semantic codebase search.",
      "components": [
        "Firecracker MicroVMs",
        "Event-sourced State DB",
        "Vector DB (Pinecone/Milvus)"
      ],
      "trigger": "Need for long-running, multi-day autonomous tasks safely."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Sandbox Startup Time",
        "target": "99% < 2s",
        "rationale": "Users expect immediate agent initialization."
      },
      {
        "metric": "Action to UI Latency",
        "target": "99% < 500ms",
        "rationale": "The UI must feel responsive as the agent types in the terminal."
      },
      {
        "metric": "Agent Orchestration Uptime",
        "target": "99.9%",
        "rationale": "Agents running long tasks must not be interrupted by control plane outages."
      }
    ],
    "incidents": [
      {
        "scenario": "Agent gets stuck in an infinite loop",
        "detection": "High API cost alerts; agent executes the exact same command 10 times in a row.",
        "mitigation": "Implement orchestrator-level loop detection. If a repeated failure pattern is detected, pause the agent and ask the human user for intervention."
      },
      {
        "scenario": "Malicious user attempts to mine Bitcoin",
        "detection": "CPU usage inside the sandbox hits 100% for extended periods; network egress connects to known mining pools.",
        "mitigation": "Strict CPU quotas via cgroups. Network egress filtering via eBPF or NAT gateways to block mining pool IPs."
      },
      {
        "scenario": "Context window limit exceeded",
        "detection": "LLM API returns 400 Bad Request due to token limits.",
        "mitigation": "Automatically trigger a summarization step to compress the history, drop the oldest terminal logs, and retry."
      }
    ],
    "costDrivers": [
      "LLM API Token costs (Agents burn through millions of tokens rapidly)",
      "Compute infrastructure for running isolated sandboxes",
      "State storage for lengthy event histories"
    ],
    "multiRegion": "Agent execution is easily sharded. Route users to the regional cluster where their codebase/sandbox resides. Since agents are independent state machines, cross-region replication is not strictly necessary for active execution."
  }
} as any,
  title: "Design an AI Coding Assistant (Cursor / Claude Code)",
  order: 109,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>IDE Integration</strong>: The agent operates directly within the user's local IDE (e.g., VSCode extension) or local terminal.</li>
          <li><strong>Codebase Context</strong>: The agent can automatically find and index relevant local files across a massive repository without manual user uploading.</li>
          <li><strong>Fast Apply / Inline Editing</strong>: The agent generates code and instantly applies the diffs directly to the user's open files for review.</li>
          <li><strong>Human-in-the-Loop (HitL)</strong>: The user actively guides the agent, reviews diffs, and can seamlessly take over typing at any time.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency (Fast Apply)</strong>: Applying a 500-line diff must feel instantaneous (&lt; 100ms) so as not to break the developer's flow.</li>
          <li><strong>Context Window Efficiency</strong>: Intelligently selecting which files to send to the LLM to avoid blowing out context limits or racking up massive API bills.</li>
          <li><strong>Local Execution Safety</strong>: Executing compilation or linting checks in a safe, non-destructive background process (Shadow Workspace).</li>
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
            Unlike purely autonomous cloud agents that run in isolated Firecracker VMs (like Devin), Copilots like Cursor and Claude Code run as local binaries or IDE extensions. They have direct access to the user's filesystem, Language Server (LSP), and terminal, acting as a highly integrated pairing partner.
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
            <h3>1. Human-in-the-Loop (HitL) Copilot Flow</h3>
            <p>
              Instead of a pure autonomous ReAct loop, modern IDE agents use a guided flow. They use speculative execution to test code in the background before presenting it to the user.
            </p>
            <AsciiDiagram diagram={reactLoopAscii} />
            <p>
              The Orchestrator runs locally. It parses the user's request, uses local tools (LSP, ripgrep) to gather context, and sends a highly optimized prompt to the cloud LLM.
            </p>
            <CodeBlock language="text" code={agentPrompt} />
          </section>

          <section>
            <h3>2. Local Codebase Context Indexing ⭐</h3>
            <p>
              An LLM cannot see a 10,000-file repository. The agent must build an incredibly fast local index of the codebase.
            </p>
            <AsciiDiagram diagram={sandboxAscii} />
            <ul>
              <li><strong>Local Vector DB</strong>: Upon opening a project, the extension uses a fast local embedding model (or a batch cloud API) to vectorize all files and store them in a local SQLite/LanceDB instance.</li>
              <li><strong>BM25 + Vector Hybrid Search</strong>: When a user asks "Fix the auth bug", the agent performs a hybrid search locally to find the top 5 most relevant files to inject into the LLM context window.</li>
              <li><strong>LSP Integration</strong>: Before sending, the agent queries the local <code>tsserver</code> (Language Server) to find exact type definitions and interface signatures used in those 5 files, drastically reducing LLM hallucinations.</li>
            </ul>
          </section>

          <section>
            <h3>3. Shadow Workspaces & Predictive Compilation</h3>
            <p>
              How does the agent know if its generated code actually works before showing it to you? 
            </p>
            <ul>
              <li>The agent maintains a <strong>Shadow Workspace</strong>: a hidden, synchronized copy of the project in a temporary directory.</li>
              <li>As the LLM streams the code, the agent applies it to the Shadow Workspace and runs the local compiler/linter (e.g., <code>tsc --noEmit</code>) in the background.</li>
              <li>If the compiler throws an error, the agent intercepts it, auto-prompts the LLM with the error, and fixes it before ever rendering the final diff to the user's actual editor.</li>
            </ul>
          </section>

          <section>
            <h3>4. Fast Apply (Diff Application Algorithm)</h3>
            <p>
              LLMs output text sequentially. If an LLM needs to change 1 line in a 1,000-line file, making it rewrite the entire 1,000 lines is slow and expensive.
            </p>
            <ul>
              <li><strong>Unified Diff Format</strong>: The LLM is prompted to output standard Git-style diffs or specific SEARCH/REPLACE blocks.</li>
              <li><strong>Fuzzy Matching</strong>: Because LLMs often make slight indentation mistakes in their SEARCH blocks, the local IDE extension uses algorithms (like Myers Diff or Hunt-Szymanski) with fuzzy heuristic matching to cleanly merge the LLM's intent into the actual local file.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design (Agent Interfaces)",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Agent System Prompt</h3>
            <p>The local orchestrator injects available tools into the system prompt before calling the cloud LLM.</p>
            <CodeBlock language="text" code={agentPrompt} />
          </section>
          <section>
            <h3>Fast Apply Diff Streaming</h3>
            <p>The LLM streams back a SEARCH/REPLACE block. The local extension applies this live to the editor.</p>
            <CodeBlock language="javascript" code={fastApplyDiff} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model (Local Code Index)",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The agent must maintain a local vector database to quickly retrieve context without sending the entire repository to the cloud.</p>
          <CodeBlock language="sql" code={localIndexSchema} />
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance & Recovery",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              { "Failure Case": "LLM Hallucinates a Diff Block", "System Solution Design": "The Fast Apply fuzzy matcher fails to find the target code in the local file. The agent immediately halts application and asks the user to manually apply or retry." },
              { "Failure Case": "Infinite Auto-Fix Loop", "System Solution Design": "If the Shadow Workspace compiler keeps failing, the agent enforces a strict 'Max Retries' limit (e.g., 3 tries) before giving up and showing the broken code to the user with the compiler error attached." },
              { "Failure Case": "Context Window Overflow", "System Solution Design": "The local orchestrator dynamically tracks token counts using a tokenizer (like tiktoken). If the gathered context exceeds the LLM limit, it aggressively prunes the least-relevant files or uses a Tree-Sitter AST to drop function bodies and keep only signatures." },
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
            <h3>Local Execution vs Cloud Sandbox</h3>
            <p>
              Fully autonomous cloud agents (Devin) run in secure Firecracker VMs. This allows them to run destructive bash commands safely without wrecking the user's machine, but limits their access to the user's uncommitted local state, active dev servers, and private VPNs. Cursor/Claude Code run locally: they have perfect access to the user's exact environment, but running arbitrary LLM-generated bash scripts locally carries a massive security risk, necessitating strict "Human-in-the-Loop" approval for terminal commands.
            </p>
          </section>
          <section>
            <h3>Diff Output vs Full File Output</h3>
            <p>
              Asking the LLM to output full files reduces complex diff-matching bugs but vastly increases Time-To-First-Token (TTFT) and token costs. Asking the LLM to output SEARCH/REPLACE blocks is incredibly fast and cheap, but highly fragile if the LLM hallucinates the SEARCH block or misinterprets indentation.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
