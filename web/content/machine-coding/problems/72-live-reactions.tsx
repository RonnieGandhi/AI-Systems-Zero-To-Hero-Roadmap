import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Live Reactions System";
export const summary = "Design a live reactions system for streaming events (concerts, sports) handling millions of concurrent emoji reactions per second, aggregating counts in real time, and broadcasting aggregated stats to all viewers.";
export const category = "Real-time";
export const difficulty = 4;
export const keyFocus = "Aggregator, High Write Load";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

enum EmojiType {
    LIKE, HEART, LAUGH, WOW, SAD, FIRE
}

class ReactionEvent {
    private final String userId;
    private final String streamId;
    private final EmojiType emojiType;
    private final long timestampMs;

    public ReactionEvent(String userId, String streamId, EmojiType emojiType) {
        this.userId = userId;
        this.streamId = streamId;
        this.emojiType = emojiType;
        this.timestampMs = System.currentTimeMillis();
    }

    public String getUserId() { return userId; }
    public String getStreamId() { return streamId; }
    public EmojiType getEmojiType() { return emojiType; }
    public long getTimestampMs() { return timestampMs; }
}

// Sharded counter buffer to avoid hot-key lock contention on massive live events
class CounterShard {
    private final ConcurrentHashMap<EmojiType, AtomicLong> counts = new ConcurrentHashMap<>();

    public CounterShard() {
        for (EmojiType type : EmojiType.values()) {
            counts.put(type, new AtomicLong(0));
        }
    }

    public void increment(EmojiType type) {
        counts.get(type).incrementAndGet();
    }

    public Map<EmojiType, Long> flushAndGet() {
        Map<EmojiType, Long> snapshot = new HashMap<>();
        for (EmojiType type : EmojiType.values()) {
            long val = counts.get(type).getAndSet(0); // Atomic flush and reset
            snapshot.put(type, val);
        }
        return snapshot;
    }
}

class StreamReactionBuffer {
    private final CounterShard[] shards;
    private final int shardCount;

    public StreamReactionBuffer(int shardCount) {
        this.shardCount = shardCount;
        this.shards = new CounterShard[shardCount];
        for (int i = 0; i < shardCount; i++) {
            shards[i] = new CounterShard();
        }
    }

    public void recordReaction(EmojiType type) {
        // Randomly route to a shard to balance write load
        int shardIndex = ThreadLocalRandom.current().nextInt(shardCount);
        shards[shardIndex].increment(type);
    }

    public Map<EmojiType, Long> collectAndReset() {
        Map<EmojiType, Long> aggregated = new HashMap<>();
        for (EmojiType type : EmojiType.values()) {
            aggregated.put(type, 0L);
        }

        // Aggregate across all shards
        for (CounterShard shard : shards) {
            Map<EmojiType, Long> shardData = shard.flushAndGet();
            for (Map.Entry<EmojiType, Long> entry : shardData.entrySet()) {
                aggregated.put(entry.getKey(), aggregated.get(entry.getKey()) + entry.getValue());
            }
        }
        return aggregated;
    }
}

class LiveReactionsService {
    private final ConcurrentHashMap<String, StreamReactionBuffer> streamBuffers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ConcurrentLinkedQueue<Map<EmojiType, Long>>> timeSeriesStore = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Map<EmojiType, Long>> cumulativeTotals = new ConcurrentHashMap<>();
    private final ScheduledExecutorService aggregatorScheduler = Executors.newSingleThreadScheduledExecutor();
    private final int defaultShardCount = 4;

    public LiveReactionsService() {
        // Flush buffer every 100 milliseconds
        aggregatorScheduler.scheduleAtFixedRate(this::flushAllBuffers, 100, 100, TimeUnit.MILLISECONDS);
    }

    // High frequency O(1) lock-free write path
    public void submitReaction(String userId, String streamId, EmojiType emoji) {
        StreamReactionBuffer buffer = streamBuffers.computeIfAbsent(streamId, id -> new StreamReactionBuffer(defaultShardCount));
        buffer.recordReaction(emoji);
    }

