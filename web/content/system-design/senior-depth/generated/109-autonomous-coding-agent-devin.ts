import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "109-autonomous-coding-agent-devin",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on the execution loop: observe, plan, act. How is the environment sandboxed?",
      "arch75": "Staff angles: Handling agent state persistence, state machine recovery, and secure multi-tenant execution."
  },
  preamble: {
    prompt: "Design an Autonomous Coding Agent (like Devin or SWE-agent).",
    clarifyingQuestions: [
      { question: "What actions can the agent take?", why: "Read/write files, run shell commands, browse the web? Each capability expands the attack surface and orchestration complexity." },
      { question: "How long can a single task run?", why: "Long-running tasks (e.g., days) require robust state persistence so the agent can be suspended and resumed." },
      { question: "Are we building a single-user tool or a multi-tenant SaaS?", why: "Multi-tenant SaaS requires strict network and compute isolation between agent environments." },
    ],
    inScope: [
      "Agent orchestration loop (ReAct pattern)",
      "Secure, stateful execution environments (Sandboxing)",
      "Context and memory management for the LLM",
      "Real-time streaming of agent actions to the frontend",
    ],
    outOfScope: [
      "Training the foundational coding LLM",
      "IDE UI implementation details",
    ],
    assumptions: [
      "We rely on a powerful LLM (like GPT-4 or Claude 3.5 Sonnet) for reasoning",
      "The agent requires access to the internet to read docs and fetch packages",
      "Code execution must be completely isolated from the host system",
    ],
  },
  probes: [
    {
      question: "An agent needs to run arbitrary shell commands. How do you secure this?",
      answer: "We provision an isolated sandbox per session. We cannot use standard Docker if we allow the agent to use `sudo` or run complex networking. We use hardware-virtualized MicroVMs (like Firecracker) or secure containers (gVisor). We must also restrict network egress to prevent the agent from participating in DDoS attacks or cryptocurrency mining.",
      level: "senior",
    },
    {
      question: "How do you handle the massive context window bloat as the agent reads thousands of lines of code and shell output?",
      answer: "We must implement aggressive context management. We maintain a 'scratchpad' of the agent's current plan. For shell output, we truncate long outputs (e.g., keeping only the first and last 50 lines). For codebase exploration, we provide tools to search and summarize (like `grep` or an AST parser) rather than dumping whole files into the prompt.",
      level: "staff",
    },
    {
      question: "If a user closes their browser and returns 2 hours later, how does the system recover the agent's exact state?",
      answer: "The agent's state is modeled as an event-sourced state machine. Every action (tool call, LLM thought, shell execution) is appended to a database (like PostgreSQL). The sandbox environment (the MicroVM) can be snapshotted to disk (using Firecracker snapshots) and resumed instantly when the user reconnects.",
      level: "staff",
    },
    {
      question: "How do you stream the agent's thought process and terminal output to the user in real-time?",
      answer: "We use WebSockets or Server-Sent Events. As the LLM streams its response, the orchestrator parses the tokens. If it detects a 'thought', it streams it to the UI. If it detects a tool call, it executes it and streams the stdout/stderr from the sandbox back through the WebSocket.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Local CLI Tool",
      description: "A Python script running locally on the user's machine, executing commands directly in their shell.",
      components: ["OpenAI API", "Subprocess execution", "Local file system"],
      trigger: "Requires moving to the cloud for SaaS monetization; local execution is too dangerous.",
    },
    {
      phase: "Phase 2: Cloud Sandbox SaaS",
      description: "Agents run in isolated Docker containers in the cloud. Context is managed in memory.",
      components: ["Docker containers", "Node.js Orchestrator", "WebSockets for UI"],
      trigger: "Docker is not secure enough for untrusted code; memory context limits hit quickly.",
    },
    {
      phase: "Phase 3: Persistent MicroVMs & Advanced Memory",
      description: "Hardware-isolated MicroVMs that can be paused/resumed. Vector databases for semantic codebase search.",
      components: ["Firecracker MicroVMs", "Event-sourced State DB", "Vector DB (Pinecone/Milvus)"],
      trigger: "Need for long-running, multi-day autonomous tasks safely.",
    },
  ],
  operational: {
    slos: [
            { metric: "Sandbox Startup Time", target: "99% < 2s", rationale: "Users expect immediate agent initialization." },
      { metric: "Action to UI Latency", target: "99% < 500ms", rationale: "The UI must feel responsive as the agent types in the terminal." },
      { metric: "Agent Orchestration Uptime", target: "99.9%", rationale: "Agents running long tasks must not be interrupted by control plane outages." },
    ],
    incidents: [
      {
        scenario: "Agent gets stuck in an infinite loop",
        detection: "High API cost alerts; agent executes the exact same command 10 times in a row.",
        mitigation: "Implement orchestrator-level loop detection. If a repeated failure pattern is detected, pause the agent and ask the human user for intervention.",
      },
      {
        scenario: "Malicious user attempts to mine Bitcoin",
        detection: "CPU usage inside the sandbox hits 100% for extended periods; network egress connects to known mining pools.",
        mitigation: "Strict CPU quotas via cgroups. Network egress filtering via eBPF or NAT gateways to block mining pool IPs.",
      },
      {
        scenario: "Context window limit exceeded",
        detection: "LLM API returns 400 Bad Request due to token limits.",
        mitigation: "Automatically trigger a summarization step to compress the history, drop the oldest terminal logs, and retry.",
      },
    ],
    costDrivers: [
      "LLM API Token costs (Agents burn through millions of tokens rapidly)",
      "Compute infrastructure for running isolated sandboxes",
      "State storage for lengthy event histories",
    ],
    multiRegion: "Agent execution is easily sharded. Route users to the regional cluster where their codebase/sandbox resides. Since agents are independent state machines, cross-region replication is not strictly necessary for active execution.",
  },
};
