import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "110-api-gateway-kong",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on reverse proxying, routing, and basic cross-cutting concerns like rate limiting.",
      "arch75": "Staff angles: Data plane vs Control plane separation, plugin architectures, and zero-downtime config reloads."
  },
  preamble: {
    prompt: "Design an API Gateway (like Kong or AWS API Gateway).",
    clarifyingQuestions: [
      { question: "Are we designing the data plane or the control plane?", why: "The data plane must be ultra-low latency; the control plane is a standard CRUD system." },
      { question: "What scale of traffic must it handle?", why: "Determines if we need a highly optimized proxy core (like Nginx/Envoy) or if a Node.js/Go proxy is sufficient." },
      { question: "What cross-cutting features are required?", why: "Rate limiting, auth, and logging require different integrations with external services (Redis, IAM, ELK)." },
    ],
    inScope: [
      "Data plane (Request routing and proxying)",
      "Control plane (Configuration management)",
      "Plugin execution model (Auth, Rate Limiting)",
      "High availability and scaling",
    ],
    outOfScope: [
      "Detailed implementation of the backend microservices",
      "Billing systems for monetization",
    ],
    assumptions: [
      "Must add minimal latency (single digit milliseconds) to requests",
      "Must support dynamic configuration without dropping connections",
      "Will sit at the edge of the network handling millions of RPS",
    ],
  },
  probes: [
    {
      question: "How do you apply rate limiting across multiple API Gateway nodes efficiently?",
      answer: "Use a centralized Redis cluster with Lua scripts for atomic increment and check (Token Bucket algorithm). To reduce Redis latency, use a hybrid approach: local memory rate limiting combined with asynchronous batch updates to Redis.",
      level: "senior",
    },
    {
      question: "How do you update routing rules without restarting the gateway and dropping active connections?",
      answer: "Separate the data plane from the control plane. The data plane polls (or receives pushed events) for configuration changes. When a change arrives, the proxy core loads the new config into a new worker process. Existing connections drain on the old worker, while new connections go to the new worker (Hot Reload).",
      level: "staff",
    },
    {
      question: "How do you implement a plugin architecture so custom logic (like JWT validation) doesn't kill proxy performance?",
      answer: "Plugins must execute inline with the proxy request cycle. Using an embedded scripting language (like Lua in Nginx/Kong) or WebAssembly (Wasm in Envoy) ensures plugins run at near-native speeds without the overhead of inter-process communication.",
      level: "staff",
    },
    {
      question: "What happens if a backend service is failing or extremely slow?",
      answer: "The Gateway must protect itself and other services. Implement Circuit Breakers. If a backend fails repeatedly, the gateway trips the circuit and returns an immediate 503 to the client, preventing thread pool exhaustion in the gateway while giving the backend time to recover.",
      level: "senior",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Simple Reverse Proxy",
      description: "A monolithic Nginx or HAProxy instance with a static configuration file.",
      components: ["Nginx", "Static Config File"],
      trigger: "Restarting Nginx to add a route causes downtime; lacks advanced rate limiting.",
    },
    {
      phase: "Phase 2: Dynamic Gateway",
      description: "Introduce a database to hold configurations and a control plane API. The gateway dynamically pulls routes from the DB.",
      components: ["Control Plane API", "PostgreSQL DB", "Redis (Rate Limiting)", "Dynamic Data Plane"],
      trigger: "The database becomes a bottleneck; custom business logic is needed at the edge.",
    },
    {
      phase: "Phase 3: Extensible & Distributed",
      description: "Adopt a robust proxy core (Envoy/Kong), separate control/data planes via gRPC streams (xDS), and support Wasm/Lua plugins.",
      components: ["Envoy / Kong Data Plane", "xDS Control Plane", "Plugin Engine", "Global Anycast Edge"],
      trigger: "Global multi-region deployments require decentralized data planes.",
    },
  ],
  operational: {
    slos: [
            { metric: "Added Latency", target: "99% < 5ms", rationale: "The gateway is pure overhead; it must be blazing fast." },
      { metric: "Availability", target: "99.999%", rationale: "It is the front door. If it is down, the entire platform is down." },
      { metric: "Configuration Reload Time", target: "99% < 100ms", rationale: "Hot reloads must propagate near-instantly to avoid dropping connections." },
    ],
    incidents: [
      {
        scenario: "Bad Configuration Deployed",
        detection: "Global spike in 5xx errors originating from the gateway.",
        mitigation: "The control plane must support versioned configs and instant rollbacks. Implement canary deployments for gateway configs.",
      },
      {
        scenario: "Redis goes down (Rate Limiting Dependency)",
        detection: "Gateway latency spikes as Redis connections time out.",
        mitigation: "Fail open. The gateway should bypass rate limiting rather than blocking traffic, ensuring core routing remains available.",
      },
      {
        scenario: "DDoS Attack",
        detection: "Massive spike in ingress traffic from suspicious IPs.",
        mitigation: "Drop traffic at the edge (CDN/WAF level). Use IP-based rate limiting plugins. Implement CAPTCHA challenges for suspect traffic.",
      },
    ],
    costDrivers: [
      "Compute instances (Gateway must be over-provisioned to absorb spikes)",
      "Network Egress/Ingress bandwidth",
      "Redis cluster for rate limiting and session management",
    ],
    multiRegion: "API Gateways are heavily localized. You deploy a cluster of gateways in every region. A global load balancer (Anycast) routes the user to the nearest gateway. The Control Plane can be centralized or regionally replicated.",
  },
};
