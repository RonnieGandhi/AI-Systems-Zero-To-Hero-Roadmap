import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList } from "@/content/components";
import Link from "@/components/link";

export const title = "Real-Time Delivery: WebSocket, SSE and Polling";
export const summary = "Choose polling, long polling, SSE, or WebSocket from direction, freshness, and network constraints; then design the gateway directory, heartbeats, sequence-based resume, slow-consumer policy, and push fallback that make live delivery correct across disconnects.";

const tableTransports = [
  { dimension: "Direction", polling: "Client request, server response", longPolling: "Client request, delayed server response", sse: "Server to client; uploads use separate HTTP requests", websocket: "Full duplex on one connection" },
  { dimension: "Wire format", polling: "Ordinary HTTP", longPolling: "Ordinary HTTP held until event or timeout", sse: "Long text/event-stream response, UTF-8 text", websocket: "HTTP Upgrade, then RFC 6455 text or binary frames" },
  { dimension: "Infrastructure", polling: "Balanced per request and cache-friendly", longPolling: "Every idle proxy timeout must exceed the hold", sse: "Proxy/CDN buffering must be disabled for the stream", websocket: "Upgrade support, long idle timeouts, connection-aware balancing" },
  { dimension: "Reconnect", polling: "Each poll is independent", longPolling: "Client reissues after response or timeout", sse: "EventSource retries and can send Last-Event-ID", websocket: "Application owns backoff, resume, and dedupe" },
  { dimension: "HTTP/2", polling: "Many requests share connections", longPolling: "Parked requests occupy streams on shared connections", sse: "Streams multiplex, avoiding HTTP/1.1 per-host connection limits", websocket: "Usually a separate TCP connection; RFC 8441 over HTTP/2 is not universal" },
  { dimension: "Best economic fit", polling: "Sparse updates and tolerant freshness", longPolling: "Occasional events through restrictive networks", sse: "Ordered text feeds and token streaming", websocket: "Frequent two-way interaction, chat, presence, collaboration" },
];

const tableSizing = [
  { item: "Connection memory", calculation: "10M × 64 KB", result: "640 GB across the fleet. This is a provisioning budget for kernel/user buffers and TLS state, not an idle-socket minimum." },
  { item: "Packed gateways", calculation: "10M / 100K", result: "100 gateways with no failure headroom." },
  { item: "One-zone-loss headroom", calculation: "10M / (100K × 2/3)", result: "150 gateways across three zones; losing one zone fills the remaining gateways to 100K." },
  { item: "Per-gateway baseline", calculation: "66,667 × 64 KB", result: "About 4.3 GB before a large per-client queue allowance." },
  { item: "Heartbeat traffic", calculation: "10M / 30 s / 150", result: "About 2,222 heartbeats/s per gateway at 30-second intervals." },
  { item: "Zone-loss reconnect wave", calculation: "3.33M / 60 s / 100", result: "About 556 new connections/s per survivor when jitter spreads reconnects over 60 seconds." },
];

