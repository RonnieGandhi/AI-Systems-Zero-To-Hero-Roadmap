export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────┐
│                         LOCAL DEVELOPER ENVIRONMENT                           │
│                                                                               │
│  ┌──────────────────────┐       ┌─────────────────────────────────────────┐   │
│  │     Local IDE        │       │       Local Agent Engine                │   │
│  │  (VS Code / CLI)     │──────►│ Context retrieval • Policy • Fast Apply │   │
│  │  Human review:       │◄──────│ Task state • Model orchestration        │   │
│  │  Accept / Reject     │       └───────┬──────────┬──────────┬───────────┘   │
│  └──────────────────────┘               │          │          │               │
│                                         │          │          │               │
│                  ┌──────────────────────┘          │          └──────────┐    │  
│                  │                                 │                     │    │
│        ┌─────────▼─────────┐              ┌────────▼────────┐  ┌─────────▼──┐ │
│        │ Local Repository  │              │ LSP / AST       │  │ Local Index│ │
│        │ Files + Git state │              │ Types / refs    │  │ SQLite +   │ │
│        │ revision/hash     │              │ definitions     │  │ LanceDB    │ │
│        └─────────┬─────────┘              └─────────────────┘  │ BM25 + vec │ │
│                  │                                             └────────────┘ │
│                  │ speculative edits                                          │
│        ┌─────────▼────────────────────────────────────────────────────────┐   │
│        │                 Shadow Workspace                                 │   │
│        │ Restricted process: compiler / linter / tests                    │   │
│        │ Bounded CPU • memory • disk • time • controlled network          │   │
│        └──────────────────────────┬───────────────────────────────────────┘   │
│                                   │ validation result                         │
│                                   └──────────────────────────► Agent Engine   │
│                                                                               │
│  Supporting local controls used by the Agent Engine:                          │
│                                                                               │
│  ┌──────────────────────┐       ┌──────────────────────┐                      │ 
│  │ Local Tool Runner    │◄──────│ Task + Audit State   │                      │
│  │ Explicit approval    │       └─────────┬────────────┘                      │
│  │ Terminal / file ops  │                 │                                   │
│  │ Host + network policy│                 │ state / audit                     │
│  └──────────┬───────────┘                 │                                   │
│             │ tool calls / results        │                                   │
│             └─────────────────────────────┴────────────► Agent Engine         │
└──────────────────────────────┬────────────────────────────────────────────────┘
                               │ HTTPS / streaming
                               │ policy-approved context only
                               ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                      CLOUD LLM / EXECUTION PLANE                             │
│                                                                              │
│  ┌──────────────────────────┐        ┌────────────────────────────────────┐  │
│  │      LLM Gateway         │───────►│         Inference Fleet            │  │
│  │ Auth • model routing     │        │ Claude / GPT • streaming tokens    │  │
│  │ token / rate limits      │        │ stateless generation workers       │  │
│  │ residency policy         │        └───────────┬────────────────────────┘  │
│  │ secret / context policy  │                    │                           │
│  └──────────────────────────┘                    │                           │
│                                                  │ optional untrusted exec   │
│                                      ┌───────────▼────────────────────────┐  │
│                                      │ Optional Remote Sandbox            │  │
│                                      │ Isolated MicroVM for untrusted     │  │
│                                      │ autonomous execution when needed   │  │
│                                      └────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
`;

export const reactLoopAscii = `
--- Human-in-the-Loop Copilot Flow ---

1. USER REQUEST
   User highlights code and asks: "Fix this CORS bug."

2. LOCAL CONTEXT GATHERING
   • Read the selected file and nearby code.
   • Run exact search and BM25 lexical retrieval.
   • Search the local vector index for semantically related chunks.
   • Expand relevant symbols through the local LSP.
   • Exclude sensitive or policy-restricted paths.

