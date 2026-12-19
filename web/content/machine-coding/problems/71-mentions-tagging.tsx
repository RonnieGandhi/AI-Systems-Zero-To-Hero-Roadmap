import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Mentions & Tagging System";
export const summary = "Design a mentions and tagging system for a social platform that parses @user and #hashtag tokens from post content, resolves usernames to IDs, stores tag associations, and sends mention notifications.";
export const category = "Social";
export const difficulty = 2;
export const keyFocus = "String Parsing, Notifications";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

class Post {
    private final String id;
    private final String authorId;
    private final String content;
    private final long createdAtMs;
    private final Set<String> mentionedUserIds;
    private final Set<String> hashtags;

    public Post(String id, String authorId, String content, Set<String> mentionedUserIds, Set<String> hashtags) {
        this.id = id;
        this.authorId = authorId;
        this.content = content;
        this.createdAtMs = System.currentTimeMillis();
        this.mentionedUserIds = new HashSet<>(mentionedUserIds);
        this.hashtags = new HashSet<>(hashtags);
    }

    public String getId() { return id; }
    public String getAuthorId() { return authorId; }
    public String getContent() { return content; }
    public long getCreatedAtMs() { return createdAtMs; }
    public Set<String> getMentionedUserIds() { return Collections.unmodifiableSet(mentionedUserIds); }
    public Set<String> getHashtags() { return Collections.unmodifiableSet(hashtags); }
}

class MentionsTaggingService {
    private final ConcurrentHashMap<String, Post> posts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> userRegistry = new ConcurrentHashMap<>(); // username -> userId
    private final ConcurrentHashMap<String, ConcurrentLinkedQueue<String>> hashtagIndex = new ConcurrentHashMap<>(); // hashtag -> list of postIds
    private final ConcurrentLinkedQueue<String> notificationLog = new ConcurrentLinkedQueue<>();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    private static final Pattern MENTION_PATTERN = Pattern.compile("(?<![a-zA-Z0-9_])@([a-zA-Z0-9_]+)");
    private static final Pattern HASHTAG_PATTERN = Pattern.compile("(?<![a-zA-Z0-9_])#([a-zA-Z0-9_]+)");