const tableRouting = [
  { style: "Gateway directory", mechanism: "A TTL key maps each user/device session to its gateway; senders publish to that gateway", fit: "Direct messages, per-device notifications, presence", failure: "A stale map misses live delivery. Sequence-gap repair and TTL refresh are mandatory." },
  { style: "Topic subscription", mechanism: "Each gateway subscribes once to a stream/topic and loops over local interested sockets", fit: "Live comments, reactions, a map viewport", failure: "Pub/sub is not retained delivery; clients replay from history or fetch a snapshot." },
  { style: "Sticky hash", mechanism: "The balancer hashes user/room to an owning gateway, avoiding a separate lookup", fit: "Small fleets or a room intentionally pinned to one process", failure: "Resizing remaps clients, and one hot room cannot spread across the fleet." },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link>, delivery: "WebSocket gateways, per-device Redis directory, Pub/Sub fast path, durable conversation sequence, APNs/FCM when offline", recovery: "Heartbeat expires the route; reconnect replays after last applied sequence and dedupes overlap." },
  { design: <Link prefetch={false} href="/system-design/problems/36-live-comments-system" className="content-internal-link">Live Comments</Link>, delivery: "Topic subscription on every gateway serving a stream", recovery: "Subscribe live first, buffer, replay from last_seen_comment_id, drain, then order/dedupe by cursor." },
  { design: <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes and Reactions</Link>, delivery: "Batched deltas per content every 500 ms with window_seq", recovery: "A gap requests a fresh count snapshot; exact per-event replay is unnecessary." },
  { design: <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">User Presence</Link>, delivery: "WebSocket heartbeat refreshes a 60-second presence/session TTL every 30 seconds", recovery: "A killed app sends no logout; silence, not a close frame, expires presence." },
  { design: <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Vehicle Tracking</Link>, delivery: "MQTT vehicle ingestion and WebSocket dashboards subscribed to viewport/geohash topics", recovery: "Only latest position matters, so reconnect loads current state instead of replaying every ping." },
  { design: <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Realtime Dashboard</Link>, delivery: "Shared query/aggregation per context replaces independent 30-second viewer polling", recovery: "Reconnect receives a complete snapshot." },
  { design: <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification System</Link>, delivery: "APNs/FCM when no foreground socket exists", recovery: "Push is a best-effort nudge; the application retrieves durable content on open." },
  { design: <Link prefetch={false} href="/system-design/problems/83-video-conferencing-zoom" className="content-internal-link">Video Conferencing</Link>, delivery: "WebSocket signaling, UDP/SRTP media", recovery: "Heartbeats detect failed signaling/media nodes; media does not use a TCP socket as its transport." },
];

