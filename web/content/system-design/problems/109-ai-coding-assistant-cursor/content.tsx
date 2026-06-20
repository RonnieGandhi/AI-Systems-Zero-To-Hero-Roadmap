import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, sandboxAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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

const commonApiErrors = buildApiErrorsForProblem("109-coding-agent");

export const content: ProblemContent = {
  slug: "109-ai-coding-assistant-cursor",
  category: "ai-applied-systems",
  difficulty: "hard",
  stars: 5,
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
