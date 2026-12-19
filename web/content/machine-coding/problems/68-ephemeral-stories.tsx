import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Ephemeral Stories";
export const summary = "Design an ephemeral stories feature (Instagram/Snapchat style) where media posts expire after 24 hours, are visible to followers, support view tracking, and are archived for the creator.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Soft Delete, Expiry Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.Collectors;

class Story {
    private final String id;
    private final String creatorId;
    private final String mediaUrl;
    private final long createdAtMs;
    private final long expiresAtMs;
    private volatile boolean isExpired; // Soft Delete indicator
    private final Set<String> viewerIds;
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

    public Story(String id, String creatorId, String mediaUrl, long durationMs) {
        this.id = id;
        this.creatorId = creatorId;
        this.mediaUrl = mediaUrl;
        this.createdAtMs = System.currentTimeMillis();
        this.expiresAtMs = this.createdAtMs + durationMs;
        this.isExpired = false;
        this.viewerIds = ConcurrentHashMap.newKeySet();
    }

    public String getId() { return id; }
    public String getCreatorId() { return creatorId; }
    public String getMediaUrl() { return mediaUrl; }
    public long getCreatedAtMs() { return createdAtMs; }
    public long getExpiresAtMs() { return expiresAtMs; }
    
    public boolean isExpired(long now) {
        lock.readLock().lock();
        try {
            return isExpired || now > expiresAtMs;
        } finally {
            lock.readLock().unlock();
        }
    }

    public void markExpired() {
        lock.writeLock().lock();
        try {
            this.isExpired = true;
        } finally {
            lock.writeLock().unlock();
        }
    }

    public boolean getIsExpiredIndicator() {
        lock.readLock().lock();
        try {
            return isExpired;
        } finally {
            lock.readLock().unlock();
        }
    }

    public void addViewer(String userId) {
        viewerIds.add(userId);
    }

    public Set<String> getViewerIds() {
        return Collections.unmodifiableSet(viewerIds);
    }

    public int getViewCount() {
        return viewerIds.size();
    }
}

class ViewRecord {
    private final String userId;
    private final String storyId;
    private final long viewedAtMs;

    public ViewRecord(String userId, String storyId, long viewedAtMs) {
        this.userId = userId;
        this.storyId = storyId;
        this.viewedAtMs = viewedAtMs;
    }

    public String getUserId() { return userId; }
    public String getStoryId() { return storyId; }
    public long getViewedAtMs() { return viewedAtMs; }
}

