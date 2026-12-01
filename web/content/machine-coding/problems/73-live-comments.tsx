import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Live Comments System";
export const summary = "Design a live comment system for streaming events that handles high-volume comment ingestion, orders comments by timestamp, applies moderation filtering, and delivers paginated comment streams to viewers.";
export const category = "Real-time";
export const difficulty = 3;
export const keyFocus = "Buffer Management, Ordering";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;

enum ModerationStatus {
    PENDING, APPROVED, REJECTED
}

class Comment {
    private final String id;
    private final String streamId;
    private final String authorId;
    private final String text;
    private final long timestampMs;
    private final long sequenceNumber;
    private final ModerationStatus status;

    public Comment(String id, String streamId, String authorId, String text, long sequenceNumber, ModerationStatus status) {
        this.id = id;
        this.streamId = streamId;
        this.authorId = authorId;
        this.text = text;
        this.timestampMs = System.currentTimeMillis();
        this.sequenceNumber = sequenceNumber;
        this.status = status;
    }

    public String getId() { return id; }
    public String getStreamId() { return streamId; }
    public String getAuthorId() { return authorId; }
    public String getText() { return text; }
    public long getTimestampMs() { return timestampMs; }
    public long getSequenceNumber() { return sequenceNumber; }
    public ModerationStatus getStatus() { return status; }
}

class LiveCommentsService {
    private final ConcurrentHashMap<String, ConcurrentLinkedQueue<Comment>> commentsStore = new ConcurrentHashMap<>(); // VOD Replay store
    private final ConcurrentHashMap<String, ConcurrentLinkedDeque<Comment>> catchUpBuffers = new ConcurrentHashMap<>(); // Circular memory buffers for catch-up
    private final ConcurrentHashMap<String, AtomicLong> sequenceGenerators = new ConcurrentHashMap<>();
    private final Set<String> moderationBlacklist = ConcurrentHashMap.newKeySet();
    private final int catchUpBufferSize = 50;

    public void addBlacklistWord(String word) {
        moderationBlacklist.add(word.toLowerCase());
    }

    // Ingestion pipeline: fast-path moderation -> sequencing -> buffer -> broadcast
    public Comment ingestComment(String authorId, String streamId, String text) {
        // 1. Moderation filter block
        ModerationStatus status = runModerationFilter(text);

        if (status == ModerationStatus.REJECTED) {
            return new Comment(UUID.randomUUID().toString(), streamId, authorId, text, -1, ModerationStatus.REJECTED);
        }

        // 2. Server-side atomic sequencing
        long sequence = sequenceGenerators.computeIfAbsent(streamId, k -> new AtomicLong(0)).incrementAndGet();
        String commentId = UUID.randomUUID().toString();
        Comment comment = new Comment(commentId, streamId, authorId, text, sequence, ModerationStatus.APPROVED);

        // 3. Persist to VOD archive list
        commentsStore.computeIfAbsent(streamId, k -> new ConcurrentLinkedQueue<>()).add(comment);

        // 4. Update circular catch-up buffer
        ConcurrentLinkedDeque<Comment> buffer = catchUpBuffers.computeIfAbsent(streamId, k -> new ConcurrentLinkedDeque<>());
        buffer.addLast(comment);
        while (buffer.size() > catchUpBufferSize) {
            buffer.pollFirst(); // evict oldest
        }

        // 5. Broadcast to online viewers
        broadcastComment(comment);

        return comment;
    }

    // Catch-up path for users joining stream
    public List<Comment> getJoinerCatchUpSnapshot(String streamId) {
        ConcurrentLinkedDeque<Comment> buffer = catchUpBuffers.get(streamId);
        if (buffer == null) {
            return Collections.emptyList();
        }
        return new ArrayList<>(buffer);
    }

    // VOD replay: retrieve all comments in a specific stream and time window
    public List<Comment> getVODReplayRange(String streamId, long startTimestampMs, long endTimestampMs) {
        ConcurrentLinkedQueue<Comment> store = commentsStore.get(streamId);
        if (store == null) {
            return Collections.emptyList();
        }
        return store.stream()
            .filter(c -> c.getTimestampMs() >= startTimestampMs && c.getTimestampMs() <= endTimestampMs)
            .sorted(Comparator.comparingLong(Comment::getSequenceNumber))
            .collect(Collectors.toList());
    }

