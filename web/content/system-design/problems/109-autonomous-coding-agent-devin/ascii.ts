export const architectureAscii = `
  ┌───────────────┐        ┌───────────────────┐
  │   User (IDE)  ├───────►│ Agent Orchestrator│
  │   or Web UI   │        │ (Manages Session) │
  └───────────────┘        └─────────┬─────────┘
                                     │
                           ┌─────────▼─────────┐
                           │    ReAct Loop     │
                           │(Reason -> Action) │
                           └─────────┬─────────┘
                                     │
               ┌─────────────────────┼─────────────────────┐
               │                     │                     │
     ┌─────────▼─────────┐ ┌─────────▼─────────┐ ┌─────────▼─────────┐
     │   LLM Provider    │ │   Context / RAG   │ │  Tool Execution   │
     │ (GPT-4 / Claude)  │ │ (Codebase Search) │ │   Sandbox VM      │
     └───────────────────┘ └───────────────────┘ └───────────────────┘
`;

export const reactLoopAscii = `
1. User Request: "Fix the bug in login.js"
2. Agent Loop Starts:
   [THOUGHT]: I need to find 'login.js' and see what's wrong.
   [ACTION] : tool=search_files, args="login.js"
3. Sandbox Execution:
   Runs \`find . -name "login.js"\` -> Returns path.
4. Observation:
   Path is '/src/auth/login.js'.
5. Agent Loop Continues:
   [THOUGHT]: Let's view the file contents.
   [ACTION] : tool=read_file, args="/src/auth/login.js"
6. ... repeats until [ACTION]: tool=submit_fix
`;

export const sandboxAscii = `
Tool Execution Environment (1 per Session)
┌───────────────────────────────────────┐
│ Kubernetes Pod / Firecracker microVM  │
│                                       │
│ ┌──────────────┐   ┌──────────────┐   │
│ │ File System  │   │ Bash Shell   │   │
│ │ (Repo Clone) │   │ (Pty)        │   │
│ └──────────────┘   └──────────────┘   │
│                                       │
│ ┌──────────────┐   ┌──────────────┐   │
│ │  LSP Server  │   │  Web Browser │   │
│ │ (Typescript) │   │ (Puppeteer)  │   │
│ └──────────────┘   └──────────────┘   │
└───────────────────────────────────────┘
`;
