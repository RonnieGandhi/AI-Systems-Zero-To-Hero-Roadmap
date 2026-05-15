export const title = "Job Scheduler";
export const summary = "Design a cron-style job scheduler that executes one-time and recurring tasks, supports priority-based ordering, retries failed jobs with exponential back-off, and handles missed-fire policies.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "PriorityQueue, Retry Logic";
export const content = `# Job Scheduler

## Problem statement

Design a cron-style job scheduler that executes one-time and recurring tasks, supports priority-based ordering, retries failed jobs with exponential back-off, and handles missed-fire policies.

## Core entities

- \`Job\` with id, \`Runnable\` task, schedule (timestamp or cron expression), priority, maxRetries
- \`ScheduledJob\` wrapping a job with \`nextFireTime\` and \`retryCount\`
- \`JobQueue\` as a \`PriorityQueue<ScheduledJob>\` sorted by \`nextFireTime\` then priority
- \`Scheduler\` dispatcher thread + worker \`ThreadPoolExecutor\`
- \`RetryPolicy\` with exponential back-off: \`delay = base * 2^retryCount\`

## Key design decisions

- Dispatcher sleeps until \`nextFireTime - now\`; wakes, drains all due jobs into the pool
- On worker failure, \`RetryPolicy\` computes next retry time and re-enqueues with incremented count
- Missed-fire: configurable SKIP | FIRE_ONCE | FIRE_ALL policy applied on startup after downtime

## Critical interview points

- Concurrency: queue mutations (enqueue/cancel) and dispatcher reads must be synchronized
- Idempotency: job ID allows de-duplication on retry submission
- Persistent scheduler: store job state in DB for durability across restarts

## Interview checklist

1. Implement \`ScheduledJob\` with \`Comparable\` on \`nextFireTime\`
2. Implement dispatcher loop: sleep → drain due jobs → submit to pool
3. Add retry handler wrapping worker execution
4. Implement job cancellation by ID
5. Discuss distributed job coordination (leader election, partition by job hash)`;