    private ModerationStatus runModerationFilter(String text) {
        String lowerContent = text.toLowerCase();
        for (String badWord : moderationBlacklist) {
            if (lowerContent.contains(badWord)) {
                return ModerationStatus.REJECTED;
            }
        }
        return ModerationStatus.APPROVED;
    }

    private void broadcastComment(Comment comment) {
        System.out.println("BROADCAST COMMENT -> Stream: " + comment.getStreamId() + " [" + comment.getSequenceNumber() + "] " + comment.getAuthorId() + ": " + comment.getText());
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA LIVE COMMENTS SIMULATION ===");
        LiveCommentsService service = new LiveCommentsService();
        service.addBlacklistWord("spam");
        
        service.ingestComment("user1", "streamA", "Hello world!");
        service.ingestComment("user2", "streamA", "This is spam content");
        service.ingestComment("user3", "streamA", "Great stream!");
        
        List<Comment> recent = service.getJoinerCatchUpSnapshot("streamA");
        System.out.println("Catch-up size: " + recent.size());
        for (Comment c : recent) {
            System.out.println("Catch-up Comment: " + c.getText());
        }
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum ModerationStatus {
  PENDING = "PENDING",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED"
}

export interface Comment {
  id: string;
  streamId: string;
  authorId: string;
  text: string;
  timestampMs: number;
  sequenceNumber: number;
  status: ModerationStatus;
}

export class LiveCommentsService {
  private commentsStore = new Map<string, Comment[]>(); // VOD replay store
  private catchUpBuffers = new Map<string, Comment[]>(); // Recent catch-up circular buffer
  private sequenceGenerators = new Map<string, number>();
  private moderationBlacklist = new Set<string>();
  private readonly catchUpBufferSize = 50;

  public addBlacklistWord(word: string): void {
    this.moderationBlacklist.add(word.toLowerCase());
  }

  public ingestComment(authorId: string, streamId: string, text: string): Comment {
    const status = this.runModerationFilter(text);

    if (status === ModerationStatus.REJECTED) {
      return {
        id: crypto.randomUUID?.() ?? Math.random().toString(36).substring(2),
        streamId,
        authorId,
        text,
        timestampMs: Date.now(),
        sequenceNumber: -1,
        status: ModerationStatus.REJECTED
      };
    }

    // Server-assigned atomic sequence order
    const currentSeq = this.sequenceGenerators.get(streamId) ?? 0;
    const nextSeq = currentSeq + 1;
    this.sequenceGenerators.set(streamId, nextSeq);

    const commentId = crypto.randomUUID?.() ?? Math.random().toString(36).substring(2);
    const comment: Comment = {
      id: commentId,
      streamId,
      authorId,
      text,
      timestampMs: Date.now(),
      sequenceNumber: nextSeq,
      status: ModerationStatus.APPROVED
    };

    // Store in VOD list
    if (!this.commentsStore.has(streamId)) {
      this.commentsStore.set(streamId, []);
    }
    this.commentsStore.get(streamId)!.push(comment);

    // Update circular buffer
    if (!this.catchUpBuffers.has(streamId)) {
      this.catchUpBuffers.set(streamId, []);
    }
    const buffer = this.catchUpBuffers.get(streamId)!;
    buffer.push(comment);
    if (buffer.length > this.catchUpBufferSize) {
      buffer.shift(); // Evict oldest
    }

    this.broadcastComment(comment);

    return comment;
  }

  public getJoinerCatchUpSnapshot(streamId: string): Comment[] {
    return [...(this.catchUpBuffers.get(streamId) ?? [])];
  }

  public getVODReplayRange(streamId: string, startMs: number, endMs: number): Comment[] {
    const comments = this.commentsStore.get(streamId) ?? [];
    return comments
      .filter(c => c.timestampMs >= startMs && c.timestampMs <= endMs)
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }

  private runModerationFilter(text: string): ModerationStatus {
    const normalized = text.toLowerCase();
    for (const badWord of this.moderationBlacklist) {
      if (normalized.includes(badWord)) {
        return ModerationStatus.REJECTED;
      }
    }
    return ModerationStatus.APPROVED;
  }

  private broadcastComment(comment: Comment): void {
    console.log("BROADCAST COMMENT -> Stream: " + comment.streamId + " [" + comment.sequenceNumber + "] " + comment.authorId + ": " + comment.text);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS LIVE COMMENTS DEMO ===");
  const service = new LiveCommentsService();
  service.addBlacklistWord("spam");
  
  service.ingestComment("user1", "streamA", "Hello world!");
  service.ingestComment("user2", "streamA", "This is spam content");
  service.ingestComment("user3", "streamA", "Great stream!");
  
  const recent = service.getJoinerCatchUpSnapshot("streamA");
  console.log(\`Catch-up size: \${recent.length}\`);
  for (const c of recent) {
    console.log(\`Catch-up Comment: \${c.text}\`);
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
from enum import Enum
from typing import Dict, List, Set, Optional

import threading

class ModerationStatus(Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"

class Comment:
    def __init__(self, comment_id: str, stream_id: str, author_id: str, text: str, sequence_number: int, status: ModerationStatus):
        self.id = comment_id
        self.stream_id = stream_id
        self.author_id = author_id
        self.text = text
        self.timestamp_ms = int(time.time() * 1000)
        self.sequence_number = sequence_number
        self.status = status

class LiveCommentsService:
    def __init__(self):
        self.comments_store: Dict[str, List[Comment]] = {} # VOD store
        self.catch_up_buffers: Dict[str, List[Comment]] = {} # Circular buffers
        self.sequence_generators: Dict[str, int] = {}
        self.moderation_blacklist: Set[str] = set()
        self.catch_up_buffer_size = 50
        self.lock = threading.RLock()

    def add_blacklist_word(self, word: str) -> None:
        with self.lock:
            self.moderation_blacklist.add(word.lower())

    def ingest_comment(self, author_id: str, stream_id: str, text: str) -> Comment:
        with self.lock:
            # 1. Moderation filter
            status = self._run_moderation_filter(text)

            if status == ModerationStatus.REJECTED:
                return Comment(str(uuid.uuid4()), stream_id, author_id, text, -1, ModerationStatus.REJECTED)

            # 2. Server sequence assignment
            next_seq = self.sequence_generators.get(stream_id, 0) + 1
            self.sequence_generators[stream_id] = next_seq

            comment_id = str(uuid.uuid4())
            comment = Comment(comment_id, stream_id, author_id, text, next_seq, ModerationStatus.APPROVED)

            # 3. Add to VOD replay archive list
            if stream_id not in self.comments_store:
                self.comments_store[stream_id] = []
            self.comments_store[stream_id].append(comment)

            # 4. Update circular catch-up buffers
            if stream_id not in self.catch_up_buffers:
                self.catch_up_buffers[stream_id] = []
            buffer = self.catch_up_buffers[stream_id]
            buffer.append(comment)
            if len(buffer) > self.catch_up_buffer_size:
                buffer.pop(0) # Evict oldest

            # 5. Broadcast to connected channels
            self._broadcast_comment(comment)

            return comment

    def get_joiner_catch_up_snapshot(self, stream_id: str) -> List[Comment]:
        with self.lock:
            return list(self.catch_up_buffers.get(stream_id, []))

    def get_vod_replay_range(self, stream_id: str, start_ms: int, end_ms: int) -> List[Comment]:
        with self.lock:
            comments = self.comments_store.get(stream_id, [])
            filtered = [
                c for c in comments
                if c.timestamp_ms >= start_ms and c.timestamp_ms <= end_ms
            ]
        filtered.sort(key=lambda c: c.sequence_number)
        return filtered

    def _run_moderation_filter(self, text: str) -> ModerationStatus:
        with self.lock:
            normalized = text.lower()
            for bad_word in self.moderation_blacklist:
                if bad_word in normalized:
                    return ModerationStatus.REJECTED
            return ModerationStatus.APPROVED

    def _broadcast_comment(self, comment: Comment) -> None:
        print("BROADCAST COMMENT -> Stream: " + comment.stream_id + " [" + str(comment.sequence_number) + "] " + comment.author_id + ": " + comment.text)

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON LIVE COMMENTS DEMO ===")
    service = LiveCommentsService()
    service.add_blacklist_word("spam")
    
    service.ingest_comment("user1", "streamA", "Hello world!")
    service.ingest_comment("user2", "streamA", "This is spam content")
    service.ingest_comment("user3", "streamA", "Great stream!")
    
    recent = service.get_joiner_catch_up_snapshot("streamA")
    print(f"Catch-up size: {len(recent)}")
    for c in recent:
        print(f"Catch-up Comment: {c.text}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "73-live-comments",
  quickCard: {
    kind: "lld",
    entities: [
      "LiveCommentsService",
      "Comment",
      "ModerationStatus",
    ],
    patterns: [
      { pattern: "Chain of Responsibility", where: "Moderation is a chain of checks. Today it is the blacklist scan in `runModerationFilter()`, and a deeper NLP screen could chain behind it." },
      { pattern: "Iterator or Cursor", where: "Replay pulls paginated chunks from the archive instead of loading a whole stream at once." },
      { pattern: "Single Responsibility", where: "Text analysis, sequence assignment and VOD persistence are kept as separate concerns." },
    ],
    keyIdea: "Decide order at one point. The server stamps a monotonic per-stream sequence number after moderation, so rejects never spend a number and every viewer renders the same despite client clock drift. A bounded deque serves joiners and a full archive serves replay.",
    hazard: "Two threads ingesting on one stream could get the same sequence number. Each stream owns an `AtomicLong` used via `incrementAndGet()`, and the catch-up buffer is a `ConcurrentLinkedDeque` so appends and oldest-first evictions stay safe.",
    extensions: [
      "Chain a heavier check such as an NLP screen behind the blacklist scan so only comments that pass the fast path pay for it.",
      "Resume after reconnect: the client sends its last seen `sequenceNumber` and gets only newer comments from the catch-up deque.",
      "Cursor-based pagination on `sequenceNumber` for `getVODReplayRange()` instead of returning the whole window.",
    ],
  },
  title: "Live Comments System",
  order: 73,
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
              <li><strong>Strict Server-Side Comment Sequencing</strong>: Assigns monotonic sequence IDs to prevent out-of-order comments.</li>
              <li><strong>Synchronous Word Filtering</strong>: Moderates content using quick, lock-free keyword matching algorithms.</li>
              <li><strong>In-Memory Catch-Up buffers</strong>: Keeps circular caches of the last 50 approved comments to bootstrap joining viewers.</li>
              <li><strong>Historical VOD replay aggregates</strong>: Archives approved content to support indexed replays at specific stream times.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Web Socket Framing Protocol</strong>: Mocks socket connections and protocol upgrades (Socket.io or raw ws).</li>
              <li><strong>Machine Learning Moderation Models</strong>: Simplifies image classification and complex deep-learning NLP pipelines.</li>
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
          <p>The service moderates each comment, stamps it with a server-assigned sequence, archives it for replay, and keeps a bounded catch-up buffer for new joiners. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Live Comments System  ·  UML Class Diagram
================================================================================================================

          ┌───────────────────────────────────────────────────────────────┐
          │                      LiveCommentsService                      │
          ├───────────────────────────────────────────────────────────────┤
          │ - commentsStore: Map<String, Queue<Comment>>                  │
          │ - catchUpBuffers: Map<String, Deque<Comment>>                 │
          │ - sequenceGenerators: Map<String, AtomicLong>                 │
          │ - moderationBlacklist: Set<String>                            │
          │ - catchUpBufferSize: int                                      │
          ├───────────────────────────────────────────────────────────────┤
          │ + ingestComment(author, stream, text)  «AHA moderate -> seq»  │
          │ + getJoinerCatchUpSnapshot(stream)                            │
          │ + getVODReplayRange(stream, start, end)                       │
          │ - runModerationFilter(text)  broadcastComment(c)              │
          └───────────────────────────────┬───────────────────────────────┘
                                          │
                      ┌───────────────────┴────────────────────┐
                      │ stores & buffers                       │ gate status
                      ▼                                        ▼
  ┌──────────────────────────────────────┐          ┌────────────────────┐
  │               Comment                │          │       «enum»       │
  ├──────────────────────────────────────┤          │  ModerationStatus  │
  │ - id, streamId, authorId: String     │          ├────────────────────┤
  │ - text: String                       │          │ PENDING, APPROVED  │
  │ - timestampMs, sequenceNumber: long  │          │ REJECTED           │
  │ - status: ModerationStatus           │          └────────────────────┘
  └──────────────────────────────────────┘

  commentsStore: full archive (VOD window)   ·   catchUpBuffers: bounded deque, evicts oldest (recent catch-up)

  AHA: ordering is decided at ONE point -- the server assigns a monotonic sequenceNumber per stream, so every
  viewer renders identically despite clock drift. Moderation runs BEFORE sequencing so rejects never spend a number
  (dense, gap-free sequence). Two stores: bounded deque = O(1) catch-up in fixed memory; archive = on-demand replay.

  Legend:   ──▶ association    «enum» moderation gate    deque bounded by catchUpBufferSize
`} />
          <ul>
            <li><strong>Comment</strong>: Carries a server-assigned <code>sequenceNumber</code> and a moderation status, which define ordering and visibility.</li>
            <li><strong>Catch-up buffer</strong>: A bounded deque of recent comments that bootstraps a viewer joining mid-stream.</li>
            <li><strong>Comments store</strong>: The full per-stream archive that powers windowed VOD replay.</li>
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
            <li><strong>Chain of Responsibility Pattern</strong>: Structures moderation filters as a chain of checks (e.g. blacklist checking followed by deep NLP screening).</li>
            <li><strong>Iterator / Cursor Pattern</strong>: Provides clean iteration mechanics to pull paginated comment chunks from VOD stores.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates text analysis, sequence number assignment, and VOD persistence.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Server Sequencing, Bounded Buffer & Window Replay",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A live comment feed must look identical to every viewer despite clients sending at wildly different times. Three mechanisms make that happen while keeping memory bounded.</p>
          <h3>Why Order On The Server</h3>
          <p>Client clocks drift and network latency varies, so trusting client timestamps would let comments arrive and render out of order. The aha moment is that ordering must be decided at a single point: the server assigns a monotonic sequence number per stream as each approved comment lands. Every viewer then renders by that sequence, so the conversation reads the same for everyone regardless of who lagged.</p>
          <h3>Moderate Before Sequencing</h3>
          <p>Moderation runs first, before a sequence is spent. Rejected comments never consume a number and never enter the archive, which keeps the sequence space dense and avoids gaps that would confuse clients. The fast path is a simple blacklist scan, structured so heavier checks could chain after it.</p>
          <h3>Bounded Catch-Up Versus Full Archive</h3>
          <p>A viewer joining mid-stream needs recent context, not the entire history. The design keeps two stores: a bounded deque that evicts its oldest entry once it exceeds a fixed size, giving instant catch-up in constant memory, and a full append-only archive used only for on-demand VOD replay over a time window. Separating hot recent reads from cold historical reads keeps the live path cheap.</p>
          <ol>
            <li>Run moderation before anything else and drop rejects early.</li>
            <li>Assign a monotonic server sequence to each approved comment.</li>
            <li>Append to the archive and push into the bounded catch-up deque.</li>
            <li>Serve joiners from the deque and replays from the archive by window.</li>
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
          <h3>Sequential Ordering & Backpressure Management</h3>
          <ol>
            <li><strong>Ordered Comment Ingestion</strong>:
              <ol type="a">
                <li>Run content text through active word-blocking filters. If violations are found, reject immediately.</li>
                <li>Acquire the next sequence number from the stream's counter.</li>
                <li>Write the comment to the persistent store and insert it into the circular buffer.</li>
                <li>Broadcast the comments in correct sequential order to prevent jitter.</li>
              </ol>
            </li>
            <li><strong>New Viewer Bootstrap (Join Feed)</strong>:
              <ol type="a">
                <li>When a new viewer joins the stream, retrieve the recent comment buffer snapshot.</li>
                <li>Send this snapshot immediately for initial rendering.</li>
                <li>Subscribe the viewer to the broadcast queue to start receiving live updates.</li>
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
            Securing comment streams under concurrent ingestion and moderation sweeps:
          </p>
          <ul>
            <li><strong>Atomic Sequence Assignment</strong>: Sequence generators use atomic counters to prevent duplicate sequence numbers during concurrent writes.</li>
            <li><strong>Concurrent Deques</strong>: Catch-up buffers use thread-safe deques to protect historical data during simultaneous writes and evictions.</li>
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
          <p>Production reference implementations demonstrating sequence generators, circular buffers, moderation filters, and VOD query engines in Java, TypeScript, and Python.</p>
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
          <p>Live comments blends ordered ingestion, moderation, and fan-out, so it connects to other real-time and messaging designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/72-live-reactions" className="content-internal-link">Live Reactions</Link> shares the high-volume streaming ingest path.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/71-mentions-tagging" className="content-internal-link">Mentions & Tagging</Link> shares content moderation and parsing.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/76-realtime-dashboard" className="content-internal-link">Realtime Dashboard</Link> shares live broadcast delivery concerns.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> composes moderation checks.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates moderation, sequencing, and storage.</li>
          </ul>
        </div>
      ),
    },
  ],
};
