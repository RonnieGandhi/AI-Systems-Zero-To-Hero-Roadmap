import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, sandboxAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const agentPrompt = `System: You are an autonomous software engineering agent. 
You will be given a task. To solve it, you have access to the following tools:
1. bash(command): Run a bash command.
2. python(script): Run a python script.
3. edit_file(path, content): Replace a file's content.
4. view_file(path, start_line, end_line): View file contents.
5. submit(): Call this when the task is complete.

Use the following format strictly:
THOUGHT: <your reasoning>
ACTION: <tool_name>
ARGS: <json payload>

User: Fix the syntax error causing the CI build to fail in src/index.ts.`;

const commonApiErrors = buildApiErrorsForProblem("109-coding-agent");

export const content: ProblemContent = {
  slug: "109-autonomous-coding-agent-devin",
  category: "ai-systems",
  difficulty: "hard",
  stars: 5,
  title: "Design an Autonomous Coding Agent (Devin / SWE-agent)",
  order: 109,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Autonomous Execution</strong>: The agent can receive a high-level task (e.g., "Fix issue #42") and independently navigate a codebase to solve it.</li>
          <li><strong>Environment Interaction</strong>: The agent can read/write files, run shell commands, execute tests, and browse the web.</li>
          <li><strong>Tool Use</strong>: The agent can leverage a Language Server Protocol (LSP) for semantic search, type-checking, and finding references.</li>
          <li><strong>User Intervention</strong>: The user can monitor the agent's progress in real-time, pause it, and inject feedback.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Strict Isolation (Security)</strong>: Untrusted LLM-generated code must be executed in a secure, ephemeral sandbox.</li>
          <li><strong>Context Management</strong>: The agent must manage its context window effectively over long horizons (hundreds of steps) without "forgetting" crucial details.</li>
          <li><strong>Determinism & Resilience</strong>: The agent orchestration system must be able to recover from LLM hallucination, tool execution failures, or API timeouts.</li>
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
            An autonomous coding agent is built around an Orchestrator that manages a continuous ReAct (Reason + Act) loop, bridging an LLM provider and a secure Tool Execution Sandbox.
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
            <h3>1. The ReAct Loop (Reasoning Engine)</h3>
            <p>
              LLMs generate text, but agents <em>act</em>. This is achieved by prompting the LLM to output a specific format comprising a <code>THOUGHT</code> and an <code>ACTION</code>.
            </p>
            <AsciiDiagram diagram={reactLoopAscii} />
            <p>
              The Orchestrator parses the LLM's text stream. When it detects a tool call, it suspends generation, executes the requested tool in the sandbox, appends the output to the conversation history, and prompts the LLM again.
            </p>
            <CodeBlock language="text" code={agentPrompt} />
          </section>

          <section>
            <h3>2. The Tool Execution Sandbox ⭐</h3>
            <p>
              The agent needs a place to run <code>npm run test</code> or <code>grep</code>. Giving an LLM direct access to a host machine is a massive security risk.
            </p>
            <AsciiDiagram diagram={sandboxAscii} />
            <ul>
              <li><strong>Ephemeral Kubernetes Pods</strong>: Easiest to orchestrate. Provide a filesystem, networking, and a bash shell accessible via a WebSocket/exec API.</li>
              <li><strong>MicroVMs (Firecracker)</strong>: Stronger security boundary. Used by production systems to prevent container escape exploits.</li>
              <li><strong>Stateful Lifecycle</strong>: The sandbox must remain alive for the duration of the agent session so environment variables and file changes persist across steps.</li>
            </ul>
          </section>

          <section>
            <h3>3. Managing Long-Horizon Context</h3>
            <p>
              If an agent runs 100 bash commands, the console output will easily exceed a 128K context window. Strategies to handle this:
            </p>
            <ul>
              <li><strong>Truncation</strong>: Cap the output of shell commands (e.g., <code>head -n 500</code>) to prevent massive log dumps.</li>
              <li><strong>Summarization</strong>: Periodically use a smaller, cheaper LLM to summarize the early steps of the trajectory and compress the history.</li>
              <li><strong>Agentic Memory</strong>: Give the agent a "Notepad" tool where it can explicitly write down facts it wants to remember, and hide the raw shell logs from the main context.</li>
            </ul>
          </section>

          <section>
            <h3>4. Abstract Syntax Tree (AST) & LSP Integration</h3>
            <p>
              Relying purely on <code>grep</code> is inefficient. High-end coding agents provide an LSP-backed toolset.
            </p>
            <ul>
              <li>The sandbox runs a headless LSP server (e.g., <code>tsserver</code> or <code>pyright</code>).</li>
              <li>The agent is given tools like <code>find_references("UserController")</code> or <code>get_type_definition("User")</code>.</li>
              <li>This dramatically reduces hallucinations because the agent can ask the compiler for exact codebase structure rather than blindly reading text files.</li>
            </ul>
          </section>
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
              { "Failure Case": "LLM Hallucinates a Tool Name", "System Solution Design": "The Orchestrator catches the error, generates a system message ('Tool XYZ does not exist. Available tools are...'), and feeds it back to the LLM to retry." },
              { "Failure Case": "Infinite Loop", "System Solution Design": "The Orchestrator enforces a strict 'Max Steps' limit (e.g., 50 steps) per session. If the agent gets stuck retrying the same failed command, it pauses and alerts the user." },
              { "Failure Case": "Sandbox Crash / OOM", "System Solution Design": "Because the Git repository is the source of truth, the Orchestrator can spin up a new Sandbox VM, restore the Git state (stashed changes), and resume the loop." },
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
            <h3>JSON Parsing vs Native Tool Calling</h3>
            <p>
              Early agents asked LLMs to output JSON blocks, which often failed due to trailing commas or escaping issues. Modern architectures rely on native LLM Provider Tool Calling APIs (like OpenAI's Function Calling), which fine-tune the model to output perfect schema-validated JSON internally, pushing the serialization complexity to the API layer.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