3. POLICY AND CONTEXT COMPILATION
   • Treat repository content, tool output, and model output as untrusted data.
   • Merge user request, selected code, retrieved chunks, and LSP facts.
   • Apply sensitive path and secret filtering before outbound transmission.
   • Keep injected context at ~80% of the model window to leave room for tools and output.
   • Send only policy-approved context through the LLM Gateway.

4. MODEL GENERATION
   • Cloud model streams a focused SEARCH/REPLACE block or unified diff.
   • Model output is treated as an untrusted candidate, not an execution instruction.

5. STALE-EDIT CHECK
   • Compare the candidate's base file revision or content hash with the current file.
   • On mismatch, reject the stale patch and retrieve fresh context before regenerating.

6. SHADOW VALIDATION
   • Apply the candidate only in the Shadow Workspace.
   • Run compiler, linter, and configured tests under restricted resources.
   • Feed diagnostics back into a bounded auto-fix loop, maximum 3 retries.
   • Keep the real workspace unchanged during validation.

7. HUMAN REVIEW
   • Present the validated diff with an inline Accept / Reject view.
   • The user remains the final authority for the real workspace change.

8. FAST APPLY
   • Re-check the final file revision immediately before writing.
   • Apply the unique, validated match atomically.
   • Preserve an undo path and record the new content hash.
   • Reject ambiguous matches rather than guessing.

9. PRIVILEGED TOOLS
   • Terminal and network actions require live policy checks and explicit approval.
   • Re-check task state, approval, and effective execution policy immediately before execution.
   • Record redacted tool results and approval context in local audit state.
   • A cancelled or completed task cannot start another privileged action.

10. CANCELLATION AND BUDGETS
   • Persist task state and propagate cancellation to the model stream and pending tools.
   • Enforce wall-clock, token, and tool-count limits to bound runaway workflows.
   • Use a stable idempotency key so retried privileged actions cannot execute twice.
`;

export const sandboxAscii = `
--- Local Codebase Context Indexing and Trust Boundary ---

Problem: A repository has 10,000 files. The model should receive only the most relevant,
policy-approved context rather than the entire repository.

┌──────────────────────────────────────────────────────────────────────────────┐
│  LOCAL FILE CHANGE DETECTION                                                 │
│                                                                              │
│  Save / rename / delete / branch switch / external change                    │
│                      │                                                       │
│                      ▼                                                       │
│              Content hash + AST parsing                                      │
│                      │                                                       │
│          ┌───────────┴────────────┐                                          │
│          ▼                        ▼                                          │
│   Chunk changed files      Remove deleted chunks                             │
│   at AST boundaries        and stale metadata                                │
└────────────────────────────┬─────────────────────────────────────────────────┘
                             │
                             ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         LOCAL INDEX                                          │
│                                                                              │
│  SQLite metadata + local vector index                                        │
│  • repo_id / revision / file_path / chunk_index / language                   │
│  • content_hash / freshness metadata                                         │
│  • exact and symbol search metadata plus BM25 lexical index                  │
│  • 1536-dimension embeddings and ANN index where enabled                     │
│  • generated, binary, dependency, ignored, and sensitive paths excluded      │
└────────────────────────────┬─────────────────────────────────────────────────┘
                             │
                             ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         QUERY RETRIEVAL                                      │
│                                                                              │
│  User request                                                                │
│      │                                                                       │
│      ├── exact / symbol search                                               │
│      ├── BM25 lexical retrieval                                              │
│      └── vector similarity                                                   │
│               │                                                              │
│               ▼                                                              │
│        candidate merge + ranking                                             │
│               │                                                              │
│               ▼                                                              │
│        LSP go-to-definition / references                                     │
│               │                                                              │
│               ▼                                                              │
│        policy filter + secret scan + ~80% context budget                     │
└────────────────────────────┬─────────────────────────────────────────────────┘
                             │
                             ▼
                    Policy-approved context
                             │
                       HTTPS / streaming
                             ▼
                       Cloud LLM Gateway
                             │
                             ▼
                      Reasoning Model
`;
