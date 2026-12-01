import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Real-Time Delivery: WebSocket, SSE and Polling";
export const summary = "Four transports move server events to clients: short polling, long polling, Server-Sent Events and WebSocket. The hard parts are scaling persistent connections, routing a message to the gateway that holds the socket, and recovering cleanly with heartbeats, jittered reconnects, sequence numbers and a mobile push fallback.";

const tablePollingMath = [
  {
    approach: "Short polling every 5 s",
    math: "1,000,000 online users / 5 s",
    result: "200,000 requests per second, nearly all empty, and an event waits 2.5 s on average (T / 2)",
  },
  {
    approach: "Long polling with a 30 s hold on a quiet stream",
    math: "1,000,000 users / 30 s",
    result: "about 33,333 requests per second, plus 1,000,000 requests parked on the servers",
  },
  {
    approach: "SSE or WebSocket",
    math: "1,000,000 open connections x 64 KB planning budget",
    result: "about 64 GB of connection memory, one frame per event and no empty requests",
  },
];

const tableCompare = [
  {
    dimension: "**Direction**",
    shortPolling: "Client asks and the server answers",
    longPolling: "Client asks and the server answers when it has something",
    sse: "Server to client only, and upstream data goes over ordinary HTTP requests",
    websocket: "Full duplex, so either side can send at any time",
  },
  {
    dimension: "**Protocol**",
    shortPolling: "Plain HTTP request and response",
    longPolling: "Plain HTTP, with the response held until an event or a timeout",
    sse: "One long HTTP response of type `text/event-stream`, UTF-8 text only",
    websocket: "HTTP Upgrade handshake, then RFC 6455 frames on one TCP connection, text or binary",
  },
  {
    dimension: "**Proxies and load balancers**",
    shortPolling: "Works everywhere and balances per request",
    longPolling: "Works everywhere, but every idle timeout must exceed the hold time",
    sse: "Works through most HTTP infrastructure, but a proxy or CDN that buffers responses delays events",
    websocket: "Needs Upgrade support end to end, long idle timeouts and a connection aware balancer",
  },
  {
    dimension: "**Reconnect behaviour**",
    shortPolling: "Nothing to reconnect, every poll is a fresh request",
    longPolling: "Client reissues the request after each response or timeout",
    sse: "Browser EventSource retries on its own and sends `Last-Event-ID` if the server set event ids",
    websocket: "None built in, so you write backoff, jitter and resume yourself",
  },
  {
    dimension: "**HTTP/2 multiplexing**",
    shortPolling: "Many polls share one connection",
    longPolling: "Each parked request is a stream on a shared connection",
    sse: "Streams share one connection, which removes the HTTP/1.1 browser limit of about 6 connections per host",
    websocket: "Usually its own TCP connection, and WebSocket over HTTP/2 exists but is less widely deployed",
  },
  {
    dimension: "**Mobile battery**",
    shortPolling: "Worst, because every poll can wake the radio",
    longPolling: "Better, though each reissue still costs a request",
    sse: "Fine in the foreground, one connection with a sparse keepalive",
    websocket: "Same as SSE, and the OS suspends it in the background",
  },
];

const tableSizing = [
  {
    step: "**Memory per gateway**",
    calculation: "100,000 connections x 64 KB = 6,400,000 KB",
    result: "about 6.4 GB, the same figure the chat problem uses. At the 10 to 20 KB idle floor it would be 1 to 2 GB, so 64 KB is the safe provisioning budget",
  },
  {
    step: "**Gateways if packed full**",
    calculation: "10,000,000 / 100,000",
    result: "100 gateways with no spare capacity",
  },
  {
    step: "**Gateways with zone headroom**",
    calculation: "3 zones, and losing one zone pushes its third onto the other two. Fill each gateway to 2/3, about 66,667 connections, so 10,000,000 / 66,667",
    result: "150 gateways, 50 per zone",
  },
  {
    step: "**Fleet connection memory**",
    calculation: "10,000,000 x 64 KB = 640,000,000 KB",
    result: "about 640 GB in total, or about 4.3 GB per gateway at 66,667 connections",
  },
  {
    step: "**File descriptors**",
    calculation: "One per socket, so at least 100,000 per process plus headroom for logs and upstream sockets",
    result: "raise the open file limit far above 100,000, since Linux often ships a soft limit of 1,024",
  },
  {
    step: "**Heartbeat load**",
    calculation: "10,000,000 / 30 s = 333,333 pings per second, then / 150 gateways",
    result: "about 2,222 pings per second per gateway, which is small",
  },
  {
    step: "**Zone loss reconnect wave**",
    calculation: "50 gateways x 66,667 = 3,333,350 connections. Spread over 60 s of jitter: 3,333,350 / 60",
    result: "about 55,600 new connections per second across 100 survivors, or about 556 each, and every survivor ends at 100,000 connections, which is why the headroom was needed",
  },
];