    public void registerUser(String username, String userId) {
        rwLock.writeLock().lock();
        try {
            userRegistry.put(username.toLowerCase(), userId);
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    // Publish Post with Token Parsing & Notification dispatching
    public Post createPost(String authorId, String content) {
        String postId = UUID.randomUUID().toString();
        
        rwLock.readLock().lock();
        Set<String> mentionedUserIds;
        try {
            // Parse @mentions and #hashtags
            mentionedUserIds = parseMentions(content);
        } finally {
            rwLock.readLock().unlock();
        }

        Set<String> hashtags = parseHashtags(content);

        Post newPost = new Post(postId, authorId, content, mentionedUserIds, hashtags);
        posts.put(postId, newPost);

        // Populate Hashtag Index
        for (String tag : hashtags) {
            hashtagIndex.computeIfAbsent(tag.toLowerCase(), k -> new ConcurrentLinkedQueue<>()).add(postId);
        }

        // Deliver Deduplicated Mention Notifications
        for (String userId : mentionedUserIds) {
            triggerNotification(userId, postId);
        }

        return newPost;
    }

    // O(K log K) trending hashtags by active volume in window
    public List<Map.Entry<String, Long>> getTrendingHashtags(long windowMs, int topN) {
        long limitTime = System.currentTimeMillis() - windowMs;

        return hashtagIndex.entrySet().stream()
            .map(entry -> {
                long activeCount = entry.getValue().stream()
                    .map(posts::get)
                    .filter(Objects::nonNull)
                    .filter(post -> post.getCreatedAtMs() >= limitTime)
                    .count();
                return new AbstractMap.SimpleEntry<>(entry.getKey(), activeCount);
            })
            .filter(entry -> entry.getValue() > 0)
            .sorted((a, b) -> Long.compare(b.getValue(), a.getValue()))
            .limit(topN)
            .collect(Collectors.toList());
    }

    public Post getPost(String postId) {
        return posts.get(postId);
    }

    public List<String> getNotificationLog() {
        return new ArrayList<>(notificationLog);
    }

    private Set<String> parseMentions(String text) {
        Set<String> resolvedIds = new HashSet<>();
        Matcher matcher = MENTION_PATTERN.matcher(text);
        while (matcher.find()) {
            String username = matcher.group(1).toLowerCase();
            String userId = userRegistry.get(username);
            if (userId != null) {
                resolvedIds.add(userId); // Deduplicates automatically
            }
        }
        return resolvedIds;
    }

    private Set<String> parseHashtags(String text) {
        Set<String> hashtags = new HashSet<>();
        Matcher matcher = HASHTAG_PATTERN.matcher(text);
        while (matcher.find()) {
            String tag = matcher.group(1).toLowerCase();
            hashtags.add(tag); // Deduplicates automatically
        }
        return hashtags;
    }

    private void triggerNotification(String userId, String postId) {
        String logEntry = "NOTIFY -> User: " + userId + " was mentioned in Post: " + postId;
        notificationLog.offer(logEntry);
        System.out.println(logEntry);
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA MENTIONS & TAGGING DEMO ===");
        MentionsTaggingService service = new MentionsTaggingService();

        // Register active platform users
        service.registerUser("Alice", "user_101");
        service.registerUser("Bob", "user_102");
        service.registerUser("Charlie", "user_103");

        // Alice publishes a post mentioning Bob and Charlie
        System.out.println("Alice publishes a post...");
        Post post1 = service.createPost("user_101", "Hey @Bob and @Charlie! Check this out! #coding #systemdesign");
        
        System.out.println("Post ID: " + post1.getId());
        System.out.println("Mentioned User IDs: " + post1.getMentionedUserIds());
        System.out.println("Hashtags extracted: " + post1.getHashtags());

        // Bob publishes a post with design tags
        System.out.println("\\nBob publishes a post...");
        Post post2 = service.createPost("user_102", "Working on a new LLD problem. #coding #java");

        // Check trending hashtags over last 1 minute
        System.out.println("\\nFetching trending hashtags...");
        List<Map.Entry<String, Long>> trends = service.getTrendingHashtags(60000, 5);
        for (Map.Entry<String, Long> trend : trends) {
            System.out.println(" - Tag: #" + trend.getKey() + " | Count: " + trend.getValue());
        }

        // An email address and a URL fragment must not count as a mention or a hashtag
        service.registerUser("example", "user_104");
        Post post3 = service.createPost("user_101", "Mail bob@example.com or see page#section");
        System.out.println("\\nEmail post mentions: " + post3.getMentionedUserIds().size() + ", hashtags: " + post3.getHashtags().size());

        System.out.println("\\nNotification Logs:");
        System.out.println(service.getNotificationLog());

        System.out.println("=== END OF DEMO ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface Post {
  id: string;
  authorId: string;
  content: string;
  createdAtMs: number;
  mentionedUserIds: Set<string>;
  hashtags: Set<string>;
}

export class MentionsTaggingService {
  private posts = new Map<string, Post>();
  private userRegistry = new Map<string, string>(); // username -> userId
  private hashtagIndex = new Map<string, string[]>(); // hashtag -> postIds
  private notificationLog: string[] = [];

  private readonly MENTION_REGEX = /(?<![a-zA-Z0-9_])@([a-zA-Z0-9_]+)/g;
  private readonly HASHTAG_REGEX = /(?<![a-zA-Z0-9_])#([a-zA-Z0-9_]+)/g;

  public registerUser(username: string, userId: string): void {
    this.userRegistry.set(username.toLowerCase(), userId);
  }

  public createPost(authorId: string, content: string): Post {
    const postId = crypto.randomUUID?.() ?? Math.random().toString(36).substring(2);
    
    // Extractor
    const mentionedUserIds = this.parseMentions(content);
    const hashtags = this.parseHashtags(content);

    const newPost: Post = {
      id: postId,
      authorId,
      content,
      createdAtMs: Date.now(),
      mentionedUserIds,
      hashtags
    };

    this.posts.set(postId, newPost);

    // Update index
    for (const tag of hashtags) {
      const normalized = tag.toLowerCase();
      if (!this.hashtagIndex.has(normalized)) {
        this.hashtagIndex.set(normalized, []);
      }
      this.hashtagIndex.get(normalized)!.push(postId);
    }

    // Trigger Notifications
    for (const userId of mentionedUserIds) {
      this.triggerNotification(userId, postId);
    }

    return newPost;
  }

  public getTrendingHashtags(windowMs: number, topN: number): { tag: string; count: number }[] {
    const limitTime = Date.now() - windowMs;
    const trends: { tag: string; count: number }[] = [];

    for (const [tag, postIds] of this.hashtagIndex.entries()) {
      const activeCount = postIds
        .map(id => this.posts.get(id))
        .filter((post): post is Post => !!post && post.createdAtMs >= limitTime)
        .length;

      if (activeCount > 0) {
        trends.push({ tag, count: activeCount });
      }
    }

    return trends.sort((a, b) => b.count - a.count).slice(0, topN);
  }

  public getPost(postId: string): Post | null {
    return this.posts.get(postId) || null;
  }

  public getNotifications(): string[] {
    return [...this.notificationLog];
  }

  private parseMentions(text: string): Set<string> {
    const resolvedIds = new Set<string>();
    let match;
    const regex = new RegExp(this.MENTION_REGEX);
    while ((match = regex.exec(text)) !== null) {
      const username = match[1].toLowerCase();
      const userId = this.userRegistry.get(username);
      if (userId) {
        resolvedIds.add(userId);
      }
    }
    return resolvedIds;
  }

  private parseHashtags(text: string): Set<string> {
    const hashtags = new Set<string>();
    let match;
    const regex = new RegExp(this.HASHTAG_REGEX);
    while ((match = regex.exec(text)) !== null) {
      hashtags.add(match[1].toLowerCase());
    }
    return hashtags;
  }

  private triggerNotification(userId: string, postId: string): void {
    const alert = "NOTIFY -> User: " + userId + " was mentioned in Post: " + postId;
    this.notificationLog.push(alert);
    console.log(alert);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS MENTIONS & TAGGING DEMO ===");
  const service = new MentionsTaggingService();

  service.registerUser("Alice", "user_abc");
  service.registerUser("Bob", "user_xyz");

  console.log("Creating Alice's post...");
  const post = service.createPost("user_abc", "Hey @Bob! This LLD is amazing! #coding #typescript");

  console.log(\`Post ID: \${post.id}\`);
  console.log(\`Mentions resolved: \${Array.from(post.mentionedUserIds)}\`);
  console.log(\`Hashtags: \${Array.from(post.hashtags)}\`);

  service.registerUser("example", "user_ex");
  const emailPost = service.createPost("user_abc", "Mail bob@example.com or see page#section");
  console.log(\`Email post mentions: \${emailPost.mentionedUserIds.size}, hashtags: \${emailPost.hashtags.size}\`);

  console.log("Trending Hashtags:");
  console.log(JSON.stringify(service.getTrendingHashtags(60000, 5)));

  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import re
import time
import uuid
import threading
from typing import Dict, List, Set, Tuple, Optional

class Post:
    def __init__(self, post_id: str, author_id: str, content: str, mentioned_user_ids: Set[str], hashtags: Set[str]):
        self.id = post_id
        self.author_id = author_id
        self.content = content
        self.created_at_ms = int(time.time() * 1000)
        self.mentioned_user_ids = set(mentioned_user_ids)
        self.hashtags = set(hashtags)

class MentionsTaggingService:
    def __init__(self):
        self.posts: Dict[str, Post] = {}
        self.user_registry: Dict[str, str] = {} # username -> userId
        self.hashtag_index: Dict[str, List[str]] = {} # hashtag -> postIds
        self.notification_log: List[str] = []
        self.lock = threading.RLock()

        self.MENTION_PATTERN = re.compile(r"(?<![a-zA-Z0-9_])@([a-zA-Z0-9_]+)")
        self.HASHTAG_PATTERN = re.compile(r"(?<![a-zA-Z0-9_])#([a-zA-Z0-9_]+)")

    def register_user(self, username: str, user_id: str) -> None:
        with self.lock:
            self.user_registry[username.lower()] = user_id

    def create_post(self, author_id: str, content: str) -> Post:
        post_id = str(uuid.uuid4())
        
        with self.lock:
            mentioned_user_ids = self._parse_mentions(content)
            
        hashtags = self._parse_hashtags(content)

        new_post = Post(post_id, author_id, content, mentioned_user_ids, hashtags)
        
        with self.lock:
            self.posts[post_id] = new_post

            # Update index
            for tag in hashtags:
                normalized = tag.lower()
                if normalized not in self.hashtag_index:
                    self.hashtag_index[normalized] = []
                self.hashtag_index[normalized].append(post_id)

        # Trigger alert notifications
        for user_id in mentioned_user_ids:
            self._trigger_notification(user_id, post_id)

        return new_post

    def get_trending_hashtags(self, window_ms: int, top_n: int) -> List[Tuple[str, int]]:
        limit_time = int(time.time() * 1000) - window_ms
        trends = []

        with self.lock:
            for tag, post_ids in self.hashtag_index.items():
                active_count = 0
                for pid in post_ids:
                    post = self.posts.get(pid)
                    if post and post.created_at_ms >= limit_time:
                        active_count += 1
                if active_count > 0:
                    trends.append((tag, active_count))

        trends.sort(key=lambda t: t[1], reverse=True)
        return trends[:top_n]

    def get_post(self, post_id: str) -> Optional[Post]:
        with self.lock:
            return self.posts.get(post_id)

    def get_notifications(self) -> List[str]:
        with self.lock:
            return list(self.notification_log)

    def _parse_mentions(self, text: str) -> Set[str]:
        resolved_ids = set()
        matches = self.MENTION_PATTERN.findall(text)
        for match in matches:
            username = match.lower()
            user_id = self.user_registry.get(username)
            if user_id:
                resolved_ids.add(user_id)
        return resolved_ids

    def _parse_hashtags(self, text: str) -> Set[str]:
        hashtags = set()
        matches = self.HASHTAG_PATTERN.findall(text)
        for match in matches:
            hashtags.add(match.lower())
        return hashtags

    def _trigger_notification(self, user_id: str, post_id: str) -> None:
        alert = "NOTIFY -> User: " + user_id + " was mentioned in Post: " + post_id
        with self.lock:
            self.notification_log.append(alert)
        print(alert)

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON MENTIONS & TAGGING DEMO ===")
    service = MentionsTaggingService()

    service.register_user("Alice", "user_1")
    service.register_user("Bob", "user_2")

    print("Creating post for Alice...")
    post = service.create_post("user_1", "Let's work on @Bob's idea. #coding #python")
    print(f"Post ID: {post.id}")
    print(f"Mentions: {post.mentioned_user_ids}")
    print(f"Hashtags: {post.hashtags}")

    service.register_user("example", "user_ex")
    email_post = service.create_post("user_1", "Mail bob@example.com or see page#section")
    print(f"Email post mentions: {len(email_post.mentioned_user_ids)}, hashtags: {len(email_post.hashtags)}")

    print("Trending Hashtags:")
    print(service.get_trending_hashtags(60000, 5))

    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "71-mentions-tagging",
  quickCard: {
    kind: "lld",
    entities: [
      "MentionsTaggingService",
      "Post",
    ],
    patterns: [
      { pattern: "Inverted index", where: "`hashtagIndex` maps each tag to its post ids, so a trend query only touches posts under tags." },
      { pattern: "Set deduplication", where: "`parseMentions()` collects resolved ids into a `Set`, so repeated mentions notify a user once." },
      { pattern: "Read-write lock", where: "`rwLock` lets mention resolution share a read lock while `registerUser()` takes the write lock." },
    ],
    keyIdea: "Do the expensive work at write time. One regex pass collects `@` and `#` tokens, resolved ids land in a `Set` so repeats notify once, and each tag is appended to the index so trending reads stay cheap.",
    hazard: "Duplicate alerts and corrupted shared tables. A `Set` collects ids so three `@alice` mentions notify once, unknown usernames drop out, and concurrent maps and queues absorb simultaneous sign-ups and tag indexing.",
    extensions: [
      "Time-bucketed counts so `getTrendingHashtags()` stops scanning every post id under each tag.",
      "Cap mentions per post to blunt notification spam.",
      "Honor block and mute settings before calling `triggerNotification()`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A post contains the text bob@example.com. Who gets notified?",
        answer: "Nobody. Both patterns now start with a negative lookbehind for a word character, so the at sign in bob@example.com and the hash in page#section do not start a token, while a mention at the start of the text or after a space still does. What remains is a URL such as site.com/@bob, where a slash precedes the at sign and the pattern still matches. I would add a URL stripping pass or a lookbehind that also rejects slash. Tests cover emails, links, start of text and punctuation before the symbol.",
        level: "senior",
      },
      {
        question: "Alice mentions herself in her own post. What does createPost do, and where would you block it?",
        answer: "It notifies her. The loop over mentionedUserIds in createPost calls triggerNotification for every resolved id, and nothing compares it with authorId. The cheapest fix is to skip the author inside that loop. A better seam is a small filter step just before triggerNotification, which also hosts the block and mute rules from the extension list. Keep the author in Post.mentionedUserIds so the post still records who was named.",
        level: "senior",
      },
      {
        question: "Bob signs up after a post already mentioned @bob. Does he get anything?",
        answer: "No. parseMentions drops names missing from userRegistry at post time, and Post stores only resolved ids, so the raw token is gone. To support late sign ups, keep a pending map from lowercase username to post ids for unresolved tokens, and let registerUser drain it and notify. The cost is memory for names that never register, and a spam risk if someone squats a name, so I would cap the pending list per name and expire it.",
        level: "senior",
      },
      {
        question: "How would you test trending and mention dedup without sleeping or real notifications?",
        answer: "Post sets createdAtMs from System.currentTimeMillis and getTrendingHashtags reads it again, so window tests need an injected clock. Also triggerNotification writes to a private log and prints, so I would extract a notification sink interface and pass a recording fake. Then assert that @Bob, @bob and @BOB in one post produce one notification, that unknown names produce none, and that a tag falls out of the result once the clock moves past windowMs.",
        level: "senior",
      },
      {
        question: "Notifications are sent inside createPost. What breaks when the delivery channel becomes slow or fails?",
        answer: "The publisher thread waits on every mention, and an exception in triggerNotification escapes after the post was already stored in posts and indexed in hashtagIndex. The post is visible, but some users were never notified and the caller sees an error. I would put a queue behind the sink interface so createPost only enqueues a post and user pair. Delivery workers must be idempotent on that pair, because retries can then not notify a user twice.",
        level: "senior",
      },
      {
        question: "getTrendingHashtags is described as cheap, but what does one call actually cost?",
        answer: "It walks every tag in hashtagIndex and, for each one, looks up every post id ever stored under it and checks the timestamp. Cost grows with all tagged posts, not with the window, and the queues never shrink. I would keep per tag counters in time buckets, say one per minute, and add to the current bucket in createPost. A query sums the last windowMs worth of buckets and a sweep drops old ones. The cost is rounding to bucket size.",
        level: "staff",
      },
      {
        question: "What does the ReentrantReadWriteLock around parseMentions really protect?",
        answer: "Almost nothing today. userRegistry is a ConcurrentHashMap, so a single put by registerUser is atomic, and a racing parseMentions either sees the new name or drops it, with or without the lock. The lock would matter only if registerUser changed two entries together, for example a rename that removes the old name and adds the new one, where readers must not see neither. Until then it adds cost and a false sense of safety.",
        level: "staff",
      },
      {
        question: "The service runs on many nodes and receives a thousand posts per second. What moves out of memory and how do trends stay correct?",
        answer: "posts, userRegistry and hashtagIndex are all process maps, so each node would see a different world. Keep users and posts in a shared store. Instead of the per tag queue, publish tag events to a stream, and let an aggregator keep the windowed counters for trends and serve the top N from a small cache. Mention notifications go through a queue keyed by post and user id for dedup. The cost is that trends become eventually consistent by a few seconds.",
        level: "staff",
      },
    ],
  },
  title: "Mentions & Tagging System",
  order: 71,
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
              <li><strong>Token Parse and Extract Engine</strong>: Scans text strings using performance-optimized regex patterns to extract mention indicators.</li>
              <li><strong>Stateless Username ID Resolution</strong>: Cross-references parsed usernames against active user registries to map real IDs.</li>
              <li><strong>Mention Deduplication Rules</strong>: Suppresses repeated alarms to prevent duplicate notifications for single posts.</li>
              <li><strong>Trending Hashtag Index Aggregations</strong>: Periodically indexes tags and calculates trending weights over custom rolling time windows.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Rich Text Rendering layout wrappers</strong>: Omits in-app rich editors, syntax highlights, and markdown parser layout widgets.</li>
              <li><strong>Physical Push Delivery brokers</strong>: Simulates notification logs in-memory rather than integrating concrete Apple APNS or Firebase FCM gateways.</li>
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
          <p>The service parses each post for tokens, resolves usernames against a registry, stores posts, and maintains an inverted hashtag index for trend queries. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Mentions & Tagging System  ·  UML Class Diagram
================================================================================================================

  ┌──────────────────────────────────────────────────────────────┐
  │                    MentionsTaggingService                    │
  ├──────────────────────────────────────────────────────────────┤
  │ - posts: ConcurrentHashMap<String, Post>                     │
  │ - userRegistry: ConcurrentHashMap<String, String>            │
  │ - hashtagIndex: ConcurrentHashMap<String, Queue<String>>     │
  │ - rwLock: ReentrantReadWriteLock                             │
  │ - notificationLog: ConcurrentLinkedQueue<String>             │
  │ - MENTION_PATTERN, HASHTAG_PATTERN: Pattern                  │
  ├──────────────────────────────────────────────────────────────┤
  │ + createPost(authorId, content)  «AHA parse + set dedup»     │
  │ + getTrendingHashtags(windowMs, topN)  «AHA inverted index»  │
  │ - parseMentions(text)  parseHashtags(text)                   │
  │ - triggerNotification(userId, postId)                        │
  └─────────────────┬────────────────────────────────────────────┘
                    │ stores posts
                    ▼
  ┌──────────────────────────────────┐
  │               Post               │
  ├──────────────────────────────────┤
  │ - id, authorId, content: String  │
  │ - createdAtMs: long              │
  │ - mentionedUserIds: Set<String>  │
  │ - hashtags: Set<String>          │
  └──────────────────────────────────┘

  userRegistry: username ──▶ userId (resolve @mention)   ·   hashtagIndex: #tag ──▶ [postId...] (inverted index)

  AHA: one regex pass extracts @tokens and #tokens; collecting resolved ids into a SET auto-dedupes repeated
  mentions -> notify once. Trending uses the INVERTED index (#tag -> postIds) so a query touches only posts under
  each tag, counts those inside the window, and keeps top-N -- reads stay cheap because writes index eagerly.

  Legend:   ──▶ association    Set = automatic dedup    inverted index powers windowed top-N trends
`} />
          <ul>
            <li><strong>Post</strong>: Captures the raw content plus the resolved mentioned user ids and extracted hashtags.</li>
            <li><strong>Hashtag index</strong>: An inverted map from tag to post ids, which is the data source for trending calculations.</li>
            <li><strong>User registry</strong>: Maps a normalized username to its stable user id so mentions resolve to real accounts.</li>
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
            <li><strong>Inverted Index</strong>: <code>hashtagIndex</code> maps each tag to the posts that used it, so trend queries never scan unrelated posts.</li>
            <li><strong>Set Deduplication</strong>: Resolved user ids are collected into a set, so a user mentioned several times in one post is notified once.</li>
            <li><strong>Read-Write Lock</strong>: Mention resolution takes a shared read lock and user registration takes the exclusive write lock.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Post</code> only holds immutable post data, while <code>MentionsTaggingService</code> owns parsing, indexing and notification. In a larger system the parser and notifier would become their own classes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Token Parsing, Set Dedup & Inverted Index Trends",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two operations dominate this system: turning free text into resolved entities at write time, and ranking tags over a time window at read time. Each leans on a different structure.</p>
          <h3>Parse Once, Resolve, Deduplicate</h3>
          <p>A single regex pass over the content extracts every <code>@token</code> and <code>#token</code>. The aha moment is using a set as the collector: a post that says the same name three times should notify that person once, and collecting resolved ids into a set makes deduplication automatic rather than an extra pass. Unknown usernames simply fail to resolve and drop out, so only real accounts enter the mention set.</p>
          <h3>Inverted Index For Trends</h3>
          <p>Trending would be O(all posts) if computed by scanning everything. Instead each hashtag maps to the list of post ids that used it, an inverted index built incrementally at write time. A trend query then touches only the posts under each tag, counts those inside the window, and keeps the heaviest few. Writing does a little extra work so that reads stay cheap, which matches the read-heavy nature of trend panels.</p>
          <h3>Windowed Top-N Selection</h3>
          <p>For each tag the service counts posts newer than the window start, discards tags with no recent activity, and sorts the survivors by count to take the top N. Because the candidate set is already narrowed by the index, the sort runs over tags rather than over the whole corpus.</p>
          <ol>
            <li>Scan the content once for mention and hashtag tokens.</li>
            <li>Resolve usernames and collect ids into a set to dedupe.</li>
            <li>Append the post id under each hashtag in the inverted index.</li>
            <li>For trends, count recent posts per tag and take the top N.</li>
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
          <h3>Token Resolution & Rolling Time Trends</h3>
          <ol>
            <li><strong>Post Token Extraction & Dispatch Pipeline</strong>:
              <ol type="a">
                <li>Run regex filters on the post body to extract alphanumeric usernames and tags.</li>
                <li>Verify parsed usernames against the registration index, keeping valid user IDs and ignoring invalid ones.</li>
                <li>Store resolved indices in the post record and register hashtags in the indexing directory.</li>
                <li>Send single alert notifications to each uniquely mentioned user ID.</li>
              </ol>
            </li>
            <li><strong>Rolling Trending Tag Calculation</strong>:
              <ol type="a">
                <li>Filter registered posts associated with targeted tags to extract records within the active time window.</li>
                <li>Aggregate active post counts per tag.</li>
                <li>Sort tags by frequency to extract the top-performing trending hashtags.</li>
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
            Many threads can publish posts, register users and query trends at the same time, so every shared table must stay consistent under that load.
          </p>
          <ul>
            <li><strong>Concurrent Tables</strong>: In Java, <code>posts</code>, <code>userRegistry</code> and <code>hashtagIndex</code> are <code>ConcurrentHashMap</code> instances, and the per-tag post lists and the notification log are <code>ConcurrentLinkedQueue</code> instances, so simultaneous sign-ups and tag indexing never corrupt them.</li>
            <li><strong>Read-Write Lock</strong>: <code>registerUser()</code> takes the write lock and mention resolution takes the read lock. Because the registry is already a concurrent map, the lock is extra protection that keeps a resolution pass from overlapping a registration, not a correctness requirement.</li>
            <li><strong>Notification Timing</strong>: Notifications are appended synchronously inside <code>createPost()</code>, so a slow delivery channel would block the publisher. A real system would hand them to a queue.</li>
            <li><strong>Other Languages</strong>: Python guards its dictionaries and lists with a re-entrant lock. TypeScript runs on a single event loop thread and needs no locking.</li>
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
          <p>Production reference implementations demonstrating token parsing, username resolution, trend computation, and deduplicated notification routing in Java, TypeScript, and Python.</p>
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
          <p>A mentions and tagging system combines parsing, an inverted index, and notifications, so it connects to other social and search designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/73-live-comments" className="content-internal-link">Live Comments</Link> shares content ingestion and moderation of user text.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower System</Link> models the user relationships that a notification feature could build on.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/65-image-gallery" className="content-internal-link">Image Gallery</Link> shares the inverted tag index pattern.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> separates registry reads from registrations.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps post data apart from the service logic.</li>
          </ul>
        </div>
      ),
    },
  ],
};