class EphemeralStoryService {
    private final ConcurrentHashMap<String, Story> stories = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> followMatrix = new ConcurrentHashMap<>(); // userId -> following set
    private final ConcurrentLinkedQueue<ViewRecord> viewLog = new ConcurrentLinkedQueue<>();
    private final ScheduledExecutorService sweeperExecutor = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "StorySweeper");
        thread.setDaemon(true);
        return thread;
    });

    public EphemeralStoryService() {
        // Run background sweep every 500 milliseconds for demo responsiveness
        sweeperExecutor.scheduleAtFixedRate(this::purgeExpiredStories, 500, 500, TimeUnit.MILLISECONDS);
    }

    public void follow(String followerId, String followeeId) {
        followMatrix.computeIfAbsent(followerId, k -> ConcurrentHashMap.newKeySet()).add(followeeId);
    }

    public Story publishStory(String creatorId, String mediaUrl, long customDurationMs) {
        String storyId = UUID.randomUUID().toString();
        long duration = customDurationMs > 0 ? customDurationMs : 24 * 60 * 60 * 1000L; // Default 24h

        Story story = new Story(storyId, creatorId, mediaUrl, duration);
        stories.put(storyId, story);
        return story;
    }

    public List<Story> getActiveFeed(String userId) {
        Set<String> following = followMatrix.get(userId);
        if (following == null || following.isEmpty()) {
            return Collections.emptyList();
        }

        long now = System.currentTimeMillis();
        return stories.values().stream()
            .filter(story -> following.contains(story.getCreatorId()))
            .filter(story -> !story.isExpired(now))
            .sorted(Comparator.comparingLong(Story::getCreatedAtMs).reversed())
            .collect(Collectors.toList());
    }

    public void recordView(String userId, String storyId) {
        Story story = stories.get(storyId);
        if (story == null) {
            throw new IllegalArgumentException("Story does not exist.");
        }
        
        long now = System.currentTimeMillis();
        if (story.isExpired(now)) {
            throw new IllegalStateException("Cannot view an expired story.");
        }

        story.addViewer(userId);
        viewLog.offer(new ViewRecord(userId, storyId, now));
    }

    public List<Story> getCreatorArchive(String creatorId) {
        return stories.values().stream()
            .filter(story -> story.getCreatorId().equals(creatorId))
            .sorted(Comparator.comparingLong(Story::getCreatedAtMs).reversed())
            .collect(Collectors.toList());
    }

    public void purgeExpiredStories() {
        long now = System.currentTimeMillis();
        stories.values().forEach(story -> {
            if (!story.getIsExpiredIndicator() && now > story.getExpiresAtMs()) {
                story.markExpired(); // Soft Delete
                System.out.println("[SWEEPER] Auto-archived expired Story ID: " + story.getId() + " by Creator: " + story.getCreatorId());
            }
        });
    }

    public void shutdown() {
        sweeperExecutor.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA EPHEMERAL STORIES DEMO ===");
        EphemeralStoryService service = new EphemeralStoryService();

        // Setup social graph
        service.follow("Alice", "Bob");
        service.follow("Alice", "Charlie");

        // Bob publishes a story with 24 hours expiry
        Story bobsStory = service.publishStory("Bob", "https://media.com/bob_sunset.png", 24 * 60 * 60 * 1000L);
        System.out.println("Bob published story ID: " + bobsStory.getId());

        // Charlie publishes an ephemeral story with tiny duration (800ms) for testing expiration
        Story charliesStory = service.publishStory("Charlie", "https://media.com/charlie_coffee.png", 800L);
        System.out.println("Charlie published quick-expiry story ID: " + charliesStory.getId());

        // Alice fetches feed immediately
        List<Story> feedBefore = service.getActiveFeed("Alice");
        System.out.println("Alice's Active Feed count immediately: " + feedBefore.size());
        for (Story s : feedBefore) {
            System.out.println(" - Story by " + s.getCreatorId() + " (" + s.getMediaUrl() + ")");
        }

        // Alice views Bob's story
        service.recordView("Alice", bobsStory.getId());
        System.out.println("Alice viewed Bob's story. View count: " + bobsStory.getViewCount());

        // Sleep to let Charlie's story expire
        System.out.println("Waiting 1200ms for Charlie's story to expire...");
        Thread.sleep(1200);

        // Alice fetches feed again
        List<Story> feedAfter = service.getActiveFeed("Alice");
        System.out.println("Alice's Active Feed count after 1.2s: " + feedAfter.size());
        for (Story s : feedAfter) {
            System.out.println(" - Story by " + s.getCreatorId() + " (" + s.getMediaUrl() + ")");
        }

        // Alice tries to view Charlie's expired story (should fail)
        try {
            service.recordView("Alice", charliesStory.getId());
        } catch (Exception e) {
            System.out.println("Expected exception when viewing expired story: " + e.getMessage());
        }

        // Charlie can still see his own expired story in his private archive
        List<Story> charlieArchive = service.getCreatorArchive("Charlie");
        System.out.println("Charlie's archive count: " + charlieArchive.size());
        System.out.println("Charlie's archive story 1 expired state: " + charlieArchive.get(0).getIsExpiredIndicator());

        service.shutdown();
        System.out.println("=== END OF JAVA DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export class Story {
  public id: string;
  public creatorId: string;
  public mediaUrl: string;
  public createdAtMs: number;
  public expiresAtMs: number;
  public isExpired = false; // Soft Delete indicator
  public viewerIds = new Set<string>();

  constructor(id: string, creatorId: string, mediaUrl: string, durationMs: number) {
    this.id = id;
    this.creatorId = creatorId;
    this.mediaUrl = mediaUrl;
    this.createdAtMs = Date.now();
    this.expiresAtMs = this.createdAtMs + durationMs;
  }

  public getIsExpired(nowMs: number): boolean {
    return this.isExpired || nowMs > this.expiresAtMs;
  }

  public markAsExpired(): void {
    this.isExpired = true;
  }

  public addViewer(userId: string): void {
    this.viewerIds.add(userId);
  }

  public getViewCount(): number {
    return this.viewerIds.size;
  }
}

export interface ViewRecord {
  userId: string;
  storyId: string;
  viewedAtMs: number;
}

export class EphemeralStoryService {
  private stories = new Map<string, Story>();
  private followMatrix = new Map<string, Set<string>>(); // follower -> followees
  private viewLog: ViewRecord[] = [];
  private sweeperInterval: any;

  constructor() {
    // Run sweeper every 500ms
    this.sweeperInterval = setInterval(() => this.purgeExpiredStories(), 500);
  }

  public follow(followerId: string, followeeId: string): void {
    if (!this.followMatrix.has(followerId)) {
      this.followMatrix.set(followerId, new Set());
    }
    this.followMatrix.get(followerId)!.add(followeeId);
  }

  public publishStory(creatorId: string, mediaUrl: string, durationMs = 24 * 60 * 60 * 1000): Story {
    const storyId = crypto.randomUUID?.() ?? Math.random().toString(36).substring(2);
    const story = new Story(storyId, creatorId, mediaUrl, durationMs);
    this.stories.set(storyId, story);
    return story;
  }

  public getActiveFeed(userId: string): Story[] {
    const following = this.followMatrix.get(userId);
    if (!following || following.size === 0) {
      return [];
    }

    const now = Date.now();
    return Array.from(this.stories.values())
      .filter(story => following.has(story.creatorId))
      .filter(story => !story.getIsExpired(now))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  public recordView(userId: string, storyId: string): void {
    const story = this.stories.get(storyId);
    if (!story) {
      throw new Error("Story does not exist.");
    }

    const now = Date.now();
    if (story.getIsExpired(now)) {
      throw new Error("Cannot view an expired story.");
    }

    story.addViewer(userId);
    this.viewLog.push({ userId, storyId, viewedAtMs: now });
  }

  public getCreatorArchive(creatorId: string): Story[] {
    return Array.from(this.stories.values())
      .filter(story => story.creatorId === creatorId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  public purgeExpiredStories(): void {
    const now = Date.now();
    for (const story of this.stories.values()) {
      if (!story.isExpired && now > story.expiresAtMs) {
        story.markAsExpired(); // Soft delete eviction
        console.log(\`[SWEEPER] TS Auto-archived expired Story ID: \${story.id} by Creator: \${story.creatorId}\`);
      }
    }
  }

  public shutdown(): void {
    if (this.sweeperInterval) {
      clearInterval(this.sweeperInterval);
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS EPHEMERAL STORIES DEMO ===");
  const service = new EphemeralStoryService();

  service.follow("Alice", "Bob");
  service.follow("Alice", "Charlie");

  const bobsStory = service.publishStory("Bob", "https://media.com/bob.jpg");
  const charliesStory = service.publishStory("Charlie", "https://media.com/charlie.jpg", 800);

  console.log(\`Alice's Feed count: \${service.getActiveFeed("Alice").length}\`);
  
  service.recordView("Alice", bobsStory.id);
  console.log(\`Bob's Story View Count: \${bobsStory.getViewCount()}\`);

  console.log("Waiting 1.2 seconds for Charlie's story to expire...");
  await new Promise(resolve => setTimeout(resolve, 1200));

  console.log(\`Alice's Feed count post-expiry: \${service.getActiveFeed("Alice").length}\`);

  try {
    service.recordView("Alice", charliesStory.id);
  } catch (err: any) {
    console.log(\`Expected error viewing expired story: \${err.message}\`);
  }

  const charlieArchive = service.getCreatorArchive("Charlie");
  console.log(\`Charlie's private archive size: \${charlieArchive.length}\`);
  console.log(\`Is archive story expired? \${charlieArchive[0].isExpired}\`);

  service.shutdown();
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
import threading
from typing import Dict, List, Set, Optional

class Story:
    def __init__(self, story_id: str, creator_id: str, media_url: str, duration_ms: int):
        self.id = story_id
        self.creator_id = creator_id
        self.media_url = media_url
        self.created_at_ms = int(time.time() * 1000)
        self.expires_at_ms = self.created_at_ms + duration_ms
        self.is_expired = False # Soft delete status flag
        self.viewer_ids: Set[str] = set()
        self.lock = threading.Lock()

    def get_is_expired(self, now_ms: int) -> bool:
        with self.lock:
            return self.is_expired or now_ms > self.expires_at_ms

    def mark_expired(self) -> None:
        with self.lock:
            self.is_expired = True

    def add_viewer(self, user_id: str) -> None:
        with self.lock:
            self.viewer_ids.add(user_id)

    def get_view_count(self) -> int:
        with self.lock:
            return len(self.viewer_ids)

class ViewRecord:
    def __init__(self, user_id: str, story_id: str, viewed_at_ms: int):
        self.user_id = user_id
        self.story_id = story_id
        self.viewed_at_ms = viewed_at_ms

class EphemeralStoryService:
    def __init__(self):
        self.stories: Dict[str, Story] = {}
        self.follow_matrix: Dict[str, Set[str]] = {} # follower -> followees
        self.view_log: List[ViewRecord] = []
        self.is_running = True
        self.lock = threading.RLock()
        
        # Start a background sweeper thread
        self.sweeper_thread = threading.Thread(target=self._sweeper_loop, daemon=True)
        self.sweeper_thread.start()

    def follow(self, follower_id: str, followee_id: str) -> None:
        with self.lock:
            if follower_id not in self.follow_matrix:
                self.follow_matrix[follower_id] = set()
            self.follow_matrix[follower_id].add(followee_id)

    def publish_story(self, creator_id: str, media_url: str, duration_ms: int = 24 * 60 * 60 * 1000) -> Story:
        story_id = str(uuid.uuid4())
        story = Story(story_id, creator_id, media_url, duration_ms)
        with self.lock:
            self.stories[story_id] = story
        return story

    def get_active_feed(self, user_id: str) -> List[Story]:
        with self.lock:
            following = self.follow_matrix.get(user_id, set())
            if not following:
                return []
            
            now_ms = int(time.time() * 1000)
            feed_stories = [
                story for story in self.stories.values()
                if story.creator_id in following and not story.get_is_expired(now_ms)
            ]
            feed_stories.sort(key=lambda s: s.created_at_ms, reverse=True)
            return feed_stories

    def record_view(self, user_id: str, story_id: str) -> None:
        with self.lock:
            story = self.stories.get(story_id)
        if not story:
            raise ValueError("Story does not exist.")

        now_ms = int(time.time() * 1000)
        if story.get_is_expired(now_ms):
            raise ValueError("Cannot view an expired story.")

        story.add_viewer(user_id)
        with self.lock:
            self.view_log.append(ViewRecord(user_id, story_id, now_ms))

    def get_creator_archive(self, creator_id: str) -> List[Story]:
        with self.lock:
            archive_stories = [
                story for story in self.stories.values()
                if story.creator_id == creator_id
            ]
            archive_stories.sort(key=lambda s: s.created_at_ms, reverse=True)
            return archive_stories

    def _sweeper_loop(self) -> None:
        while self.is_running:
            time.sleep(0.5)
            self.purge_expired_stories()

    def purge_expired_stories(self) -> None:
        now_ms = int(time.time() * 1000)
        with self.lock:
            for story in self.stories.values():
                if not story.get_is_expired(now_ms) and now_ms > story.expires_at_ms:
                    story.mark_expired() # Soft delete
                    print(f"[SWEEPER] Python Auto-archived expired Story ID: {story.id} by Creator: {story.creator_id}")

    def shutdown(self) -> None:
        self.is_running = False

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON EPHEMERAL STORIES DEMO ===")
    service = EphemeralStoryService()

    service.follow("Alice", "Bob")
    service.follow("Alice", "Charlie")

    b_story = service.publish_story("Bob", "https://media.com/bob.jpg")
    c_story = service.publish_story("Charlie", "https://media.com/charlie.jpg", 800)

    print(f"Alice feed size immediately: {len(service.get_active_feed('Alice'))}")

    service.record_view("Alice", b_story.id)
    print(f"Bob story view count: {b_story.get_view_count()}")

    print("Waiting 1.2s for Charlie's story to expire...")
    time.sleep(1.2)

    print(f"Alice feed size post-expiry: {len(service.get_active_feed('Alice'))}")

    try:
        service.record_view("Alice", c_story.id)
    except Exception as e:
        print(f"Expected view error: {e}")

    archive = service.get_creator_archive("Charlie")
    print(f"Charlie archive size: {len(archive)}")
    print(f"Is archive story expired? {archive[0].get_is_expired(int(time.time()*1000))}")

    service.shutdown()
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "68-ephemeral-stories",
  quickCard: {
    kind: "lld",
    entities: [
      "EphemeralStoryService",
      "Story",
      "ViewRecord",
    ],
    patterns: [
      { pattern: "Filter", where: "Feed queries drop expired stories while the creator archive ignores the flag, so one dataset serves two views." },
      { pattern: "Soft Delete", where: "The sweeper flips `isExpired` rather than removing the record, which keeps it in the creator archive." },
    ],
    keyIdea: "Expiry needs two cooperating mechanisms. Each `Story` stores an absolute `expiresAtMs`, so reads check the flag or `now > expiresAtMs` and are always right. A background sweeper only flips the flag for housekeeping.",
    hazard: "Serving a story after its deadline, or counting a viewer twice. Reads recheck the timestamp so a late sweeper leaks nothing, `isExpired` is `volatile`, and viewers sit in a concurrent set so repeat views count once.",
    extensions: [
      "Story highlights that pin a story past 24 hours by exempting it from the sweeper.",
      "Cache or paginate each user's feed instead of scanning every story in `getActiveFeed()`.",
      "A second sweep that hard deletes archived stories after a retention period.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The sweeper already marks stories expired, so why do feeds still recheck the timestamp?",
        answer: "The sweeper runs every 500 milliseconds, so a story can be past its deadline for up to half a second before purgeExpiredStories flips isExpired. Story.isExpired(now) returns the flag OR now > expiresAtMs, so getActiveFeed and recordView are correct on their own and the sweeper only does housekeeping. If the sweeper thread died or the machine paused, feeds would still hide expired stories. The cost is one extra long comparison per story per read, which is negligible next to the stream scan.",
        level: "senior",
      },
      {
        question: "Alice taps Bob's story twice at the same instant from two threads. What is the view count and what is in the log?",
        answer: "The count is one, because Story.viewerIds is a ConcurrentHashMap key set and add is atomic, so the second add is a no-op. The log is different. recordView always calls viewLog.offer after addViewer, so the ConcurrentLinkedQueue gets two ViewRecord entries. That fits the blueprint, which treats the set as the unique viewer list and the log as every accepted view. If analytics must also be unique, make addViewer return a boolean from Set.add and offer the ViewRecord only when it is true.",
        level: "senior",
      },
      {
        question: "A story expires between the isExpired check and addViewer inside recordView. Is that a bug?",
        answer: "It is a harmless window, not a corruption. recordView checks story.isExpired(now) and then calls addViewer without holding any lock across both. The flag only turns true at or after expiresAtMs, so the worst case is one view recorded a few milliseconds past the deadline. If the product needs a hard cutoff, add a Story method that checks and adds under one lock. Otherwise leave it, since a stricter lock would make every viewer contend with the sweeper for almost no benefit.",
        level: "senior",
      },
      {
        question: "How do you test expiry deterministically without sleeping like the demo does?",
        answer: "The demo publishes an 800 millisecond story and calls Thread.sleep, which is slow and flaky. Story.isExpired(long now) already takes the time as an argument, so a unit test can pass any now directly. The gap is that Story and the service call System.currentTimeMillis inside the constructor, getActiveFeed, recordView and purgeExpiredStories. I would inject a Clock into both, pass it to Story, and call purgeExpiredStories by hand with a fake clock, so the 500 millisecond sweeper thread is not part of the test.",
        level: "senior",
      },
      {
        question: "Product wants story highlights that stay past 24 hours. What breaks in the current design?",
        answer: "Story.expiresAtMs is final and isExpired(now) always compares against it, so a pinned story would still vanish from feeds and get flagged by purgeExpiredStories. I would add a pinned field to Story and make isExpired return false when pinned, and have the sweeper skip pinned stories. A separate Highlight entity that points at a story id is cleaner if highlights need titles or ordering. The cost is that the expiry rule now lives in two places, so keep it in Story and let the service never duplicate it.",
        level: "staff",
      },
      {
        question: "At 10x more stories and many app servers, which parts of this design stop working?",
        answer: "getActiveFeed streams every story in the stories map for every request, and purgeExpiredStories also scans all of them every 500 milliseconds, and the map never drops an archived story. I would index stories by creator, in a sorted structure by createdAtMs, so a feed merges only the followed creators. Across servers, partition stories by creatorId so one node owns each creator and the in memory viewLog and followMatrix move to a shared store. Lazy expiry still works there, but nodes then need synced clocks, or a small skew tolerance.",
        level: "staff",
      },
      {
        question: "Why poll with a scheduled sweeper and not set one timer per story or use a DelayQueue?",
        answer: "A timer per story or a DelayQueue ordered by expiresAtMs wakes exactly at the deadline and avoids scanning, but it needs every publishStory to register an entry and every future change, such as a highlight pin, to cancel it. Because Story.isExpired already makes reads correct, the sweeper timing does not affect correctness, so a simple scheduleAtFixedRate scan is enough at this size. I would switch to a DelayQueue only when the scan cost is visible, and keep a slower sweep as a safety net for entries that were lost.",
        level: "staff",
      },
    ],
  },
  title: "Ephemeral Stories",
  order: 68,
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
              <li><strong>Soft-Delete Expiry Lifecycles</strong>: Automatically updates stories to archived state after 24 hours rather than performing physical hard-deletion.</li>
              <li><strong>Follower Story Feed Builder</strong>: Aggregates, filters, and sorts non-expired stories from followees dynamically.</li>
              <li><strong>Atomic Story View Tracking</strong>: Viewers are kept in a concurrent set so repeat views by one user count once, and every accepted view is also appended to a log.</li>
              <li><strong>Creator Archive Access</strong>: Retains expired records in private creator listings while evicting them from general feeds.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Concrete Multi-CDN Media Resizing</strong>: Simplifies image compression, video chunking, and file-hosting details.</li>
              <li><strong>Full-Featured Direct Messaging</strong>: Omits real-time chat widgets, push alerts, and direct messaging features.</li>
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
          <p>The service owns the story registry, the follower graph, a view log, and a background sweeper. Each story carries its own expiry timestamp and soft-delete flag. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Ephemeral Stories  ·  UML Class Diagram
================================================================================================================

              ┌────────────────────────────────────────────────────┐
              │               EphemeralStoryService                │
              ├────────────────────────────────────────────────────┤
              │ - stories: ConcurrentHashMap<String, Story>        │
              │ - followMatrix: Map<String, Set<String>>           │
              │ - viewLog: ConcurrentLinkedQueue<ViewRecord>       │
              │ - sweeperExecutor: ScheduledExecutorService        │
              ├────────────────────────────────────────────────────┤
              │ + publishStory(creatorId, url, dur)                │
              │ + getActiveFeed(userId)  «AHA lazy expiry filter»  │
              │ + recordView(userId, storyId)                      │
              │ + purgeExpiredStories()  «AHA soft-delete sweep»   │
              └──────────────────────────┬─────────────────────────┘
                                         │
                     ┌───────────────────┴───────────────────┐
                     │ owns stories                          │ logs views
                     ▼                                       ▼
  ┌────────────────────────────────────┐          ┌─────────────────────┐
  │               Story                │          │     ViewRecord      │
  ├────────────────────────────────────┤          ├─────────────────────┤
  │ - id, creatorId, mediaUrl: String  │          │ - userId: String    │
  │ - createdAtMs, expiresAtMs: long   │          │ - storyId: String   │
  │ - isExpired: boolean               │          │ - viewedAtMs: long  │
  │ - viewerIds: Set<String>           │          └─────────────────────┘
  │ - lock: ReentrantReadWriteLock     │
  └────────────────────────────────────┘

  followMatrix: userId ──▶ Set<creatorId>  (drives feed)   ·   Story ── soft-delete flag reused by archive

  AHA: expiry is checked LAZILY at read time (flag OR now > expiresAt) so feeds are always correct,
  while a background sweeper EAGERLY flips the flag to archive overdue stories. Soft delete keeps the record
  alive for the creator's private archive; feeds filter it out, archive ignores the flag -> one dataset, two views.

  Legend:   ──▶ association    one service owns many stories    soft-delete = boolean flag, not row removal
`} />
          <ul>
            <li><strong>Story</strong>: Stores an absolute <code>expiresAtMs</code>, a soft-delete flag, and the unique viewer set behind a read-write lock.</li>
            <li><strong>Follower matrix</strong>: Maps a user to the creators they follow, which drives active feed assembly.</li>
            <li><strong>Sweeper</strong>: A scheduled job flips expired stories to archived instead of deleting rows outright.</li>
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
            <li><strong>Filter Pattern</strong>: <code>getActiveFeed()</code> filters the single story map by followed creators and by expiry, while <code>getCreatorArchive()</code> filters only by creator. The criteria are inline stream predicates rather than separate filter classes.</li>
            <li><strong>Soft Delete</strong>: The sweeper flips <code>isExpired</code> instead of removing the record, so archives keep working.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Story</code> owns its expiry and viewer state, <code>ViewRecord</code> is a plain log entry, and the service owns queries and the sweep.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Lazy Expiry Plus Background Soft-Delete Sweep",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Expiry is the heart of this design, and the key insight is that two mechanisms must cooperate: a lazy check at read time and an eager sweep in the background.</p>
          <h3>Lazy Expiry At Read Time</h3>
          <p>Every story stores an absolute <code>expiresAtMs</code> computed once at publish time. A story is considered expired when its flag is set or the current time has passed that timestamp. Checking this at read time means a feed is always correct even if the background sweeper has not run yet, so a viewer never sees a stale story.</p>
          <h3>Why Soft Delete Instead Of Hard Delete</h3>
          <p>The aha moment is that expiry and deletion are different events. Hiding a story from public feeds must not destroy it, because the creator still browses it in a private archive. So the sweeper flips a boolean rather than removing the record. Feed queries filter on that boolean, while archive queries ignore it, letting one dataset serve two audiences.</p>
          <h3>The Background Sweeper</h3>
          <p>Relying only on lazy checks would leak memory because expired stories would linger untouched. A scheduled sweeper periodically scans and marks the overdue stories, which also emits an archive event exactly once per story. Combining lazy reads for correctness with an eager sweep for housekeeping gives both accuracy and bounded growth.</p>
          <ol>
            <li>Stamp each story with an absolute expiry at publish time.</li>
            <li>At read time, treat it as expired if the flag is set or time has passed.</li>
            <li>Let the sweeper flip the flag rather than delete the record.</li>
            <li>Serve feeds and archives from the same data using the flag as a filter.</li>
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
          <h3>Nondestructive Soft-deletion & Feed Querying</h3>
          <ol>
            <li><strong>Publishing & Feed Generation Flow</strong>:
              <ol type="a">
                <li>Create a story with <code>{"expiresAt = createdAt + 24 hours"}</code>.</li>
                <li>When followers query their feed, check the followee list and pull their active stories.</li>
                <li>Exclude stories where <code>isExpired</code> is true or the current time exceeds the expiration timestamp.</li>
                <li>Sort the matching stories newest first.</li>
              </ol>
            </li>
            <li><strong>Soft-delete Expiry Sweeps</strong>:
              <ol type="a">
                <li>A scheduled background sweeper runs every 500 milliseconds.</li>
                <li>Query active stories where the current timestamp exceeds the expiration time.</li>
                <li>Set <code>isExpired = true</code> for expired stories, removing them from feeds while preserving them in creator archives.</li>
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
            Feed reads, view recording, and the background sweeper all touch the same stories at once, so each shared structure has its own guard in the Java blueprint.
          </p>
          <ul>
            <li><strong>Concurrent Registries</strong>: <code>stories</code> and <code>followMatrix</code> are <code>ConcurrentHashMap</code> instances and <code>viewLog</code> is a <code>ConcurrentLinkedQueue</code>, so publishing, following, and logging never corrupt a collection.</li>
            <li><strong>Guarded Expiry Flag</strong>: <code>isExpired</code> is <code>volatile</code> and also read and written under the story's <code>ReentrantReadWriteLock</code>, so a sweep is immediately visible to feeds. Feeds also recheck the timestamp, so a late sweeper never leaks an expired story.</li>
            <li><strong>Concurrent Viewer Set</strong>: <code>viewerIds</code> is a concurrent key set, so simultaneous repeat views by one user count once.</li>
            <li><strong>Other Languages</strong>: Python guards each story with a <code>Lock</code> and the service maps with an <code>RLock</code>. TypeScript runs on one event loop thread, so interval callbacks never interleave with requests.</li>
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
          <p>Production reference implementations demonstrating soft-deletes, follower feeds, view tracking logs, and creator archives in Java, TypeScript, and Python.</p>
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
          <p>Ephemeral stories blend a social graph, expiry sweeps, and feed assembly, so it connects to other social and time-based designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower System</Link> provides the social graph this feed reads from.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/69-user-presence" className="content-internal-link">User Presence</Link> shares time-windowed state and sweeps.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/65-image-gallery" className="content-internal-link">Image Gallery</Link> shares media collection and view concerns.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
                        <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates feeds, sweeps, and view logging.</li>
          </ul>
        </div>
      ),
    },
  ],
};