const tableRouting = [
  {
    style: "**Stateless gateways with a directory**",
    mechanic: "Any gateway accepts any client. A fast store maps user to gateway with a TTL, and the sender looks up the entry then publishes to that gateway's channel",
    goodWhen: "Messages are addressed to specific users, as in chat, notifications and presence",
    breaksWhen: "The map is stale or the store is down, so the first delivery misses and the resume path repairs it",
  },
  {
    style: "**Topic subscription**",
    mechanic: "Each gateway subscribes once to a stream channel and loops over its local sockets",
    goodWhen: "The audience is defined by a topic, as in live comments, reactions and a map viewport",
    breaksWhen: "Pub/sub drops a message, so clients must detect a gap and replay",
  },
  {
    style: "**Sticky routing by hash**",
    mechanic: "The balancer hashes user id or room id to a gateway, so the owner is computed and no lookup is needed",
    goodWhen: "A small fleet, or a room that must live on one node such as a game room or shared document",
    breaksWhen: "A resize or failure remaps many users at once, and one hot room cannot spread out",
  },
];

const tableDecision = [
  {
    situation: "Updates every minute or slower, or a few seconds of staleness is fine",
    pick: "**Short polling**",
    why: "No connection state, cacheable at a CDN and trivially balanced. The early phase of the dashboard problem polls every 30 seconds",
  },
  {
    situation: "Events are occasional and the network or proxies are restrictive",
    pick: "**Long polling**",
    why: "Plain HTTP survives almost any proxy, which is why some WebSocket libraries keep it as a fallback transport",
  },
  {
    situation: "Server to client only, browser clients, ordered text events",
    pick: "**SSE**",
    why: "Native reconnect and `Last-Event-ID`, plain HTTP and the easiest to operate. It fits comment feeds, score tickers and token streaming",
  },
  {
    situation: "The client also sends often, both directions need low latency, or payloads are binary",
    pick: "**WebSocket**",
    why: "One full duplex socket. It fits chat, typing indicators, collaborative editing and presence",
  },
  {
    situation: "Audio and video media",
    pick: "**WebRTC over UDP**",
    why: "TCP head of line blocking stalls media, so a socket carries only signaling, as in the video conferencing problem",
  },
  {
    situation: "The mobile app is in the background",
    pick: "**Mobile push (APNs, FCM)**",
    why: "The OS suspends sockets, so the connection serves only the foreground app",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Low latency push** (an event reaches the client in about one network trip with no request overhead per event)",
    cost: "**A stateful tier** (every connection pins memory and a file descriptor, and every deploy or crash forces a reconnect wave)",
  },
  {
    benefit: "**Cheap at high fan-out** (one open socket replaces thousands of empty polls per user per day)",
    cost: "**A routing problem** (something must know which gateway holds each user, and keep that map fresh)",
  },
  {
    benefit: "**Server controls pacing** (batching, sampling and coalescing happen before the socket write)",
    cost: "**Protocol work you own** (heartbeats, backoff, resume, dedupe and slow consumer handling are all yours)",
  },
];