    // Cumulative stats interface for querying current total state
    public Map<EmojiType, Long> getCumulativeStats(String streamId) {
        // Defensive copy so callers never touch the live map the flusher updates
        return new HashMap<>(cumulativeTotals.getOrDefault(streamId, Collections.emptyMap()));
    }

    public List<Map<EmojiType, Long>> getTimeSeriesHistory(String streamId) {
        ConcurrentLinkedQueue<Map<EmojiType, Long>> queue = timeSeriesStore.get(streamId);
        return queue != null ? new ArrayList<>(queue) : Collections.emptyList();
    }

    // Flush and broadcast job
    private void flushAllBuffers() {
        for (String streamId : streamBuffers.keySet()) {
            StreamReactionBuffer buffer = streamBuffers.get(streamId);
            if (buffer == null) continue;

            try {
                flushStream(streamId, buffer);
            } catch (RuntimeException e) {
                // An uncaught exception would silently cancel every later scheduled run
                System.err.println("Flush failed for stream " + streamId + ": " + e);
            }
        }
    }

    private void flushStream(String streamId, StreamReactionBuffer buffer) {
        Map<EmojiType, Long> deltaBatch = buffer.collectAndReset();
        
        // Skip broadcast if there are no new reactions
        boolean hasReactions = deltaBatch.values().stream().anyMatch(v -> v > 0);
        if (!hasReactions) return;

        // Update cumulative total map
        Map<EmojiType, Long> totals = cumulativeTotals.computeIfAbsent(streamId, id -> new ConcurrentHashMap<>());
        for (EmojiType type : EmojiType.values()) {
            long currentTotal = totals.getOrDefault(type, 0L);
            totals.put(type, currentTotal + deltaBatch.get(type));
        }

        // Persist window snapshot
        timeSeriesStore.computeIfAbsent(streamId, k -> new ConcurrentLinkedQueue<>()).add(new HashMap<>(deltaBatch));

        // Mock network broadcast to subscribers
        broadcastDeltaSnapshot(streamId, deltaBatch);
    }

    private void broadcastDeltaSnapshot(String streamId, Map<EmojiType, Long> delta) {
        System.out.println("BROADCAST -> Stream: " + streamId + " Delta: " + delta);
    }

