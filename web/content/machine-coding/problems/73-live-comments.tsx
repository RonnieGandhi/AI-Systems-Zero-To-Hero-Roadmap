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
    private final ConcurrentHashMap<String, Object> streamLocks = new ConcurrentHashMap<>(); // one monitor per stream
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

        // Sequencing, storing and broadcasting happen under one per-stream lock,
        // so archive order, buffer order and broadcast order all match the sequence numbers.
        Object streamLock = streamLocks.computeIfAbsent(streamId, k -> new Object());
        synchronized (streamLock) {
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
        // Whole word match, so a banned word never blocks a longer harmless word
        Set<String> words = new HashSet<>(Arrays.asList(text.toLowerCase().split("[^a-z0-9]+")));
        for (String badWord : moderationBlacklist) {
            if (words.contains(badWord)) {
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
        service.ingestComment("user4", "streamA", "Spamalot is a fun show");
        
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
    // Whole word match, so a banned word never blocks a longer harmless word
    const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/));
    for (const badWord of this.moderationBlacklist) {
      if (words.has(badWord)) {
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
  service.ingestComment("user4", "streamA", "Spamalot is a fun show");
  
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
import re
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
            # Whole word match, so a banned word never blocks a longer harmless word
            words = set(re.split(r"[^a-z0-9]+", text.lower()))
            for bad_word in self.moderation_blacklist:
                if bad_word in words:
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
    service.ingest_comment("user4", "streamA", "Spamalot is a fun show")
    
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
      { pattern: "Server-side sequencer", where: "`ingestComment()` stamps each approved comment with a per-stream `AtomicLong` sequence number." },
      { pattern: "Bounded buffer", where: "`catchUpBuffers` keeps only the last `catchUpBufferSize` comments per stream and evicts the oldest." },
      { pattern: "Moderation gate", where: "`runModerationFilter()` runs before sequencing, so rejected comments are never stored or numbered." },
    ],
    keyIdea: "Decide order at one point. The server stamps a monotonic per-stream sequence number after moderation, so rejects never spend a number and every viewer renders the same despite client clock drift. A bounded deque serves joiners and a full archive serves replay.",
    hazard: "Two threads ingesting on one stream could get duplicate or out-of-order sequence numbers. Each stream owns an `AtomicLong`, and a per-stream lock keeps numbering, archive append, buffer eviction and broadcast in the same order.",
    extensions: [
      "Chain a heavier check such as an NLP screen behind the blacklist scan so only comments that pass the fast path pay for it.",
      "Resume after reconnect: the client sends its last seen `sequenceNumber` and gets only newer comments from the catch-up deque.",
      "Cursor-based pagination on `sequenceNumber` for `getVODReplayRange()` instead of returning the whole window.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Each stream already has an AtomicLong, so why does ingestComment also need synchronized on a per stream lock?",
        answer: "The AtomicLong guarantees unique numbers, but not order of the steps that follow. Without the lock, thread A can take number 1 and thread B number 2, then B appends to commentsStore and calls broadcastComment first. Viewers would see 2 before 1. The synchronized block on the object from streamLocks covers the number, the archive add, the buffer eviction and the broadcast, so all four orders match. Different streams use different lock objects and never wait for each other. The cost is that a slow broadcast now blocks that one stream.",
        level: "senior",
      },
      {
        question: "Why does moderation run before sequencing, and what is the weakness of runModerationFilter?",
        answer: "A rejected comment returns early with sequenceNumber -1, so it never takes a number, never enters commentsStore and never reaches the buffer. That keeps the sequence for a stream dense with no gaps, so a client can detect a missing comment by a jump in numbers. The filter now splits the text into whole words and looks each banned word up in that set, so spam is blocked but Spamalot passes. What remains is that evasions such as s p a m or leetspeak slip through, and a word added by addBlacklistWord later does not affect comments already stored. A normalization step before the split would help with the first.",
        level: "senior",
      },
      {
        question: "How would you prove the ordering guarantee under concurrency with a test?",
        answer: "Start 8 threads released by one CountDownLatch, each calling ingestComment on the same stream 1000 times. Then read getVODReplayRange over a wide window and assert the sequence numbers are exactly 1 to 8000 with no gaps or repeats, and that the archive order already matches. To check broadcast order too, replace the println in broadcastComment with a listener that records sequence numbers and assert it is strictly increasing. Comment reads System.currentTimeMillis in its constructor, so for time window tests I would pass the timestamp or a Clock into Comment.",
        level: "senior",
      },
      {
        question: "getVODReplayRange gets slow on a long stream. Where is the cost and what do you change?",
        answer: "It streams the whole commentsStore queue, filters by timestampMs, and then sorts by sequenceNumber. The sort is wasted work, because the queue is appended under the stream lock and is already in sequence order. The scan is the real cost, since a one minute window reads every comment of a three hour stream. I would keep the archive in an indexed list or a time bucketed structure so the start can be found by binary search, and page with a cursor on sequenceNumber, as the card suggests. The cost is more bookkeeping on every append.",
        level: "senior",
      },
      {
        question: "A viewer joins and calls getJoinerCatchUpSnapshot, then subscribes to broadcasts. What can go wrong between those two steps?",
        answer: "Comments can be lost or shown twice. The snapshot is copied from catchUpBuffers without taking the stream lock, and the blueprint has no subscriber list, so any comment broadcast after the copy but before the viewer subscribes is missed. Subscribing first and snapshotting after avoids the gap but can deliver duplicates. The fix is to subscribe first, hold new comments in a small queue, take the snapshot, then drop anything whose sequenceNumber is not above the snapshot's highest. This is the same resume logic as the reconnect extension.",
        level: "staff",
      },
      {
        question: "A single stream gets 50000 comments per second and thousands of viewers. What fails first?",
        answer: "broadcastComment runs inside synchronized, so with real network sends one slow viewer would stall ingestion for the whole stream. Hold the lock only for the number, archive append and buffer update, then hand the comment to a per stream dispatcher queue that fans out after leaving the lock, preserving order because the queue is filled in sequence order. Add a bounded queue per viewer and drop or skip for slow ones, since they can resume from their last sequenceNumber. The cost is a delay before delivery and a policy for what a slow viewer misses.",
        level: "staff",
      },
      {
        question: "The service runs on several servers or restarts. What happens to sequence numbers and the archive?",
        answer: "sequenceGenerators and commentsStore are in process memory, so a restart resets a stream to 1 and duplicates numbers, and two servers handling one stream would each hand out their own sequence. Pick one owner per stream by hashing streamId, for example a partitioned log keyed by stream, so one writer orders each stream and the log offset becomes the sequence number. The archive moves to durable storage and only the catch-up buffer stays in memory. The cost is a failover step when the owner dies, during which that stream briefly accepts no comments.",
        level: "staff",
      },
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
              <li><strong>Synchronous Word Filtering</strong>: Moderates content using a quick blacklist keyword scan.</li>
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
          │ - streamLocks: Map<String, Object>                              │
  │ - streamLocks: Map<String, Object>                            │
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
            <li><strong>Server-Side Sequencer</strong>: One per-stream counter decides comment order, so clients never rely on their own clocks.</li>
            <li><strong>Bounded Buffer</strong>: The catch-up deque evicts its oldest comment once it passes a fixed size, which keeps join latency and memory constant.</li>
            <li><strong>Moderation Gate</strong>: A single blacklist check runs before sequencing. A heavier screen could later be chained behind it, but the blueprint contains only the one check.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Comment</code> is immutable data, and <code>LiveCommentsService</code> owns moderation, sequencing and storage as private steps. A larger system would split them into separate classes.</li>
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
                <li>Run content text through the word-blocking filter and reject immediately if a banned word is found.</li>
                <li>Take the stream's lock and acquire the next sequence number from its counter.</li>
                <li>Write the comment to the persistent store and insert it into the circular buffer.</li>
                <li>Broadcast the comment while still holding the lock, so broadcasts leave in sequence order.</li>
              </ol>
            </li>
            <li><strong>New Viewer Bootstrap (Join Feed)</strong>:
              <ol type="a">
                <li>When a new viewer joins the stream, retrieve the recent comment buffer snapshot.</li>
                <li>Send this snapshot immediately for initial rendering.</li>
                <li>In a full system, subscribe the viewer to the broadcast channel. The blueprint only prints broadcasts and has no subscriber list.</li>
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
            Many threads can ingest comments on the same stream, and joiners read the buffers while writes continue.
          </p>
          <ul>
            <li><strong>Atomic Sequence Assignment</strong>: Each stream has an <code>AtomicLong</code>, so two comments never share a number.</li>
            <li><strong>Per-Stream Lock</strong>: Java wraps sequencing, archive append, buffer eviction and broadcast in one <code>synchronized</code> block per stream. Without it two threads could take numbers 1 and 2 but append and broadcast them as 2 then 1. Different streams never contend.</li>
            <li><strong>Concurrent Collections</strong>: The archive queue and catch-up deque are concurrent, so joiners and replay readers copy a snapshot without taking the stream lock.</li>
            <li><strong>Other Languages</strong>: Python holds one re-entrant lock for the whole ingest path, which is simpler but serializes all streams together. TypeScript runs on a single event loop thread and needs no locking.</li>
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
            <li><Link prefetch={false} href="/machine-coding/problems/71-mentions-tagging" className="content-internal-link">Mentions & Tagging</Link> shares user text parsing and notification of other users.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/76-realtime-dashboard" className="content-internal-link">Realtime Dashboard</Link> shares live broadcast delivery concerns.</li>
          </ul>
          <h3>Design Patterns Worth Knowing</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> is how a heavier moderation screen could be added behind the blacklist check.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> is the guide for splitting moderation, sequencing and storage into classes.</li>
          </ul>
        </div>
      ),
    },
  ],
};