const tableUsage = [
  {
    problem: <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Design a Real-Time Chat Application</Link>,
    transport: "WebSocket, about 10M concurrent sockets at about 100,000 per gateway",
    pattern: "A `sessions:{user_id}` map in Redis, Pub/Sub to the recipient's gateway, a 30 s heartbeat with a 90 s timeout, a per-conversation `conversation_seq` for resume sync, and APNs or FCM when no session exists.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/36-live-comments-system" className="content-internal-link">Design a Live Comments System</Link>,
    transport: "WebSocket, 100 gateways x 100,000 viewers on one stream",
    pattern: "Each gateway subscribes once to the stream channel. A crashed gateway's clients back off with jitter, send `last_seen_comment_id`, and the new gateway subscribes first, replays the gap, drains its buffer and the client dedupes.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Design Live Likes and Reactions</Link>,
    transport: "WebSocket frames every 500 ms",
    pattern: "One batched delta per content_id per window, stamped with `window_seq`. Clients drop duplicates, detect a gap and fetch a fresh count snapshot.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">Design a User Presence System</Link>,
    transport: "WebSocket with a 30 s heartbeat and a 60 s TTL",
    pattern: "A killed app sends no logout frame, so the missed heartbeat expires the key. A per-device `ws_location` entry routes pushes to the right gateway.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Design a Real-Time Vehicle Tracking System</Link>,
    transport: "MQTT from vehicles, WebSocket to dashboards",
    pattern: "Dashboards subscribe to geohash scoped channels, and a reconnecting client reloads current state over REST because only the latest position matters.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Design a Real-Time Dashboard and Metrics System</Link>,
    transport: "WebSocket push replacing 30 s client polling",
    pattern: "One backend query serves every viewer sharing a context, heartbeats prune stale connections, and a reconnect receives a full snapshot.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Design a Notification System</Link>,
    transport: "Mobile push through APNs and FCM",
    pattern: "The delivery path when no socket exists. Delivery is at-least-once with a 24 hour idempotency key, so a duplicate nudge is harmless.",
  },
  {
    problem: <Link prefetch={false} href="/system-design/problems/83-video-conferencing-zoom" className="content-internal-link">Design a Video Conferencing System</Link>,
    transport: "WebSocket for signaling, UDP and SRTP for media",
    pattern: "The socket carries join, SDP and ICE traffic, media avoids TCP head of line blocking, and a missed heartbeat reveals a dead SFU in under 3 s.",
  },
];

