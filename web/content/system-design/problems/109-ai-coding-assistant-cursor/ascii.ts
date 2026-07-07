export const architectureAscii = `
               ┌───────────────────────┐
               │    Local IDE (VSCode) │
               │ (Cursor / AI Copilot) │
               └───────────┬───────────┘
                           │
               ┌───────────▼───────────┐
               │   Local Agent Engine  │
               │ (Context & Fast Apply)│
               └─────┬───────────┬─────┘
                     │           │
       ┌─────────────▼─┐       ┌─▼──────────────┐
       │ Local File    │       │ Language Server│
       │ System (Repo) │       │ (LSP/AST)      │
       └─────────────┬─┘       └────────────────┘
                     │
           ┌─────────▼─────────────────┐
           │   Shadow Workspace        │
           │ (Hidden compiler checks)  │
           └───────────────────────────┘
                           ▲
                           │ (HTTPS / SSE)
               ┌───────────▼───────────┐
               │   LLM Gateway         │
               │ (model router + auth) │
               └───────────┬───────────┘
                           │
         ┌─────────────────┼─────────────────┐
         │                 │                 │
  ┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐
  │ Vector Index│   │ Inference   │   │ Tool Exec   │
  │ (codebase   │   │ Fleet       │   │ Sandbox     │
  │  chunks)    │   │ (Claude/GPT)│   │ (terminal,  │
  │ LanceDB/    │   │ streaming   │   │  file ops)  │
  │ local SQLite│   │ tokens      │   │             │
  └─────────────┘   └─────────────┘   └─────────────┘
`;

export const reactLoopAscii = `
--- Human-in-the-Loop (HitL) Copilot Flow ---

1. USER: Highlight text -> "Fix this CORS bug."

2. CONTEXT GATHERING (Local):
   - Agent reads highlighted text.
   - Agent queries local LSP: "Find references to CORS."
   - Agent vector-searches local codebase index for 'cors' configuration.

3. PROMPT COMPILATION:
   - Agent sends (User Request + Current File + LSP Context) to LLM.

4. SPECULATIVE EXECUTION (Shadow Workspace):
   - LLM streams back a diff.
   - Agent applies diff to a hidden "Shadow Workspace" on disk.
   - Agent runs 'npm run lint' and 'npm run build' in the background.
   - If tests fail, Agent auto-prompts the LLM with the error to fix it.

5. FAST APPLY (UI):
   - Once tests pass, Agent instantly applies the diff in the User's editor using 
     a Fast-Apply algorithm, rendering an inline "Accept/Reject" diff view.
`;

export const sandboxAscii = `
--- Codebase Context Indexing (Local vs Cloud) ---

Problem: A repo has 10,000 files. We can't send all of it to the LLM.

1. Local Chunking & Hashing:
   - On startup, IDE parses all local files into AST chunks.
   - Hashes chunks to detect changes.
   
2. Local Vector DB (SQLite + Vec / LanceDB):
   - Embeddings are generated locally or via fast API and stored in a local SQLite DB.
   - When user asks "Where is the auth logic?", we perform a fast local Cosine Similarity search.

3. LSP Integration (Types/References):
   - "Go to Definition" and "Find All References" are resolved locally using TypeScript/Python LSP, guaranteeing mathematically correct context rather than guessing via LLM hallucination.
`;
