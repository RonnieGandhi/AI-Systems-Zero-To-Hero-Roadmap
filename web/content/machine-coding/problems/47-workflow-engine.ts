export const title = "Workflow Engine";
export const summary = "Design a workflow execution engine that runs directed acyclic graphs (DAGs) of tasks, supports parallel branches, handles step failures with retry/compensation, and provides execution status visibility.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "DAG Execution, Callback";
export const content = `# Workflow Engine

## Problem statement

Design a workflow execution engine that runs directed acyclic graphs (DAGs) of tasks, supports parallel branches, handles step failures with retry/compensation, and provides execution status visibility.

## Core entities

- \`WorkflowDefinition\` with \`Map<StepId, Step>\` and edge list (dependency graph)
- \`Step\` with \`execute(context)\`, retry config, compensation action
- \`WorkflowInstance\` with current state per step and overall \`WorkflowStatus\`
- \`DAGScheduler\` running steps whose dependencies are all completed
- \`ExecutionContext\` passing output of upstream steps to downstream inputs

## Key design decisions

- Topological sort identifies runnable steps; steps with no pending dependencies are submitted in parallel
- Step output stored in \`ExecutionContext\` keyed by stepId — downstream steps read their inputs from context
- Saga compensation: on failure, already-completed steps have compensation actions run in reverse order

## Critical interview points

- Partial failure: step S3 fails after S1 and S2 completed — compensate S2 then S1
- Idempotency: step retries must be idempotent; use step + execution ID as idempotency key
- Persistent state: workflow instance state stored in DB for durability (restartable after crash)

## Interview checklist

1. Build DAG from definition; compute topological order
2. Identify and submit parallelizable steps (zero pending deps)
3. On step completion, propagate output to context, re-check unblocked steps
4. Implement saga compensation in reverse completion order on failure
5. Discuss Temporal/AWS Step Functions as production-grade alternatives`;