export const content: ConceptContent = {
  slug: "39-real-time-delivery-websocket-sse-and-polling",
  title,
  summary,
  order: 39,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Some features cannot wait for the client to ask. A chat message, a new comment, a driver&apos;s position or a score change should reach the screen in about a second, so the server has to push. Real-time delivery covers the four transports that do this and the machinery around them that makes a million connections survivable.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Short polling, long polling, Server-Sent Events (SSE) and WebSocket as ways to move a server event to a client, plus a gateway tier, a user to gateway routing map, heartbeats, reconnect with backoff, resume by sequence number and a mobile push fallback.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Deliver events with low latency and low per-event cost while every individual connection is allowed to die at any moment without losing or duplicating visible data.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Chat, live comments and reactions, presence, live dashboards, vehicle tracking, notifications and any feature where freshness is measured in seconds.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Answer three separate questions. <strong>Transport</strong> is how a frame travels, <strong>routing</strong> is which machine holds this user&apos;s connection, and <strong>recovery</strong> is what happens when that connection dies. Most candidates answer only the first, and the interview is decided on the other two.</p>
          <AsciiDiagram diagram={diagram1} />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📡 Transport is the easy part</p>
              <p className="text-xs mt-1">Pick the cheapest option that meets the direction and latency need. Polling asks, SSE streams one way, and WebSocket talks both ways on one socket.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧭 Routing is the hard part</p>
              <p className="text-xs mt-1">A connection is state that lives on exactly one gateway. To reach a user you must find that gateway, which is a directory lookup or a topic subscription.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🩹 Recovery makes it real</p>
              <p className="text-xs mt-1">Sockets drop constantly. Every frame carries a per-stream sequence number, the client acknowledges, and a reconnect resumes from the last number applied.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say it in one breath: clients hold a WebSocket to a thin gateway tier, a user to gateway map in Redis tells us where to publish, every frame carries a per-stream sequence number, and when the socket is gone we send a push and let the client resume from its last number.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">The first number an interviewer expects is what polling costs, because it shows why persistent connections exist. Here is the arithmetic for one million online users:</p>
          <ContentTable headers={["Approach", "Math", "Result"]} rows={tablePollingMath} />
          <p className="text-sm mt-3">Persistent connections win on request volume and latency, and they pay for it with state. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Freshness is measured in seconds, many viewers watch the same stream, or the client and server both talk often, as in chat, comments, presence and live maps.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Millions of empty poll requests, stale screens, messages lost across a disconnect, and reconnect storms that take down the fleet that survived the first failure.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Latency per event, request overhead, mobile battery and the ability to recover a client without a manual refresh.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk the diagram in order. <strong>Setup:</strong> a client opens a socket through an L4 balancer, and its gateway verifies the token and writes a user to gateway entry with a TTL. <strong>Steps 1 to 4 (send):</strong> the sender&apos;s gateway hands the frame to a stateless service that assigns the next sequence number, appends it to a durable log and confirms, and only then is the sender acknowledged. <strong>Steps 5 and 6 (route):</strong> the gateway looks up the recipient&apos;s gateway and publishes the frame to that gateway&apos;s channel. <strong>Steps 7 and 8 (deliver):</strong> the recipient&apos;s gateway writes the frame to its socket and the client acknowledges the sequence number. <strong>Fallback:</strong> if no live session exists, a push goes out and the client resumes from the log when it returns.</p>
          <AsciiDiagram diagram={diagram2} />
          <h3>Why the gateway is its own tier</h3>
          <p className="text-sm">A gateway terminates TLS, checks the token, parses frames, tracks heartbeats, keeps the subscription registry and owns each connection&apos;s buffers, and it does nothing else. It scales on connections and memory while business services scale on CPU and requests, so the two fleets need different sizes. Every restart of a gateway drops its sockets, so it should change rarely and deploy slowly, whereas business code ships daily. Keeping them apart also means a bug in message handling cannot disconnect 100,000 users, and the stateless services behind the gateway keep ordinary load balancing and retries.</p>
          <h3>Frames and routing keys</h3>
          <CodeBlock language="typescript" code={`interface ServerFrame {
  streamId: string;
  seq: number;         // dense per-stream counter from the stream's sequencer
  messageId: string;   // stable id so replays and retries can be deduped
  payload: unknown;
}
interface ClientResume { type: "resume"; streamId: string; lastSeq: number }  // lastSeq = applied, not just received
interface ClientAck    { type: "ack";    streamId: string; upToSeq: number }   // cumulative`} />
          <CodeBlock language="redis" code={`# connect and every heartbeat: 90 s is three missed 30 s heartbeats (per device keys avoid one phone keeping a dead laptop alive)
# the chat problem uses a longer 5 minute TTL on its own session map, which only changes how long a dead entry lingers
SET ws_location:u42:device-7 gateway-G2 EX 90
SADD user_devices:u42 device-7

# the sender's gateway finds every live device of the recipient (a nil result means that device is offline)
SMEMBERS user_devices:u42
MGET ws_location:u42:device-7 ws_location:u42:device-9

# each gateway listens on its own channel, and the sender's gateway publishes to the recipient's
SUBSCRIBE gw:G2
PUBLISH gw:G2 "frame for u42, stream chat:c9, seq 118"`} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Draw the gateway as a separate box before you draw anything else, then say that the log is the source of truth and the socket is only a fast path. That one sentence answers most follow-up questions about lost messages.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">The four transports differ on the dimensions an interviewer will probe, so compare them on direction, protocol, proxy behaviour, reconnect, HTTP/2 and battery:</p>
          <ContentTable headers={["Dimension", "Short polling", "Long polling", "SSE", "WebSocket"]} rows={tableCompare} />
          <h3>Scaling persistent connections</h3>
          <p className="text-sm">Two per-connection memory figures appear on this site, and they answer different questions. The <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols</Link> page quotes about 10 to 20 KB, which is the floor for one idle socket in a lean event-driven runtime. The chat problem budgets 64 KB of kernel and user-space buffers per connection, a deliberately generous planning figure that leaves room for TLS state, send and receive buffers (a TLS record carries up to 16 KB of plaintext) and a short outbound queue. Use 10 to 20 KB to reason about what an idle connection costs at minimum and 64 KB to provision a gateway. At 100,000 sockets that is 100,000 x 64 KB = 6.4 GB against 1 to 2 GB at the idle floor. This page sizes with 64 KB so its numbers match the chat problem, and a real fleet should be measured under load because buffers grow when clients are slow. The 100,000 sockets per gateway is likewise a chosen memory budget and blast radius rather than a kernel limit, since well tuned servers can hold several times that, but one crash then drops all of them at once.</p>
          <p className="text-sm mt-2">Every socket is also a file descriptor, so the process limit must be raised far above its default. Inbound connections to a gateway do not hit a port limit, because each client brings its own address and port while the server keeps listening on one port such as 443. The limit bites on a hop where one machine opens many outbound connections to the same destination address and port, such as a proxy that opens one upstream connection per client. Each of those needs its own source port, and the Linux default ephemeral range of 32768 to 60999 allows only about 28,000. Widening the range raises that to at most about 64,000 per source address, destination address and destination port, so that hop needs several source addresses or a pass-through L4 balancer that opens no second connection. At steady state connections are nearly idle, so memory and descriptors run out long before CPU does, and CPU only spikes during TLS handshakes in a reconnect wave.</p>
          <p className="text-sm mt-2">The worked sizing below uses 10 million concurrent connections, the same scale as the chat problem:</p>
          <ContentTable headers={["Step", "Calculation", "Result"]} rows={tableSizing} />
          <h3>Heartbeats and liveness</h3>
          <p className="text-sm">TCP cannot tell you that a phone left coverage or a NAT mapping expired, because no FIN or RST ever arrives. TCP keepalive is off unless the application enables it, and where it is on, the Linux default idle time is two hours. Proxies, NATs and balancers also close silent connections. Their idle timeouts start at about a minute (the default for an AWS Application Load Balancer and for nginx <code>proxy_read_timeout</code>) and run to several minutes (350 seconds for a Network Load Balancer TCP flow), so heartbeats double as keepalives and must arrive more often than the shortest timeout on the path. The standard design is a ping every 30 seconds, which stays under a 60 second timeout, and a cutoff after two or three missed intervals, which means 60 to 90 seconds. The chat problem pings every 30 seconds and cuts at 90, and the presence problem refreshes a 60 second TTL every 30 seconds.</p>
          <p className="text-sm mt-2">Browsers cannot send WebSocket ping frames from JavaScript, so web clients send an application level heartbeat message while the server uses protocol pings, which browsers answer on their own. Each heartbeat also refreshes the routing entry, so a dead gateway or client stops attracting traffic. A shorter interval detects faster but costs battery and load, because 10,000,000 / 10 s is 1,000,000 pings per second against 333,333 at 30 seconds.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Persistent connections trade request volume for state, so we state both sides:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <h3>Routing: stateless gateways versus sticky routing</h3>
          <p className="text-sm">Routing decides how a message finds the one gateway holding the socket. The chat and presence problems keep gateways stateless and use a directory in Redis, the live comments and reactions problems subscribe each gateway to a stream channel, and sticky hashing suits only small fleets or rooms pinned to one node. Pub/sub is a fast path rather than a guarantee, so every style needs the resume path from section 11 to repair a missed delivery.</p>
          <ContentTable headers={["Routing style", "Mechanic", "Good when", "Breaks when"]} rows={tableRouting} />
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Connections die constantly, so volunteer these failure modes before the interviewer asks:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Reconnect Storm</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A gateway crash, a deploy or a lost zone drops thousands of sockets at once, and every client retries on the same fixed schedule. TLS handshakes, token checks and resume reads hit the survivors together, and the second failure is worse than the first.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Exponential backoff with full jitter on the client, a per-gateway accept rate limit that answers with a retry hint, tokens that a gateway can verify locally, bounded resume reads, and deploys that drain a few gateways at a time.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧟 Half-Open and Zombie Connections</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A phone loses signal without a FIN, so the gateway still believes the socket is live. It holds memory and the routing map keeps sending frames into a void.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Heartbeats with a cutoff of two or three missed intervals, a routing TTL refreshed by each heartbeat, and no delivery marked complete until the client acknowledges the sequence number.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐌 Slow Consumer</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> One client reads slowly, its send buffer fills and the gateway queues frames for it without limit. Memory climbs, and a fan-out loop that blocks on that socket delays everyone else.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Non-blocking writes with a bounded queue per connection, then coalesce, drop or disconnect according to the stream type, as in <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link>.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕳️ Missed Live Frame or Stale Route</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Pub/sub is fire and forget, and a routing entry can point at a gateway the user already left. The socket is healthy and a frame silently never arrives.</p>
            <p className="text-xs"><strong>Mitigation:</strong> A dense per-stream sequence number lets the client see the gap, and it replays from the log or fetches a snapshot. The log, not the socket, is the source of truth.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Eight problems on this site lean on this page, and each uses a different slice of it:</p>
          <ContentTable headers={["Problem", "Transport and scale", "How this concept shows up"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Choose the cheapest transport that meets the direction and latency need, and say the decision rule out loud:</p>
          <ContentTable headers={["Situation", "Pick", "Why"]} rows={tableDecision} />
          <p className="text-sm mt-3">Then add each recovery layer when its failure becomes visible to a user:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Reach for it when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>A gateway tier and routing map</strong> as soon as the sockets no longer fit on one machine.</li>
              <li><strong>Sequence numbers and resume</strong> as soon as a missed message is visible to the user.</li>
              <li><strong>Mobile push</strong> whenever the app can be backgrounded or the user can be offline.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Simplify when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>One machine holds every socket, so an in-memory map replaces the Redis directory.</li>
              <li>Only the latest value matters, such as a map position or a total, so skip replay and send a snapshot on reconnect.</li>
              <li>Updates are not time critical, so push notifications or plain polling are enough.</li>
              <li>The payload is real-time media, which belongs on WebRTC and UDP rather than on a socket.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Expect the follow-ups to be what happens when a gateway dies, how you avoid a reconnect storm, how a client catches up and how you know a user is offline. The classic mistakes are saying WebSocket for everything, skipping heartbeats, using one global sequence, leaving per-connection queues unbounded, treating push as reliable delivery and retrying without jitter.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">This page sits on top of the wire protocols and the routing and messaging building blocks. <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket, DNS</Link> covers the handshake and the SSE versus WebSocket basics, while <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> explains why least connections and slow draining suit long-lived sockets. <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link> supplies the TTL keys and Pub/Sub used for the routing map, and <Link prefetch={false} href="/system-design/core-concepts/37-backpressure-and-load-shedding" className="content-internal-link">Backpressure and Load Shedding</Link> goes deeper on slow consumers and overload. The retry schedule borrows from <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, &amp; Bulkheads</Link>, and the client side dedupe rests on <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link>.</p>
          <p className="text-sm mb-2">On the problem side, <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Design a Real-Time Chat Application</Link> is the full gateway, registry and resume design, <Link prefetch={false} href="/system-design/problems/36-live-comments-system" className="content-internal-link">Design a Live Comments System</Link> is the clearest topic fan-out and crash recovery story, and <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Design Live Likes and Reactions</Link> shows gap detection on a delta stream. <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">Design a User Presence System</Link> turns heartbeats into the product itself, <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Design a Real-Time Vehicle Tracking System</Link> and <Link prefetch={false} href="/system-design/problems/40-realtime-dashboard-metrics" className="content-internal-link">Design a Real-Time Dashboard and Metrics System</Link> resync from a snapshot instead of replaying, <Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Design a Notification System</Link> is the push fallback, and <Link prefetch={false} href="/system-design/problems/83-video-conferencing-zoom" className="content-internal-link">Design a Video Conferencing System</Link> shows where a socket stops being the right tool.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Reconnect with exponential backoff and full jitter</h3>
          <p className="text-sm">The delay before attempt n is a random number between 0 and min(cap, base x 2^n). With a base of 1 s and a cap of 30 s the ceilings are 1, 2, 4, 8 and 16 s, and then 30 s because 32 s is capped, so the mean delay is half of each ceiling. Reset the attempt counter only after the new connection has stayed healthy for a while, otherwise a server that accepts and then drops clients creates a tight retry loop.</p>
          <CodeBlock language="typescript" code={`function nextDelayMs(attempt: number, baseMs = 1000, capMs = 30000): number {
  const ceiling = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.random() * ceiling;   // full jitter, uniform in [0, ceiling)
}`} />
          <p className="text-sm">The window width is the knob that matters in a mass disconnect. If one gateway holding 100,000 sockets dies, 99 gateways remain. With no jitter, 100,000 / 99 is about 1,010 handshakes per survivor in the same instant. The 0 to 500 ms jitter in the live comments problem gives 100,000 / 0.5 s = 200,000 attempts per second, about 2,020 per survivor, which that fleet tolerates. A first window of 5 s gives 100,000 / 5 s = 20,000 per second, about 202 per survivor. A base of 1 s makes the first window only 1 s wide, so for a large fleet the server should send a wider retry hint, and each gateway should cap how many handshakes it accepts per second.</p>
          <h3>Resume, ordering and dedupe</h3>
          <p className="text-sm">Sequence numbers are per stream, such as per conversation or per content id, and dense, so a missing number is a visible gap. One sequencer per stream assigns them, and a global sequence is unnecessary and would become the bottleneck. A Snowflake id works as a resume cursor, as in the live comments problem, but it cannot reveal a gap, so use a dense counter when gap detection matters, as the reactions problem does with <code>window_seq</code>. The server must subscribe to live frames before it reads the log, because anything published between the read and the subscription would otherwise be lost.</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm">Delivery is at-least-once, because an acknowledgement can be lost and a replay overlaps live frames, so the client dedupes by sequence number. Order holds within a stream because one sequencer numbers it, but a live frame can arrive before the replay, so the client orders by seq rather than by arrival. If the client&apos;s last number is older than the log retains, the server answers with a resync instruction and the client loads a snapshot. This is the effectively-once pattern from <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency &amp; Exactly-Once Effects</Link>, applied at the edge.</p>
          <CodeBlock language="typescript" code={`function onFrame(f: ServerFrame, s: StreamState): void {
  if (f.seq <= s.lastApplied) return;                  // duplicate from replay or retry
  s.pending.set(f.seq, f);
  while (s.pending.has(s.lastApplied + 1)) {           // apply strictly in order
    const next = s.pending.get(s.lastApplied + 1)!;
    s.pending.delete(next.seq);
    render(next);
    s.lastApplied = next.seq;
  }
  if (s.pending.size > 0) scheduleGapRepair(s);        // a hole remains, so ask for replay after a short wait
  ackLater(s.streamId, s.lastApplied);                 // cumulative ack, batched
}`} />
          <h3>Slow consumers and per-connection buffers</h3>
          <p className="text-sm">A successful socket write only copies bytes into the kernel send buffer, so it does not mean the client received anything. If the client cannot keep up, that buffer fills and a blocking write stalls the fan-out loop, so use non-blocking writes and a bounded queue per connection. The cap must appear in the sizing. If each queue may hold 256 KB, then 66,667 connections x 256 KB is about 17 GB in the worst case, four times the 4.3 GB baseline, so also set a gateway wide memory budget. What happens at the cap depends on the stream. Latest-state streams such as positions and counts coalesce to the newest value per key. Lossy feeds such as sampled comments drop the oldest frames. Must-deliver streams such as chat disconnect the slow client and let it resume from the log, so the gateway never stores unbounded history.</p>
          <h3>Falling back to mobile push</h3>
          <p className="text-sm">When the session lookup finds no live entry, or a frame stays unacknowledged past a deadline, publish a push job to APNs or FCM. A push is a nudge and not the data. It is best effort, can be delayed or dropped, has no ordering guarantee and should carry little content, so the durable log still holds the message and the app sends a resume with its last number when it opens. If the user reconnects between the lookup and the push, the result is a harmless extra nudge. Collapse many pending messages into one notification and rate limit per user, as the notification problem does. Choose by session presence rather than by device type, since a foreground app has a socket and a backgrounded one usually does not.</p>
        </div>
      ),
    },
  ],
};
