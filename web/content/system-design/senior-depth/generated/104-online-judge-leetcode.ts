import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "104-online-judge-leetcode",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on the isolation layer and secure execution environment. How are system calls restricted?",
      "arch75": "Staff angles: How do you handle malicious infinite loops vs legitimate slow algorithms? Discuss MicroVMs vs Containers for multi-tenancy."
  },
  preamble: {
    prompt: "Design an Online Judge System (like LeetCode or HackerRank).",
    clarifyingQuestions: [
      { question: "What is the peak load?", why: "Contests drive massive traffic spikes in short windows (e.g., 50k submissions in 5 minutes)." },
      { question: "What programming languages must we support?", why: "Different languages need different compilation and sandboxing strategies (e.g., JVM vs C++)." },
      { question: "Is this for real-time interviews or asynchronous contests?", why: "Real-time execution requires sub-second P99 latency, whereas contests can queue evaluations." },
    ],
    inScope: [
      "Code submission and queuing workflow",
      "Secure code execution environment (Sandboxing)",
      "Result aggregation and ranking",
      "Handling massive traffic spikes during contests",
    ],
    outOfScope: [
      "Discussion forums and comments",
      "Payment processing for premium users",
      "IDE UI implementation",
    ],
    assumptions: [
      "Submissions are usually small (< 100KB)",
      "We must assume all submitted code is highly malicious",
      "Execution time is strictly bounded (e.g., 2 seconds)",
    ],
  },
  probes: [
    {
      question: "How do you securely execute user-submitted code?",
      answer: "We cannot trust the code. We use strict sandboxing. In Linux, this means combining cgroups (to limit memory/CPU), namespaces (to isolate network and PID), and seccomp-bpf (to whitelist only safe syscalls). At a staff level, we should discuss using Firecracker MicroVMs or gVisor for strong hardware-virtualized boundaries, preventing kernel-level escapes that standard Docker containers are vulnerable to.",
      level: "senior",
    },
    {
      question: "During a contest, millions of users hit 'Submit' within a 5-minute window. How does your system survive?",
      answer: "Decouple ingestion from execution. API servers simply validate the request and drop it into a distributed queue (Kafka). Auto-scaling worker nodes pull from this queue. To prevent the database from melting down under status polling, we use Redis to cache the execution state, and ideally push updates via WebSockets or Server-Sent Events to avoid polling storms.",
      level: "staff",
    },
    {
      question: "A malicious user writes code that attempts a fork bomb or allocates infinite memory. How does your system handle this?",
      answer: "The orchestrator strictly defines limits before launching the sandbox. `cgroups` enforce memory limits—if the process exceeds it, the OOM killer terminates it. `ulimit` can restrict maximum processes (preventing fork bombs). Time limits are enforced by a watchdog process that sends SIGKILL if the process exceeds the wall-clock timeout.",
      level: "staff",
    },
    {
      question: "How do you handle test cases that are Gigabytes in size?",
      answer: "Test cases should not be passed around in message queues or loaded entirely into memory. They are stored in an Object Store (S3). Execution workers download them on startup and cache them locally (using an LRU cache). When executing, test cases are streamed to the sandbox's standard input to maintain a low memory footprint.",
      level: "staff",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: MVP (Basic Executor)",
      description: "A single API server parsing submissions and running them locally inside isolated Docker containers.",
      components: ["Docker containers", "PostgreSQL database", "Polling for results"],
      trigger: "Execution blocks the API server; security risks of shared kernels.",
    },
    {
      phase: "Phase 2: Queuing & Sandboxing",
      description: "Introduce asynchronous processing and robust security boundaries.",
      components: ["Message Queue (Kafka)", "Worker pool", "Firecracker MicroVMs / gVisor", "Redis for status caching"],
      trigger: "Contest spikes overwhelm the system; need for real-time feedback.",
    },
    {
      phase: "Phase 3: Scale & Global Contests",
      description: "Multi-region execution to reduce latency and handle millions of users.",
      components: ["WebSocket push notifications", "CDN for static assets and problem descriptions", "Sharded database for contest leaderboards"],
      trigger: "Global user base; leaderboards take too long to compute.",
    },
  ],
  operational: {
    slos: [
      { metric: "Submission Ingestion Latency", target: "99.9% < 200ms", rationale: "Users must instantly know their submission was received." },
      { metric: "Execution Queue Time", target: "99% < 5 seconds", rationale: "Delays in execution ruin the contest experience." },
      { metric: "Sandbox Isolation Breach", target: "0 incidents", rationale: "A single host-compromise destroys trust in the platform." },
    ],
    incidents: [
      {
        scenario: "Kafka queue backs up during a major contest",
        detection: "Consumer lag metrics spike; P99 execution time exceeds 30 seconds.",
        mitigation: "Auto-scale worker nodes based on queue depth. If cloud limits reached, temporarily increase timeout visibility to users.",
      },
      {
        scenario: "A zero-day Linux kernel exploit is discovered",
        detection: "Security bulletins; anomaly detection showing unusual syscalls.",
        mitigation: "Because we use Firecracker (hardware virtualization) or gVisor (user-space kernel), we are insulated from standard host kernel panics.",
      },
      {
        scenario: "Redis goes down, causing polling failures",
        detection: "Elevated 5xx errors on the submission status endpoint.",
        mitigation: "Fall back to querying the primary database directly, but apply strict rate limiting to prevent cascading database failure.",
      },
    ],
    costDrivers: [
      "Compute instances for the worker pool (code execution is CPU intensive)",
      "Bandwidth costs for streaming large test cases to workers",
      "Database IOPS for rapidly updating submission statuses",
    ],
    multiRegion: "Code execution can be localized. Route the user to the nearest regional worker pool. However, user profiles and global contest leaderboards must be synchronized across regions (often using an active-passive DB architecture).",
  },
};