    public void shutdown() {
        aggregatorScheduler.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== JAVA LIVE REACTIONS SIMULATION ===");
        LiveReactionsService service = new LiveReactionsService();
        
        service.submitReaction("user1", "stream123", EmojiType.FIRE);
        service.submitReaction("user2", "stream123", EmojiType.HEART);
        service.submitReaction("user3", "stream123", EmojiType.FIRE);
        
        Thread.sleep(250);
        
        System.out.println("Cumulative totals: " + service.getCumulativeStats("stream123"));
        service.getCumulativeStats("stream123").clear();
        System.out.println("FIRE total after clearing the returned copy: " + service.getCumulativeStats("stream123").get(EmojiType.FIRE));
        
        service.shutdown();
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum EmojiType {
  LIKE = "LIKE",
  HEART = "HEART",
  LAUGH = "LAUGH",
  WOW = "WOW",
  SAD = "SAD",
  FIRE = "FIRE"
}

export interface ReactionEvent {
  userId: string;
  streamId: string;
  emojiType: EmojiType;
  timestampMs: number;
}

class CounterShard {
  private counts = new Map<EmojiType, number>();

  constructor() {
    for (const type of Object.values(EmojiType)) {
      this.counts.set(type, 0);
    }
  }

  public increment(type: EmojiType): void {
    const val = this.counts.get(type) ?? 0;
    this.counts.set(type, val + 1);
  }

  public flushAndGet(): Map<EmojiType, number> {
    const snapshot = new Map(this.counts);
    for (const type of Object.values(EmojiType)) {
      this.counts.set(type, 0); // Reset
    }
    return snapshot;
  }
}

class StreamReactionBuffer {
  private shards: CounterShard[];
  private shardCount: number;

  constructor(shardCount: number) {
    this.shardCount = shardCount;
    this.shards = Array.from({ length: shardCount }, () => new CounterShard());
  }

  public recordReaction(type: EmojiType): void {
    const shardIndex = Math.floor(Math.random() * this.shardCount);
    this.shards[shardIndex].increment(type);
  }

  public collectAndReset(): Map<EmojiType, number> {
    const aggregated = new Map<EmojiType, number>();
    for (const type of Object.values(EmojiType)) {
      aggregated.set(type, 0);
    }

    for (const shard of this.shards) {
      const shardData = shard.flushAndGet();
      for (const [type, count] of shardData.entries()) {
        const current = aggregated.get(type) ?? 0;
        aggregated.set(type, current + count);
      }
    }

    return aggregated;
  }
}

export class LiveReactionsService {
  private streamBuffers = new Map<string, StreamReactionBuffer>();
  private timeSeriesStore = new Map<string, Map<EmojiType, number>[]>();
  private cumulativeTotals = new Map<string, Map<EmojiType, number>>();
  private readonly shardCount = 4;

  public submitReaction(userId: string, streamId: string, emoji: EmojiType): void {
    if (!this.streamBuffers.has(streamId)) {
      this.streamBuffers.set(streamId, new StreamReactionBuffer(this.shardCount));
    }
    this.streamBuffers.get(streamId)!.recordReaction(emoji);
  }

  public getCumulativeStats(streamId: string): Map<EmojiType, number> {
    return new Map(this.cumulativeTotals.get(streamId) ?? []);
  }

  public getTimeSeriesHistory(streamId: string): Map<EmojiType, number>[] {
    return this.timeSeriesStore.get(streamId) ?? [];
  }

  public flushAllBuffers(): void {
    for (const [streamId, buffer] of this.streamBuffers.entries()) {
      try {
        this.flushStream(streamId, buffer);
      } catch (err) {
        // One failing stream must not stop the others from being aggregated
        console.error("Flush failed for stream " + streamId + ": " + err);
      }
    }
  }

  private flushStream(streamId: string, buffer: StreamReactionBuffer): void {
    const deltaBatch = buffer.collectAndReset();

    let hasReactions = false;
    for (const val of deltaBatch.values()) {
      if (val > 0) {
        hasReactions = true;
        break;
      }
    }
    if (!hasReactions) return;

    // Update total counters
    if (!this.cumulativeTotals.has(streamId)) {
      const initial = new Map<EmojiType, number>();
      for (const type of Object.values(EmojiType)) {
        initial.set(type, 0);
      }
      this.cumulativeTotals.set(streamId, initial);
    }

    const totals = this.cumulativeTotals.get(streamId)!;
    for (const [type, delta] of deltaBatch.entries()) {
      const current = totals.get(type) ?? 0;
      totals.set(type, current + delta);
    }

    // Persist delta window
    if (!this.timeSeriesStore.has(streamId)) {
      this.timeSeriesStore.set(streamId, []);
    }
    this.timeSeriesStore.get(streamId)!.push(new Map(deltaBatch));

    this.broadcastDeltaSnapshot(streamId, deltaBatch);
  }

  private broadcastDeltaSnapshot(streamId: string, delta: Map<EmojiType, number>): void {
    console.log("BROADCAST -> Stream: " + streamId + " Delta: " + JSON.stringify(Object.fromEntries(delta.entries())));
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS LIVE REACTIONS DEMO ===");
  const service = new LiveReactionsService();
  
  service.submitReaction("user1", "stream123", EmojiType.FIRE);
  service.submitReaction("user2", "stream123", EmojiType.HEART);
  service.submitReaction("user3", "stream123", EmojiType.FIRE);
  
  service.flushAllBuffers();
  
  const totals = service.getCumulativeStats("stream123");
  console.log(\`Cumulative totals: \${JSON.stringify(Object.fromEntries(totals.entries()))}\`);
  totals.clear();
  console.log(\`FIRE total after clearing the returned copy: \${service.getCumulativeStats("stream123").get(EmojiType.FIRE)}\`);
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import random
import threading
from enum import Enum
from typing import Dict, List

class EmojiType(Enum):
    LIKE = "LIKE"
    HEART = "HEART"
    LAUGH = "LAUGH"
    WOW = "WOW"
    SAD = "SAD"
    FIRE = "FIRE"

class ReactionEvent:
    def __init__(self, user_id: str, stream_id: str, emoji_type: EmojiType):
        self.user_id = user_id
        self.stream_id = stream_id
        self.emoji_type = emoji_type
        self.timestamp_ms = int(time.time() * 1000)

class CounterShard:
    def __init__(self):
        self.counts: Dict[EmojiType, int] = {e: 0 for e in EmojiType}
        self.lock = threading.Lock()

    def increment(self, emoji_type: EmojiType) -> None:
        with self.lock:
            self.counts[emoji_type] += 1

    def flush_and_get(self) -> Dict[EmojiType, int]:
        with self.lock:
            snapshot = dict(self.counts)
            for e in EmojiType:
                self.counts[e] = 0
            return snapshot

class StreamReactionBuffer:
    def __init__(self, shard_count: int):
        self.shard_count = shard_count
        self.shards = [CounterShard() for _ in range(shard_count)]

    def record_reaction(self, emoji_type: EmojiType) -> None:
        shard_idx = random.randint(0, self.shard_count - 1)
        self.shards[shard_idx].increment(emoji_type)

    def collect_and_reset(self) -> Dict[EmojiType, int]:
        aggregated = {e: 0 for e in EmojiType}
        for shard in self.shards:
            shard_data = shard.flush_and_get()
            for emoji_type, count in shard_data.items():
                aggregated[emoji_type] += count
        return aggregated

class LiveReactionsService:
    def __init__(self, shard_count: int = 4):
        self.stream_buffers: Dict[str, StreamReactionBuffer] = {}
        self.time_series_store: Dict[str, List[Dict[EmojiType, int]]] = {}
        self.cumulative_totals: Dict[str, Dict[EmojiType, int]] = {}
        self.shard_count = shard_count
        self.lock = threading.Lock()

    def submit_reaction(self, user_id: str, stream_id: str, emoji: EmojiType) -> None:
        with self.lock:
            if stream_id not in self.stream_buffers:
                self.stream_buffers[stream_id] = StreamReactionBuffer(self.shard_count)
            buffer = self.stream_buffers[stream_id]
        
        buffer.record_reaction(emoji)

    def get_cumulative_stats(self, stream_id: str) -> Dict[EmojiType, int]:
        with self.lock:
            return dict(self.cumulative_totals.get(stream_id, {}))

    def get_time_series_history(self, stream_id: str) -> List[Dict[EmojiType, int]]:
        return self.time_series_store.get(stream_id, [])

    def flush_all_buffers(self) -> None:
        # Expected to be called by scheduling system thread every 100ms
        for stream_id, buffer in list(self.stream_buffers.items()):
            try:
                self._flush_stream(stream_id, buffer)
            except Exception as exc:
                # One failing stream must not stop the others from being aggregated
                print("Flush failed for stream " + stream_id + ": " + str(exc))

    def _flush_stream(self, stream_id: str, buffer: "StreamReactionBuffer") -> None:
        delta_batch = buffer.collect_and_reset()
        
        has_reactions = any(v > 0 for v in delta_batch.values())
        if not has_reactions:
            return

        with self.lock:
            if stream_id not in self.cumulative_totals:
                self.cumulative_totals[stream_id] = {e: 0 for e in EmojiType}
            totals = self.cumulative_totals[stream_id]
            for emoji_type, count in delta_batch.items():
                totals[emoji_type] += count

            if stream_id not in self.time_series_store:
                self.time_series_store[stream_id] = []
            self.time_series_store[stream_id].append(dict(delta_batch))

        self._broadcast_delta_snapshot(stream_id, delta_batch)

    def _broadcast_delta_snapshot(self, stream_id: str, delta: Dict[EmojiType, int]) -> None:
        delta_str = {e.value: c for e, c in delta.items()}
        print("BROADCAST -> Stream: " + stream_id + " Delta: " + str(delta_str))

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON LIVE REACTIONS DEMO ===")
    service = LiveReactionsService()
    
    service.submit_reaction("user1", "stream123", EmojiType.FIRE)
    service.submit_reaction("user2", "stream123", EmojiType.HEART)
    service.submit_reaction("user3", "stream123", EmojiType.FIRE)
    
    service.flush_all_buffers()
    
    totals = service.get_cumulative_stats("stream123")
    totals_str = {e.value: c for e, c in totals.items()}
    print(f"Cumulative totals: {totals_str}")
    totals.clear()
    print(f"FIRE total after clearing the returned copy: {service.get_cumulative_stats('stream123')[EmojiType.FIRE]}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "72-live-reactions",
  quickCard: {
    kind: "lld",
    entities: [
      "LiveReactionsService",
      "StreamReactionBuffer",
      "CounterShard",
      "ReactionEvent",
      "EmojiType",
    ],
    patterns: [
      { pattern: "Sharded counter", where: "`StreamReactionBuffer` routes each reaction to a random `CounterShard` of atomic counters." },
      { pattern: "Aggregator", where: "A scheduled job flushes every shard each 100ms into cumulative totals and a time-series window." },
      { pattern: "Delta broadcast", where: "`broadcastDeltaSnapshot()` sends only the per-window delta and skips windows with no reactions." },
    ],
    keyIdea: "A count is associative, so a hot counter can be split. Each reaction bumps a random shard, and every 100ms the aggregator sums the shards into a delta and broadcasts only that delta, skipping empty windows.",
    hazard: "Losing or double counting reactions during a flush. `CounterShard.flushAndGet()` does an atomic `getAndSet(0)` per emoji, so increments arriving mid-flush land in the zeroed counter and appear in the next window.",
    extensions: [
      "Rate limit per user before `submitReaction()` so one client cannot dominate a stream.",
      "Choose shard count per stream from its write rate instead of a fixed `defaultShardCount`.",
      "Trim `timeSeriesStore` to a rolling window or move history to a time-series database.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A reaction arrives in the middle of flushAllBuffers. How can it be neither lost nor counted twice?",
        answer: "CounterShard.flushAndGet calls getAndSet(0) on each AtomicLong, which reads the old value and writes zero as one atomic step. An increment that runs just before it is included in the returned snapshot, and one that runs just after goes into the fresh zero and is returned in the next tick. Each increment is therefore counted in exactly one window. The flush is not a snapshot of all six emoji at one instant, so a delta may show a LIKE from just after a HEART was read, which is fine because only the totals matter.",
        level: "senior",
      },
      {
        question: "What can a reader see through getCumulativeStats while the aggregator is updating totals?",
        answer: "getCumulativeStats now returns a copy, so a caller can no longer mutate the live inner map. The copy is still taken while flushAllBuffers may be mid loop with one put per emoji, so a reader can see FIRE already raised by this window while HEART still has the old value. The numbers are never lost because the flusher is one thread, but the view is not one consistent window. Build a new immutable map each tick and swap it in with one put, so readers always get a whole window. The cost is a small allocation every 100 milliseconds per active stream.",
        level: "senior",
      },
      {
        question: "broadcastDeltaSnapshot starts throwing because a socket layer fails. What happens to aggregation?",
        answer: "flushAllBuffers now wraps each stream in try and catch, because scheduleAtFixedRate silently cancels all later runs once a task throws. A failed broadcast for one stream is logged and the other streams still aggregate. The totals and history update run before broadcast, so a failed broadcast loses only the push and not the count. What remains is a stream that fails every tick, which logs forever and never retries the push. I would add a failure counter per stream and drop or quarantine it after a limit.",
        level: "senior",
      },
      {
        question: "How do you test the no loss property without sleeping for the 100 millisecond timer?",
        answer: "The demo sleeps 250 milliseconds and reads the totals. For a real test I would make flushAllBuffers package visible and let the constructor skip scheduling, or pass in the scheduler. Then start 8 threads that each submit 100000 reactions while a ninth thread calls flushAllBuffers in a loop. After the writers stop, flush once more and assert the cumulative totals sum to exactly 800000, and that the sum of timeSeriesStore deltas matches. Because flushing is manual there is no timing in the assertion.",
        level: "senior",
      },
      {
        question: "Why not drop CounterShard and use one LongAdder per emoji in Java?",
        answer: "LongAdder already stripes its value across cells by thread and sums on read, so it solves the same hot counter problem with less code and handles false sharing for you. sumThenReset also loses nothing, though it is weakly atomic like the six getAndSet calls here. The blueprint keeps explicit shards because it shows the associative idea and the same code ports to Python and TypeScript, which lack LongAdder. In production Java I would use LongAdder per emoji inside StreamReactionBuffer and delete the random routing. The cost is less control over shard placement.",
        level: "senior",
      },
      {
        question: "A client wants a chart of reactions per second. Why is timeSeriesStore not enough?",
        answer: "Each entry is a bare HashMap of counts. It holds no timestamp or window number, and flushAllBuffers skips windows with no reactions, so list position cannot be mapped to time and quiet seconds vanish. The same problem hits a late joiner who reads getCumulativeStats and then subscribes to deltas, since a delta may be missed or applied twice. I would store a WindowDelta with windowId, startMs and counts, broadcast that, and let clients ignore ids at or below their total. The cost is a few extra bytes per window and some bookkeeping.",
        level: "staff",
      },
      {
        question: "Traffic grows 10x and the service runs on many nodes. Which parts of this design stop scaling?",
        answer: "Each node has its own streamBuffers, so a stream's reactions are split across nodes and no single node knows the total. Have every node flush its shards on the tick as now, then send only the small delta to a per stream aggregator that sums them, so network cost depends on nodes and not on reactions. Memory also grows, because streamBuffers entries are never removed and timeSeriesStore is an unbounded queue per stream, so trim to a rolling window as the card suggests. The cost is that totals lag by one hop.",
        level: "staff",
      },
      {
        question: "One bot sends a million LIKE reactions a second. Where does user level protection go?",
        answer: "submitReaction takes a userId but never uses it, and ReactionEvent is only a shape that is never stored. So there is no per user check and the shards only count totals. Put a limiter before buffer.recordReaction, for example a token bucket per userId in a ConcurrentHashMap, and drop excess calls silently. The cost is that the limiter map becomes its own hot structure and needs expiry of idle users. For very large audiences use a cheap approximate check, since losing a few legitimate reactions is better than slowing the write path.",
        level: "staff",
      },
    ],
  },
  title: "Live Reactions System",
  order: 72,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>High-Throughput Reaction buffering</strong>: Uses an in-memory buffer to batch reaction events rather than writing them directly to the database.</li>
              <li><strong>Sharded Counter Architectures</strong>: Distributes concurrent write requests across independent counter shards to prevent lock contention.</li>
              <li><strong>Periodic 100ms Delta aggregations</strong>: Flushes, resets, and broadcasts aggregated delta counts at regular 100ms intervals.</li>
              <li><strong>Stateless Fan-out broadcasting</strong>: Pushes small delta batches to active viewers instead of re-broadcasting total cumulative stats.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Direct Client WebSocket connections</strong>: Mocks socket dispatch endpoints, connection servers, and browser clients.</li>
              <li><strong>Physical Time-Series Database layers</strong>: Mocks persistence using in-memory queues instead of integrating concrete InfluxDB or TimescaleDB instances.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The service routes each reaction into one of several per-stream counter shards, then a scheduled aggregator flushes all shards into cumulative totals and broadcasts the delta. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Live Reactions System  ·  UML Class Diagram
================================================================================================================

  ┌────────────────────────────────────────────────────────────┐
  │                    LiveReactionsService                    │
  ├────────────────────────────────────────────────────────────┤
  │ - streamBuffers: Map<String, StreamReactionBuffer>         │
  │ - timeSeriesStore: Map<String, Queue<Map<EmojiType,Long>>> │
  │ - cumulativeTotals: Map<String, Map<EmojiType, Long>>      │
  │ - aggregatorScheduler: ScheduledExecutorService            │
  │ - defaultShardCount: int                                   │
  ├────────────────────────────────────────────────────────────┤
  │ + submitReaction(user, stream, emoji)  «AHA random shard»  │
  │ + getCumulativeStats(stream)                               │
  │ - flushAllBuffers()  «AHA flush+reset+delta»               │
  │ - broadcastDeltaSnapshot(stream, delta)                    │
  └─────────────┬──────────────────────────────────────────────┘
                │
                ├──────────────────────────────────┬───────────────────────────────┐
                │ owns per stream                  │ input shape (not stored)      │ emoji kinds
                ▼                                  ▼                               ▼
  ┌───────────────────────────┐     ┌─────────────────────────────┐     ┌─────────────────────┐
  │   StreamReactionBuffer    │     │        ReactionEvent        │     │       «enum»        │
  ├───────────────────────────┤     ├─────────────────────────────┤     │      EmojiType      │
  │ - shards: CounterShard[]  │     │ - userId, streamId: String  │     ├─────────────────────┤
  │ - shardCount: int         │     │ - emojiType: EmojiType      │     │ LIKE, HEART, LAUGH  │
  ├───────────────────────────┤     │ - timestampMs: long         │     │ WOW, SAD, FIRE      │
  │ + recordReaction(type)    │     └─────────────────────────────┘     └─────────────────────┘
  │ + collectAndReset()       │
  └───────────────────────────┘
                ◆ shards[]
                │
                ▼
  ┌───────────────────────────────────────┐
  │             CounterShard              │
  ├───────────────────────────────────────┤
  │ - counts: Map<EmojiType, AtomicLong>  │
  ├───────────────────────────────────────┤
  │ + increment(type)                     │
  │ + flushAndGet()  «atomic getAndSet»   │
  └───────────────────────────────────────┘

  StreamReactionBuffer ◆── CounterShard[]  (random routing)   ·   counts aggregate associatively: total = Σ shards

  AHA: a count is ASSOCIATIVE, so sharding is safe: each reaction bumps a RANDOM shard, splitting the hot key
  across independent atomic counters. The aggregator does flushAndGet = atomic getAndSet(0), so increments arriving
  mid-flush land in the freshly-zeroed counter (no loss, no double count). Only the per-window DELTA is broadcast.

  Legend:   ──▶ association    ◆── composition (owns)    «enum» emoji types    Σ = sum across shards
`} />
          <ul>
            <li><strong>CounterShard</strong>: Holds one atomic counter per emoji type and supports a flush-and-reset snapshot.</li>
            <li><strong>StreamReactionBuffer</strong>: Owns an array of shards and spreads writes across them to break up hot-key contention.</li>
            <li><strong>Aggregator</strong>: A scheduled job sums shard deltas, updates cumulative totals, stores a window, and fans out the delta.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Aggregator Pattern</strong>: A scheduled job batches in-memory counts into per-window deltas, cumulative totals and a time series, so no database sits on the write path.</li>
            <li><strong>Sharded Counter Pattern</strong>: Each stream splits its hot counters across several shards. Java uses lock-free atomics, Python uses one small lock per shard, and TypeScript needs no protection on its single thread.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>CounterShard</code> only counts, <code>StreamReactionBuffer</code> only routes and sums shards, and <code>LiveReactionsService</code> owns the flush schedule, history and broadcast.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Counter Sharding & Flush-Reset Delta Aggregation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Millions of reactions per second on one stream would melt a single counter. The design survives this by splitting the write path and batching the read path.</p>
          <h3>Sharding To Break The Hot Key</h3>
          <p>A single atomic counter for a viral stream becomes a contention point where every thread fights for the same cache line. The aha moment is that a count is associative: the total is just the sum of parts. So each reaction increments one of many shards chosen at random, spreading writers across independent counters. Contention drops by roughly the shard count because any two writers rarely touch the same shard.</p>
          <h3>Flush And Reset Without Losing Events</h3>
          <p>Every tick the aggregator reads each shard and resets it to zero in one atomic step. Using a single get-and-set means increments that arrive mid-flush land cleanly in the freshly zeroed counter and are captured in the next window, so no reaction is dropped and none is double counted. Summing the shard snapshots gives the delta for the window.</p>
          <h3>Broadcasting Deltas, Not Totals</h3>
          <p>Sending the full cumulative total to every viewer each tick wastes bandwidth. Instead the service broadcasts only the per-window delta and lets clients add it to their running total. It also skips the broadcast entirely when a window saw no reactions, keeping idle streams silent.</p>
          <ol>
            <li>Route each reaction to a random shard and bump its atomic counter.</li>
            <li>On each tick, atomically read and zero every shard.</li>
            <li>Sum shard snapshots into the window delta and cumulative total.</li>
            <li>Broadcast only the delta, and skip empty windows.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Write Path Sharding & Delta Event Broadcasting</h3>
          <ol>
            <li><strong>Concurrent Reaction Submission (Write Path)</strong>:
              <ol type="a">
                <li>Receive user reaction request (e.g. <code>LIKE</code> on <code>StreamA</code>).</li>
                <li>Fetch the stream buffer and assign the request to a random counter shard to prevent write contention.</li>
                <li>Increment the atomic counter corresponding to the reaction type in O(1).</li>
              </ol>
            </li>
            <li><strong>Scheduled Aggregation & Broadcast (Flush Path)</strong>:
              <ol type="a">
                <li>Every 100ms, collect counts across all shards for each active stream.</li>
                <li>Reset the counters atomically to zero during collection to capture new events in the next window.</li>
                <li>Calculate total delta counts, update cumulative totals, persist historical windows, and broadcast delta updates to viewers.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            Many writers hit the same stream while a flush runs in the background, so counters must never lose or double count a reaction.
          </p>
          <ul>
            <li><strong>Atomic Resets</strong>: In Java each flush uses <code>AtomicLong.getAndSet(0)</code>, so an increment arriving mid-flush lands in the zeroed counter and shows up in the next window.</li>
            <li><strong>Sharded Writes</strong>: Random shard selection spreads writers across independent counters, so two threads rarely touch the same one. Java stays lock-free, while Python takes a short lock per shard and a service lock only to create a stream buffer.</li>
            <li><strong>Single Flusher</strong>: One scheduler thread in Java owns cumulative totals and the history queue, so only one thread ever updates them.</li>
            <li><strong>Known Limits</strong>: The Python and TypeScript blueprints expect the caller to run <code>flush_all_buffers()</code> or <code>flushAllBuffers()</code> on a timer. Python reads history without a lock, which is acceptable for an approximate display. Cumulative stats are returned as a copy in every language. TypeScript runs on one event loop thread and needs no locks.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating sharded counters, periodic flushing, time-series history tracking, and delta broadcasting in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Live reactions is a high-write aggregation problem, so it connects to other counter, metrics, and real-time designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/74-like-count-sharded" className="content-internal-link">Sharded Like Count</Link> uses the same sharded-counter idea for like counts.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares windowed flush-and-aggregate mechanics.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/76-realtime-dashboard" className="content-internal-link">Realtime Dashboard</Link> consumes these broadcast deltas.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates sharding, aggregation, and broadcast.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> is the alternative to sharding when reads dominate writes.</li>
          </ul>
        </div>
      ),
    },
  ],
};
