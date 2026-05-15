export const title = "Online Judge (LeetCode-lite)";
export const summary = "Design an online judge system supporting problem submission, code execution in sandboxes, test case validation, and leaderboard ranking.";
export const category = "Education";
export const difficulty = 4;
export const keyFocus = "Sandbox Execution, Strategy";
export const content = `# Online Judge (LeetCode-lite)

## Problem statement

Design an online judge system supporting problem submission, code execution in sandboxes, test case validation, and leaderboard ranking.

## Core entities

- \`Problem\` with test cases (input/output), constraints, and time/memory limits
- \`Submission\` with code, language, user, and \`JudgeResult\` (AC, WA, TLE, MLE, RE)
- \`ExecutionSandbox\` running code in isolated environment with resource limits
- \`TestCaseValidator\` comparing actual vs expected output
- \`LeaderboardService\` ranking by accepted count and submission time

## Key design decisions

- **Strategy pattern** for language runners: \`PythonRunner\`, \`JavaRunner\`, \`CppRunner\` behind \`CodeRunner\` interface
- Each submission processed by a worker from a pool — prevent one slow job blocking others
- Sandbox uses OS-level isolation (conceptually: Docker/cgroups) — time and memory monitored per execution

## Critical interview points

- Security: prevent file system access, network calls, and fork bombs in sandbox
- Partial scoring: some judges award points for passing N/M test cases
- Cheating detection: hash-based duplicate submission detection

## Interview checklist

1. Model Submission lifecycle and JudgeResult enum
2. Implement strategy per language for execution
3. Add per-test-case validator and aggregate result
4. Use worker pool for concurrent judging
5. Discuss sandbox security: resource limits and network isolation`;