export const content: ConceptContent = {
  slug: "39-real-time-delivery-websocket-sse-and-polling",
  title,
  summary,
  order: 39,
  sections: [
    {
      type: "section-1",
      title: "1. Pick the transport from event direction, not fashion",
      icon: "📡",
      content: (
        <div className="stack-md">
          <p>WebSocket is not the default answer to “live.” A dashboard that tolerates five seconds of staleness can poll; a browser-only event feed is usually simpler with SSE; chat and collaborative editing justify a duplex socket. Media is another category: WebRTC normally carries audio/video over UDP, while WebSocket carries signaling.</p>
          <ContentTable headers={["Dimension", "Short polling", "Long polling", "SSE", "WebSocket"]} rows={tableTransports} />
          <p>Polling has a measurable cost. One million clients polling every five seconds generate 200,000 requests/s, mostly empty, and an event waits 2.5 seconds on average. Thirty-second long polling reduces quiet-stream requests to about 33,333/s but parks one million requests. Persistent connections eliminate the empty requests and replace them with connection state.</p>
          <p>Choose the cheapest transport that meets direction, latency, payload, and proxy constraints. Then spend design effort on routing and recovery; that is where a socket design usually succeeds or fails.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. The socket is a disposable fast path over durable state",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>A connection lives on exactly one gateway. The sending path must find that gateway, and every reconnect must be able to repair anything the fast path missed. Treating Pub/Sub or a successful socket write as proof of delivery loses data silently.</p>
          <FlowList items={[
            { title: "Connect.", children: "Terminate TLS, verify the session, and write a per-device gateway-location entry with a TTL." },
            { title: "Commit.", children: "Assign the next per-stream sequence and durably append the event before acknowledging the sender." },
            { title: "Route.", children: "Resolve the recipient's live gateways or publish once to the stream's subscribed gateways." },
            { title: "Deliver.", children: "Write non-blockingly to each local socket; the client applies in sequence order and acknowledges cumulative progress." },
            { title: "Recover.", children: "If no route exists or delivery stays unacknowledged, send a push nudge. Reconnect resumes from retained history or reloads a snapshot." },
          ]} />
          <CodeBlock language="typescript" code={`interface ServerFrame {
  streamId: string;
  seq: number;       // dense within this stream, assigned by its sequencer
  messageId: string; // stable across retry and replay
  payload: unknown;
}
interface Resume { streamId: string; lastAppliedSeq: number }
interface Ack    { streamId: string; upToSeq: number }`} />
          <p>The gateway tier should do connection work only: authentication, protocol parsing, heartbeats, subscriptions, and bounded socket buffers. Business services scale on CPU and request rate; gateways scale on sockets and memory and must deploy/drain slowly so a routine release does not disconnect the entire user base.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Route to the gateway without making it the authority",
      icon: "🗂️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Routing style", "Mechanism", "Good fit", "Failure behavior"]} rows={tableRouting} />
          <CodeBlock language="redis" code={`# connect and every heartbeat; three missed 30 s intervals expire this route
SET ws_location:u42:device-7 gateway-G2 EX 90
SADD user_devices:u42 device-7

# find live devices, then publish to their gateways
SMEMBERS user_devices:u42
MGET ws_location:u42:device-7 ws_location:u42:device-9
PUBLISH gw:G2 "stream chat:c9, seq 118"`} />
          <p>Use per-device entries: one active phone must not keep a dead laptop session alive. Refresh both socket liveness and the directory lease on heartbeat. If the directory is temporarily unavailable or stale, durable resume repairs delivery; it should not turn into permanent loss.</p>
          <p>The <Link prefetch={false} href="/system-design/playbooks/live-state-delivery" className="content-internal-link">live-state delivery playbook</Link> combines this routing choice with the authoritative stream and offline fallback. <Link prefetch={false} href="/system-design/technologies/redis-as-derived-state" className="content-internal-link">Redis as derived state</Link> is suitable for expiring routes and Pub/Sub, not as the only copy of must-deliver messages.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Size gateways for a zone loss, not a quiet afternoon",
      icon: "📐",
      content: (
        <div className="stack-md">
          <p>A lean idle socket can cost roughly 10–20 KB in an event-driven runtime, while a gateway provisioning budget of 64 KB leaves room for TLS state, kernel send/receive buffers, and short outbound queues. Measure under slow-client load; buffers grow when readers stall. The 100K sockets/gateway below is a chosen memory and blast-radius bound, not a universal kernel maximum.</p>
          <ContentTable headers={["Sizing item", "Calculation", "Result and interpretation"]} rows={tableSizing} />
          <p>Each socket consumes a file descriptor, so raise process and system limits beyond the connection target with headroom for upstream sockets and logs. Inbound clients all connect to the same listening port without exhausting server source ports. The ephemeral-port limit matters when a proxy opens a separate upstream connection per client to the same destination tuple; use connection reuse, multiple source addresses, or an L4 pass-through balancer.</p>
          <p>Steady-state sockets are mostly idle, so memory and descriptors usually bind before CPU. Reconnect waves are different: TLS handshakes, token verification, directory writes, and resume reads create a CPU and downstream burst. Accept-rate limits and locally verifiable tokens protect the surviving fleet.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Heartbeats distinguish silence from death",
      icon: "💓",
      content: (
        <div className="stack-md">
          <p>A phone that leaves coverage sends no FIN or RST. NAT mappings and proxy idle timeouts also expire silently. TCP keepalive is not a sufficient application default—where enabled, operating-system idle periods can be hours—so use protocol pings or application heartbeats more frequently than the shortest idle timeout on the path.</p>
          <p>A practical starting point is a ping every 30 seconds and a cutoff after two or three missed intervals (60–90 seconds). Browser JavaScript cannot send WebSocket protocol ping frames, so the server uses protocol pings, which browsers answer automatically, while a browser application may also send an application-level heartbeat. Every heartbeat refreshes the routing lease.</p>
          <p>Shorter intervals detect failure sooner but multiply load and radio wakeups: ten million clients at 10 seconds produce one million heartbeats/s versus about 333,333/s at 30 seconds. Presence products may intentionally use a 30-second refresh and 60-second TTL; chat can tolerate a 90-second route expiry while relying on resume for correctness.</p>
          <p>Do not mark data delivered because the gateway wrote bytes to the kernel. Only a cumulative client acknowledgment establishes application progress. Even that acknowledgment can be lost, which is why replay remains at-least-once.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Resume must close the subscribe–replay gap",
      icon: "🧵",
      content: (
        <div className="stack-md">
          <p>Use a dense sequence per conversation, content, or other independent stream. A global counter creates an unnecessary serialization point. A Snowflake-like ID can be a cursor, but it is not dense and cannot by itself prove that no event is missing.</p>
          <p>The recovery order matters: <strong>subscribe to live events first, buffer them, read retained history after the client&apos;s last applied sequence, drain replay, then merge the live buffer</strong>. Subscribing after the history read leaves a window in which an event appears in neither path. Replay and live delivery can overlap and arrive out of order, so the client orders by sequence and dedupes.</p>
          <CodeBlock language="typescript" code={`function onFrame(f: ServerFrame, s: StreamState): void {
  if (f.seq <= s.lastApplied) return;
  s.pending.set(f.seq, f);
  while (s.pending.has(s.lastApplied + 1)) {
    const next = s.pending.get(s.lastApplied + 1)!;
    s.pending.delete(next.seq);
    render(next);
    s.lastApplied = next.seq;
  }
  if (s.pending.size) scheduleGapRepair(s);
  ackLater(s.streamId, s.lastApplied);
}`} />
          <p>Bound the client&apos;s reorder buffer too; a corrupt or permanently missing sequence must trigger focused replay rather than indefinite buffering. If the requested cursor predates retention, return an explicit resync response and load a snapshot. Latest-state streams—positions, counts, dashboards—can skip event replay entirely and fetch current state on every reconnect.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. A slow client gets a stream-specific loss policy",
      icon: "🐌",
      content: (
        <div className="stack-md">
          <p>Non-blocking writes need a bounded application queue per connection. Otherwise one reader that stops consuming can grow gateway memory and stall a fan-out loop. The queue cap belongs in capacity math: 66,667 connections each allowed to queue 256 KB could consume about 17 GB, dwarfing the 4.3 GB idle baseline. Add a gateway-wide memory budget as well.</p>
          <ContentTable headers={["Stream contract", "At the per-connection bound", "Why"]} rows={[
            { stream: "Latest state: position, total, presence", action: "Coalesce to the newest value per key", why: "Intermediate values are obsolete." },
            { stream: "Lossy feed: sampled reactions/comments", action: "Drop an explicitly chosen old/new frame and record a gap", why: "Freshness matters more than completeness." },
            { stream: "Must-deliver history: chat", action: "Disconnect the slow client and let it resume from the log", why: "The gateway must not become an unbounded durable store." },
          ]} />
          <p>On mass disconnect, use exponential backoff with full jitter, a server-provided retry hint, and per-gateway handshake limits. A base of one second may still be too synchronized for hundreds of thousands of clients; a wider first window can be safer. Reset the attempt counter only after a connection remains healthy for a while, or accept-then-drop behavior creates a tight retry loop.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and load shedding</Link> supplies the admission controls; <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">idempotency</Link> explains why dedupe turns at-least-once transport into effectively-once rendering.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Real applications choose different recovery contracts",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Applied design", "Transport and routing", "Recovery semantics"]} rows={tableApplications} />
          <p>Mobile push is a notification that work exists, not a reliable ordered message channel. It can be delayed, collapsed, or dropped; keep sensitive/large content in the authoritative store and resume when the app opens. If a user reconnects between route lookup and push enqueue, an extra nudge is harmless. Collapse repeated nudges and rate-limit per user.</p>
          <p>For protocol details, continue with <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">network protocols</Link>. <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load balancing</Link> covers least-connections and draining for long-lived sockets, while <Link prefetch={false} href="/system-design/technologies/gateway-and-load-balancing" className="content-internal-link">gateway infrastructure</Link> owns connection admission. Skip the whole stateful tier when sparse polling already meets the freshness target.</p>
        </div>
      ),
    },
  ],
};
