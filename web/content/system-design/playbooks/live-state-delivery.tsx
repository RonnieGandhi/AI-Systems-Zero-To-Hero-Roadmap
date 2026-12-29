import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "live-state-delivery",
  title: "Deliver Live State Without Confusing a Push for the Truth",
  summary: "Choose a channel from direction and connection lifetime, scope fan-out to actual recipients, and give every client a snapshot or sequence-based recovery path.",
  order: 4,
  sections: [
    {
      type: "channel",
      title: "Start with who speaks and how long the interaction lives",
      icon: "📡",
      content: <div className="stack-md">
        <ContentTable headers={["Interaction", "Preferred channel", "Why and boundary"]} rows={[
          { interaction: "Occasional refresh of an ordinary resource", channel: "HTTP request with caching and cursor rules", why: "No held socket; simple retries and access control. Do not poll every object for second-level updates" },
          { interaction: "Server-produced token, price, or dashboard stream", channel: "SSE over HTTP", why: "One-way text frames, browser reconnect support, and ordinary proxy behavior. Resume still needs application event IDs" },
          { interaction: "Frequent client and server messages", channel: "WebSocket or an appropriate realtime transport", why: "One persistent bidirectional channel. Gateway owns connection lifecycle, not durable message history" },
          { interaction: "High-rate device telemetry", channel: "MQTT or a durable ingestion protocol", why: "Lightweight sessions, QoS choices, and Last Will semantics. The ingestion acknowledgment boundary must be explicit" },
        ]} />
        <p>The socket is a delivery mechanism. It does not guarantee ordering across partitions, replay after a disconnect, deduplication, or that an external consumer persisted the event. Those belong to the application protocol and durable record.</p>
      </div>,
    },
    {
      type: "fanout",
      title: "Constrain the delivery set before opening the firehose",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Authorize the subscription.", children: "Check the tenant, conversation, viewport, privacy, and current resource visibility before accepting it." },
          { title: "Register the connection epoch.", children: "Map user/device to a gateway and connection ID. Cleanup deletes only the matching epoch, not a newer connection." },
          { title: "Filter recipients.", children: "Use active observers, topic/room, viewport, and privacy rules. A million followers need not mean a million pushed frames." },
          { title: "Version the update.", children: "Attach a monotonic sequence, revision, or event timestamp appropriate to the entity. Clients ignore stale frames." },
          { title: "Recover on reconnect.", children: "Replay from a bounded buffer when possible, otherwise reread a current snapshot and resume from its position." },
        ]} />
        <p>Classic Redis Pub/Sub is a lossy hint, not a durable journal. A subscriber that was absent has no replay entitlement. Presence, chat, and tracking all need different recovery: reread current presence, page durable messages, or fetch the latest position rather than replaying every GPS point.</p>
      </div>,
    },
    {
      type: "capacity",
      title: "Budget connection state and fan-out separately",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Connection memory follows concurrent sockets, buffers, heartbeat intervals, and TLS state. Event egress follows <code>event size x matching recipients x event rate</code>. The two do not grow at the same rate. A quiet million-socket fleet can be healthy while one celebrity event saturates fan-out CPU.</p>
        <p>Reconnect storms need jittered backoff and admission control. Coalesce frames or throttle per-entity updates when the consumer only needs the latest state. Preserve per-entity order when transitions depend on it; use subkey aggregation only when the operation is commutative or a later merge is valid.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Apply the recovery rule that matches the state",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Chat</Link> persists messages and delivery state before considering a push complete. <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">Presence</Link> refreshes current leases after a missed notification. <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Vehicle tracking</Link> rejects stale locations with a timestamp guard and uses viewport-scoped subscriptions. <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM chat</Link> reconnects to the same generation rather than starting another.</p>
      </div>,
    },
  ],
});
