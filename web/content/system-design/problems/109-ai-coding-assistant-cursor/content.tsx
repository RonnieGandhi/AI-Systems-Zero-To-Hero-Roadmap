import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, sandboxAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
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

const capacityRows = [
  { metric: "Active developers (DAU)", calculation: "Given", value: "10M" },
  { metric: "Repos indexed (avg per user)", calculation: "Given", value: "3" },
  { metric: "Avg repo size", calculation: "Given", value: "50K files / 500 MB" },
  { metric: "Agent chat requests/sec (peak)", calculation: "10M DAU × 20 req/day ÷ 86400 × 5", value: "~12K req/s" },
  { metric: "Local index chunks per repo", calculation: "500 MB ÷ 2KB chunk", value: "~250K chunks" },
  { metric: "Embedding dimensions", calculation: "Given", value: "1536 floats × 4 B" },
  { metric: "Local index size per repo", calculation: "250K × 6KB (vector+text)", value: "~1.5 GB" },
  { metric: "Cloud LLM tokens/sec (peak)", calculation: "12K req × 8K tokens avg", value: "~96M tokens/s" },
];

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "109-ai-coding-assistant-cursor",
      stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["Cursor","Anthropic","Cognition","OpenAI","GitHub"],
  seniorDepth: {
  "slug": "109-ai-coding-assistant-cursor",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Local IDE extension + cloud LLM. Hot path: hybrid codebase search (BM25 + vectors) → context assembly → streaming diff apply.",
    "arch50": "Shadow workspace linting, Fast Apply fuzzy merge, LSP-injected types, token budget pruning.",
    "arch75": "Contrast with cloud-only agents (Devin): local env access vs sandbox isolation; privacy of local index vs cloud RAG."
  },
  "preamble": {
    "prompt": "Design an AI coding assistant integrated into the IDE (like Cursor or Claude Code). The user stays in the loop: the agent reads local context, streams edits into open files, and validates changes in a shadow workspace before showing diffs.",
    "clarifyingQuestions": [
      {
        "question": "Local extension vs cloud-only autonomous agent?",
        "why": "Cursor runs locally with filesystem/LSP access; Devin-style agents run in MicroVMs — different trust, latency, and context models."
      },
      {
        "question": "How is codebase context selected for the LLM?",
        "why": "A 10K-file repo cannot fit in context — hybrid search + LSP symbol extraction is the core design problem."
      },
      {
        "question": "How are edits applied — full file rewrite or diffs?",
        "why": "SEARCH/REPLACE blocks are fast but fragile; full-file output is reliable but expensive on TTFT and tokens."
      },
      {
        "question": "What runs locally vs in the cloud?",
        "why": "Indexing, fuzzy apply, and shadow compile are local; reasoning LLM is cloud — split affects privacy and offline behavior."
      }
    ],
    "inScope": [
      "Local codebase indexing (embeddings + keyword search)",
      "Context assembly and token budgeting",
      "Streaming diff application (Fast Apply)",
      "Shadow workspace validation (lint/compile before user sees diff)",
      "Human approval for terminal commands"
    ],
    "outOfScope": [
      "Training the foundation coding model",
      "Fully autonomous multi-day cloud sandbox tasks (see Devin-style agents)"
    ],
    "assumptions": [
      "VS Code–class extension or local CLI with repo access",
      "Cloud LLM API (Claude/GPT) for reasoning; local embeddings optional",
      "User reviews every applied diff; terminal commands require explicit approval"
    ]
  },
  "probes": [
    {
      "question": "How does the agent find the right files in a monorepo without sending the whole tree to the LLM?",
      "answer": "Maintain a local index: chunk files by AST boundaries, embed chunks into SQLite/LanceDB, combine BM25 (ripgrep-style keyword) with vector similarity. On each user message, retrieve top-K chunks, then expand via LSP (go-to-definition on symbols in those chunks). Cap injected context at ~80% of model window; drop lowest-relevance chunks first. Re-index on file save using content hash — only changed files re-embed.",
      "level": "senior"
    },
    {
      "question": "Explain Fast Apply — why not have the LLM rewrite the entire file?",
      "answer": "Full-file rewrite for a 1-line fix on a 2K-line file wastes tokens and adds 5–10s TTFT. Prompt for SEARCH/REPLACE or unified-diff hunks; local extension fuzzy-matches SEARCH block (indentation-tolerant) and applies in <100ms. On match failure, fall back to smaller hunks or ask user — never silently apply to wrong lines.",
      "level": "senior"
    },
    {
      "question": "What is a shadow workspace and why does it matter?",
      "answer": "Hidden copy of project (or git worktree) where the agent applies speculative edits and runs tsc/eslint/tests. Compiler errors feed back into a short auto-fix loop (max 3 retries) before the diff appears in the user's editor. User never sees broken syntax from a hallucinated import — trade-off is 2–5s extra latency on complex edits.",
      "level": "staff"
    },
    {
      "question": "Security: the agent wants to run `rm -rf` or curl a malicious URL. What do you do?",
      "answer": "Terminal tool gated on explicit user approval per command (or per session). Optional allowlist for safe commands (npm test, git status). Network from local extension uses user's VPN/corp policy — unlike cloud sandboxes, you cannot hardware-isolate; document that Cursor-style tools are pairing partners, not arbitrary code execution sandboxes. For untrusted automation, route to cloud MicroVM (different product mode).",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as agent adoption grows 10×?",
      "answer": "Cloud LLM token spend and context bloat — 10× requests with undisciplined full-repo context can 50× token cost. Fix: hybrid BM25+vector retrieval cap at 80% window, LSP expansion only on retrieved symbols, model routing (Haiku for search, Opus for refactor). Local index freshness: alert when embed lag > 30s after save.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Inline completions",
      "description": "Ghost-text completions from cloud LLM with minimal context (current file + imports). No repo index.",
      "components": ["Extension", "Cloud LLM API", "Local tokenizer"],
      "trigger": "Users need multi-file edits and 'fix this bug' across the repo"
    },
    {
      "phase": "Phase 2 — Local index + chat agent",
      "description": "Hybrid retrieval, LSP-augmented prompts, SEARCH/REPLACE apply, user-in-the-loop chat panel.",
      "components": ["Local vector index", "BM25", "LSP bridge", "Diff applier"],
      "trigger": "Hallucinated APIs on large repos; need shadow validation"
    },
    {
      "phase": "Phase 3 — Shadow workspace + rules",
      "description": "Speculative compile/lint, project rules (.cursorrules), multi-model routing (fast model for search, strong model for refactor).",
      "components": ["Shadow worktree", "Auto-fix loop", "Rules engine", "Model router"],
      "trigger": "Enterprise asks for audit logs and optional cloud-only mode for sensitive repos"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Fast Apply latency p99",
        "target": "< 100ms",
        "rationale": "Edits must feel native to the editor"
      },
      {
        "metric": "Index freshness",
        "target": "< 5s after save",
        "rationale": "Stale index → wrong file in context"
      },
      {
        "metric": "LLM streaming time-to-first-token",
        "target": "< 2s p95",
        "rationale": "Chat UX breaks if the agent feels frozen"
      }
    ],
    "incidents": [
      {
        "scenario": "Fuzzy apply patches wrong file region",
        "detection": "User reports corrupted file; SEARCH block matched wrong occurrence",
        "mitigation": "Require unique SEARCH context (3+ lines); undo stack; dry-run preview mode"
      },
      {
        "scenario": "Index includes secrets from .env committed by mistake",
        "detection": "Secret scanner alert; user reports API key in cloud prompt logs",
        "mitigation": "Hard exclude .env*; pre-flight secret strip before LLM call; local-only embedding option"
      },
      {
        "scenario": "Shadow workspace disk exhaustion",
        "detection": "node_modules copied to shadow path fills disk",
        "mitigation": "Symlink node_modules; copy-on-write worktree; cap shadow size"
      }
    ],
    "costDrivers": [
      "Cloud LLM tokens (context size × conversation length)",
      "Embedding API for initial index (one-time per repo)",
      "Optional cloud sync of rules/team prompts"
    ],
    "multiRegion": "Extension is local-first; LLM calls route to nearest API region. Team features (shared rules) replicate via control plane; codebase index stays on device unless enterprise cloud index opted in."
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
        <>
          <p>Start by asking your interviewer whether this is a local IDE extension with filesystem access or a cloud-only autonomous agent — Cursor-style tools run locally; Devin-style agents run in MicroVMs. Confirm codebase indexing scope, edit application latency, and whether cloud LLM calls are in scope.</p>
          <ul>
          <li><strong>IDE Integration</strong>: The agent operates directly within the user's local IDE (e.g., VSCode extension) or local terminal.</li>
          <li><strong>Codebase Context</strong>: The agent can automatically find and index relevant local files across a massive repository without manual user uploading.</li>
          <li><strong>Fast Apply / Inline Editing</strong>: The agent generates code and instantly applies the diffs directly to the user's open files for review.</li>
          <li><strong>Human-in-the-Loop (HitL)</strong>: The user actively guides the agent, reviews diffs, and can seamlessly take over typing at any time.</li>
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
          <p>Your interviewer will stress-test context window efficiency on a 10K-file monorepo and whether Fast Apply stays under 100 ms. They will also probe the security model for terminal commands — local extensions are pairing partners, not hardware-isolated sandboxes.</p>
          <ul>
          <li><strong>Low Latency (Fast Apply)</strong>: Applying a 500-line diff must feel instantaneous (&lt; 100ms) so as not to break the developer's flow.</li>
          <li><strong>Context Window Efficiency</strong>: Intelligently selecting which files to send to the LLM to avoid blowing out context limits or racking up massive API bills.</li>
          <li><strong>Local Execution Safety</strong>: Executing compilation or linting checks in a safe, non-destructive background process (Shadow Workspace).</li>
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
          <p>Cloud LLM token cost dominates at scale — model routing (fast model for retrieval planning, strong model for refactor) and an 80% context-window cap are how you keep spend from scaling linearly with adoption.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Indexing is embarrassingly parallel per repo but bounded by local disk and embedding API rate limits.
            Initial index of a 500 MB repo (~250K chunks) takes 5–15 min background; incremental re-embed on save is &lt; 1s per file.
            Cloud cost dominates: 12K agent requests/sec × 8K tokens ≈ 96M tokens/sec — model routing (fast model for retrieval planning, strong model for refactor) cuts spend 40–60%.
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
            Unlike cloud-only autonomous agents that run in isolated MicroVMs, IDE copilots sit inside the
            developer&apos;s environment with direct filesystem, LSP, and terminal access. The local extension owns
            context retrieval and diff application; the cloud LLM owns reasoning. That split keeps Fast Apply under
            100ms while still leveraging frontier models for multi-file refactors.
          </p>
          <p>
            A 10K-file monorepo cannot fit in any context window — hybrid BM25 + vector search, LSP symbol
            expansion, and shadow-workspace validation form the core design. The user reviews every diff and
            approves terminal commands explicitly, keeping the agent a pairing partner rather than arbitrary code execution.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Contrast local IDE agent (Cursor) vs cloud sandbox agent (Devin) in the first two minutes. The core design problem is context retrieval on a 10K-file repo — hybrid BM25 + vector search, not sending the whole tree to the cloud LLM.</p>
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
            The agent loop runs locally: parse intent → retrieve relevant chunks → augment with LSP types → stream
            SEARCH/REPLACE diffs → validate in shadow workspace before surfacing to the editor. Token budgeting
            and model routing (fast model for retrieval planning, strong model for refactors) are what keep cloud
            cost from scaling linearly with adoption.
          </p>
          <section>
            <p>The agent loop is human-in-the-loop — speculative execution in a shadow workspace validates edits before the user sees them in the editor.</p>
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
            <p>A 10K-file repository cannot fit in any context window — local hybrid BM25 + vector indexing with LSP symbol expansion is the core retrieval problem.</p>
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
            <p>Shadow workspaces let the agent run tsc/eslint on speculative edits and auto-fix compiler errors before surfacing diffs — the user never sees broken syntax from a hallucinated import.</p>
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
            <p>Fast Apply uses SEARCH/REPLACE blocks with fuzzy matching locally in under 100 ms — never ask the LLM to rewrite an entire 1,000-line file for a one-line fix.</p>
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
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>The local orchestrator injects available tools into the system prompt before calling the cloud LLM — show tool definitions and the streaming diff format as one cohesive agent contract.</p>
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
      title: "Data Model",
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
      title: "Fault Tolerance",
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
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>local IDE agent (Cursor) vs cloud sandbox agent… (5 min)</li>
                <li>Context problem: hybrid BM25 + vector index locally;… (6 min)</li>
                <li>Fast Apply: SEARCH/REPLACE fuzzy match locally in… (5 min)</li>
                <li>Shadow workspace: speculative compile/lint in git… (5 min)</li>
                <li>Terminal commands require explicit human approval (4 min)</li>
              </ul>
            </li>
              <li>Contrast local IDE agent (Cursor) vs cloud sandbox agent (Devin): local has perfect env access, cloud has hardware isolation.</li>
              <li>Context problem: hybrid BM25 + vector index locally; expand via LSP go-to-definition; cap at ~80% of model window.</li>
              <li>Fast Apply: SEARCH/REPLACE fuzzy match locally in &lt;100ms — never full-file rewrite for small fixes.</li>
              <li>Shadow workspace: speculative compile/lint in git worktree before user sees diff.</li>
              <li>Terminal commands require explicit human approval — local extension is not a sandbox.</li>
              <li>Index incrementally on file save (content hash); respect .gitignore/.cursorignore.</li>
              <li>Common pitfall: sending entire monorepo to cloud LLM — cost and latency explode; retrieval is the core design problem.</li>
              <li>For fully autonomous cloud sandbox agents, see <strong>#114</strong>.</li>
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
