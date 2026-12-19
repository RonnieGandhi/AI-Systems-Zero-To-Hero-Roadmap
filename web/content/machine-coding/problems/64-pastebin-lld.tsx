import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Pastebin (LLD)";
export const summary = "Design the low-level data model and service logic for a Pastebin-like service supporting paste creation with optional TTL, Base62 short URL generation, and expiry cleanup.";
export const category = "Web Services";
export const difficulty = 2;
export const keyFocus = "TTL, Base62 Encoding";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantReadWriteLock;

enum Visibility {
    PUBLIC, PRIVATE, UNLISTED
}

class Paste {
    private final long id;
    private final String shortKey;
    private final String content;
    private final String creatorId;
    private final long expiryTimeMs; // -1 if never expires
    private final Visibility visibility;
    private final long creationTimeMs;

    public Paste(long id, String shortKey, String content, String creatorId, long expiryTimeMs, Visibility visibility, long creationTimeMs) {
        this.id = id;
        this.shortKey = shortKey;
        this.content = content;
        this.creatorId = creatorId;
        this.expiryTimeMs = expiryTimeMs;
        this.visibility = visibility;
        this.creationTimeMs = creationTimeMs;
    }

    public long getId() { return id; }
    public String getShortKey() { return shortKey; }
    public String getContent() { return content; }
    public String getCreatorId() { return creatorId; }
    public long getExpiryTimeMs() { return expiryTimeMs; }
    public Visibility getVisibility() { return visibility; }
    public long getCreationTimeMs() { return creationTimeMs; }

    public boolean isExpired(long now) {
        return expiryTimeMs != -1 && now > expiryTimeMs;
    }
}

class Base62Encoder {
    private static final String BASE62_CHARACTERS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

    public static String encode(long value) {
        StringBuilder sb = new StringBuilder();
        while (value > 0) {
            int remainder = (int) (value % 62);
            sb.append(BASE62_CHARACTERS.charAt(remainder));
            value /= 62;
        }
        while (sb.length() < 7) {
            sb.append('0'); // Pad to 7 characters
        }
        return sb.reverse().toString();
    }

    public static long decode(String shortKey) {
        long value = 0;
        for (int i = 0; i < shortKey.length(); i++) {
            char c = shortKey.charAt(i);
            int index = BASE62_CHARACTERS.indexOf(c);
            if (index == -1) continue;
            value = value * 62 + index;
        }
        return value;
    }
}

class PasteService {
    private final Map<String, Paste> pasteStore = new HashMap<>();
    private final Map<String, String> contentHashToKey = new HashMap<>(); // Deduplication
    private final AtomicLong globalIdGenerator = new AtomicLong(1000000000L); // High seed for 7 chars
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();
    private final ScheduledExecutorService sweeperExecutor = Executors.newSingleThreadScheduledExecutor();

    public PasteService() {
        // Start background Expiry sweep task
        sweeperExecutor.scheduleAtFixedRate(this::purgeExpiredPastes, 30, 30, TimeUnit.SECONDS);
    }

    public String createPaste(String content, String creatorId, long ttlSeconds, Visibility visibility) {
        long now = System.currentTimeMillis();
        long expiryTimeMs = ttlSeconds > 0 ? now + (ttlSeconds * 1000L) : -1L;
        String contentHash = computeSHA256(content);

        rwLock.writeLock().lock();
        try {
            // Content Deduplication logic using SHA-256
            String existingKey = contentHashToKey.get(contentHash);
            if (existingKey != null) {
                Paste existingPaste = pasteStore.get(existingKey);
                if (existingPaste != null && !existingPaste.isExpired(now) 
                    && Objects.equals(existingPaste.getCreatorId(), creatorId) 
                    && existingPaste.getVisibility() == visibility) {
                    // Reuse the key, but the repeat paste restarts the clock with the TTL it asked for
                    Paste refreshed = new Paste(existingPaste.getId(), existingPaste.getShortKey(), content, creatorId,
                        expiryTimeMs, visibility, existingPaste.getCreationTimeMs());
                    pasteStore.put(existingPaste.getShortKey(), refreshed);
                    return existingPaste.getShortKey();
                }
            }

            // Create new paste
            long uniqueId = globalIdGenerator.incrementAndGet();
            String shortKey = Base62Encoder.encode(uniqueId);

            Paste paste = new Paste(uniqueId, shortKey, content, creatorId, expiryTimeMs, visibility, now);
            pasteStore.put(shortKey, paste);
            contentHashToKey.put(contentHash, shortKey);

            return shortKey;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    // PRIVATE pastes are readable only by their creator
    public Paste getPaste(String shortKey, String requesterId) {
        Paste paste = lookupLive(shortKey);
        if (paste != null && paste.getVisibility() == Visibility.PRIVATE
            && paste.getCreatorId() != null && !paste.getCreatorId().equals(requesterId)) {
            throw new IllegalStateException("This paste is private.");
        }
        return paste;
    }

    // Lazy Expiry check on read
    private Paste lookupLive(String shortKey) {
        long now = System.currentTimeMillis();
        
        rwLock.readLock().lock();
        try {
            Paste paste = pasteStore.get(shortKey);
            if (paste == null) return null;
            if (!paste.isExpired(now)) {
                return paste;
            }
        } finally {
            rwLock.readLock().unlock();
        }

        // Handle expired paste under write lock (lazy eviction)
        rwLock.writeLock().lock();
        try {
            Paste paste = pasteStore.get(shortKey);
            if (paste != null && paste.isExpired(now)) {
                pasteStore.remove(shortKey);
                String contentHash = computeSHA256(paste.getContent());
                contentHashToKey.remove(contentHash);
                return null;
            }
            return paste;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void deletePaste(String shortKey, String requesterId) {
        rwLock.writeLock().lock();
        try {
            Paste paste = pasteStore.get(shortKey);
            if (paste != null) {
                if (paste.getCreatorId() != null && !paste.getCreatorId().equals(requesterId)) {
                    throw new IllegalStateException("Only creator can delete this paste.");
                }
                pasteStore.remove(shortKey);
                String contentHash = computeSHA256(paste.getContent());
                contentHashToKey.remove(contentHash);
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public void purgeExpiredPastes() {
        long now = System.currentTimeMillis();
        rwLock.writeLock().lock();
        try {
            List<String> toRemove = new ArrayList<>();
            pasteStore.forEach((key, paste) -> {
                if (paste.isExpired(now)) {
                    toRemove.add(key);
                }
            });
            for (String key : toRemove) {
                Paste p = pasteStore.remove(key);
                if (p != null) {
                    contentHashToKey.remove(computeSHA256(p.getContent()));
                }
            }
            if (!toRemove.isEmpty()) {
                System.out.println("[Sweeper] Purged " + toRemove.size() + " expired pastes.");
            }
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    private String computeSHA256(String content) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(content.getBytes(StandardCharsets.UTF_8));
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 failed", e);
        }
    }

    public void shutdown() {
        sweeperExecutor.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA PASTEBIN SYSTEM DEMO ===");
        PasteService pasteService = new PasteService();
        
        // 1. Create standard paste
        String key1 = pasteService.createPaste("Hello World from Java Blueprint!", "alice", -1, Visibility.PUBLIC);
        System.out.println("Created paste 1. Short key: " + key1);
        
        // 2. Fetch paste 1
        Paste p1 = pasteService.getPaste(key1, "alice");
        System.out.println("Fetched paste 1: '" + p1.getContent() + "' [Creator: " + p1.getCreatorId() + "]");
        
        // 3. Deduplication Check
        String key2 = pasteService.createPaste("Hello World from Java Blueprint!", "alice", -1, Visibility.PUBLIC);
        System.out.println("Created duplicate paste. Reused key: " + key2 + " (Matches key1: " + key1.equals(key2) + ")");
        
        // 3b. Dedup with a changed TTL: same key, but the new expiry wins
        String key4 = pasteService.createPaste("Refreshable text", "alice", 60, Visibility.PUBLIC);
        String key5 = pasteService.createPaste("Refreshable text", "alice", -1, Visibility.PUBLIC);
        System.out.println("Repeat paste with changed TTL reused key: " + key4.equals(key5)
            + ", expiry now: " + (pasteService.getPaste(key5, "alice").getExpiryTimeMs() == -1 ? "never" : "set"));

        // 4. Temporary paste with short TTL (1 second)
        String key3 = pasteService.createPaste("Highly confidential ephemeral credentials", "bob", 1, Visibility.PRIVATE);
        System.out.println("Created TTL paste with key: " + key3);
        System.out.println("Immediate fetch: " + (pasteService.getPaste(key3, "bob") != null ? "Found" : "Expired"));
        try {
            pasteService.getPaste(key3, "alice");
        } catch (IllegalStateException e) {
            System.out.println("Read by another user rejected: " + e.getMessage());
        }
        
        System.out.println("Sleeping for 1.2 seconds to allow TTL expiration...");
        Thread.sleep(1200);
        System.out.println("Post-sleep fetch: " + (pasteService.getPaste(key3, "bob") != null ? "Found" : "Expired/Not Found"));
        
        // 5. Delete authorization test
        try {
            System.out.println("Attempting unauthorized deletion of Alice's paste by Bob...");
            pasteService.deletePaste(key1, "bob");
        } catch (Exception e) {
            System.out.println("Deletion failed as expected: " + e.getMessage());
        }
        
        pasteService.deletePaste(key1, "alice");
        System.out.println("Alice's paste deleted successfully. Try fetching: " + (pasteService.getPaste(key1, "alice") != null ? "Found" : "Not Found"));
        
        // 6. High concurrency simulation
        System.out.println("Spawning concurrent threads to write pastes simultaneously...");
        ExecutorService executor = Executors.newFixedThreadPool(5);
        List<Future<String>> futures = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            final int index = i;
            futures.add(executor.submit(() -> pasteService.createPaste("Unique payload #" + index, "user_" + index, 10, Visibility.PUBLIC)));
        }
        
        for (int i = 0; i < futures.size(); i++) {
            System.out.println("Thread " + i + " generated key: " + futures.get(i).get());
        }
        
        executor.shutdown();
        pasteService.shutdown();
        System.out.println("=== END OF JAVA DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum Visibility {
  PUBLIC = "PUBLIC",
  PRIVATE = "PRIVATE",
  UNLISTED = "UNLISTED"
}

export interface Paste {
  id: number;
  shortKey: string;
  content: string;
  creatorId: string | null;
  expiryTimeMs: number; // -1 if infinite
  visibility: Visibility;
  creationTimeMs: number;
}

export class Base62Encoder {
  private static BASE62_CHARACTERS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

  public static encode(value: number): string {
    let sb = "";
    let val = value;
    while (val > 0) {
      const remainder = val % 62;
      sb += Base62Encoder.BASE62_CHARACTERS.charAt(remainder);
      val = Math.floor(val / 62);
    }
    while (sb.length < 7) {
      sb += "0";
    }
    return sb.split("").reverse().join("");
  }

  public static decode(shortKey: string): number {
    let value = 0;
    for (let i = 0; i < shortKey.length; i++) {
      const c = shortKey.charAt(i);
      const index = Base62Encoder.BASE62_CHARACTERS.indexOf(c);
      if (index === -1) continue;
      value = value * 62 + index;
    }
    return value;
  }
}

class Mutex {
  private queue: (() => void)[] = [];
  private locked = false;

  public async acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const release = () => {
        if (this.queue.length > 0) {
          const next = this.queue.shift();
          if (next) next();
        } else {
          this.locked = false;
        }
      };

      if (this.locked) {
        this.queue.push(() => resolve(release));
      } else {
        this.locked = true;
        resolve(release);
      }
    });
  }
}

export class PasteService {
  private pasteStore = new Map<string, Paste>();
  private contentHashToKey = new Map<string, string>();
  private globalIdCounter = 1000000000;
  private mutex = new Mutex();
  private sweeperInterval: any;

  constructor() {
    this.sweeperInterval = setInterval(() => {
      this.purgeExpiredPastes();
    }, 30000);
  }

  public async createPaste(content: string, creatorId: string | null, ttlSeconds: number, visibility: Visibility): Promise<string> {
    const release = await this.mutex.acquire();
    try {
      const now = Date.now();
      const expiryTimeMs = ttlSeconds > 0 ? now + ttlSeconds * 1000 : -1;

      // Deduplication check
      const contentHash = this.computeSHA256(content);
      const existingKey = this.contentHashToKey.get(contentHash);
      if (existingKey) {
        const existing = this.pasteStore.get(existingKey);
        const isStillValid = existing && (existing.expiryTimeMs === -1 || existing.expiryTimeMs > now);
        if (isStillValid && existing.creatorId === creatorId && existing.visibility === visibility) {
          // Reuse the key, but the repeat paste restarts the clock with the TTL it asked for
          this.pasteStore.set(existing.shortKey, { ...existing, expiryTimeMs });
          return existing.shortKey;
        }
      }

      const uniqueId = ++this.globalIdCounter;
      const shortKey = Base62Encoder.encode(uniqueId);

      const paste: Paste = {
        id: uniqueId,
        shortKey,
        content,
        creatorId,
        expiryTimeMs,
        visibility,
        creationTimeMs: now,
      };

      this.pasteStore.set(shortKey, paste);
      this.contentHashToKey.set(contentHash, shortKey);
      return shortKey;
    } finally {
      release();
    }
  }

  // PRIVATE pastes are readable only by their creator
  public async getPaste(shortKey: string, requesterId: string | null): Promise<Paste | null> {
    const paste = await this.lookupLive(shortKey);
    if (paste && paste.visibility === Visibility.PRIVATE && paste.creatorId !== null && paste.creatorId !== requesterId) {
      throw new Error("This paste is private.");
    }
    return paste;
  }

  private async lookupLive(shortKey: string): Promise<Paste | null> {
    const release = await this.mutex.acquire();
    try {
      const paste = this.pasteStore.get(shortKey);
      if (!paste) return null;

      const now = Date.now();
      if (paste.expiryTimeMs !== -1 && now > paste.expiryTimeMs) {
        this.pasteStore.delete(shortKey); // Lazy evict
        const contentHash = this.computeSHA256(paste.content);
        this.contentHashToKey.delete(contentHash);
        return null;
      }
      return paste;
    } finally {
      release();
    }
  }

  public async deletePaste(shortKey: string, requesterId: string): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const paste = this.pasteStore.get(shortKey);
      if (paste) {
        if (paste.creatorId !== null && paste.creatorId !== requesterId) {
          throw new Error("Only creator can delete this paste.");
        }
        this.pasteStore.delete(shortKey);
        const contentHash = this.computeSHA256(paste.content);
        this.contentHashToKey.delete(contentHash);
      }
    } finally {
      release();
    }
  }

  public async purgeExpiredPastes(): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const now = Date.now();
      let purgedCount = 0;
      for (const [key, paste] of Array.from(this.pasteStore.entries())) {
        if (paste.expiryTimeMs !== -1 && now > paste.expiryTimeMs) {
          this.pasteStore.delete(key);
          const hash = this.computeSHA256(paste.content);
          this.contentHashToKey.delete(hash);
          purgedCount++;
        }
      }
      if (purgedCount > 0) {
        console.log(\`[Sweeper] Cleaned up \${purgedCount} expired TS pastes.\`);
      }
    } finally {
      release();
    }
  }

  private computeSHA256(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return hash.toString(16);
  }

  public shutdown(): void {
    if (this.sweeperInterval) {
      clearInterval(this.sweeperInterval);
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS PASTEBIN SYSTEM DEMO ===");
  const pasteService = new PasteService();

  // 1. Create standard paste
  const key1 = await pasteService.createPaste("Hello from TypeScript!", "alice", -1, Visibility.PUBLIC);
  console.log(\`Created paste 1. Short key: \${key1}\`);

  // 2. Fetch paste 1
  const p1 = await pasteService.getPaste(key1, "alice");
  console.log(\`Fetched paste 1: '\${p1?.content}' [Visibility: \${p1?.visibility}]\`);

  // 3. Deduplication Check
  const key2 = await pasteService.createPaste("Hello from TypeScript!", "alice", -1, Visibility.PUBLIC);
  console.log(\`Created duplicate paste. Reused key: \${key2} (Matches key1: \${key1 === key2})\`);

  // 3b. Dedup with a changed TTL: same key, but the new expiry wins
  const key4 = await pasteService.createPaste("Refreshable text", "alice", 60, Visibility.PUBLIC);
  const key5 = await pasteService.createPaste("Refreshable text", "alice", -1, Visibility.PUBLIC);
  const refreshed = await pasteService.getPaste(key5, "alice");
  console.log(\`Repeat paste with changed TTL reused key: \${key4 === key5}, expiry now: \${refreshed?.expiryTimeMs === -1 ? "never" : "set"}\`);

  // 4. Temporary paste with 1-second TTL
  const key3 = await pasteService.createPaste("Secret TS credentials", "bob", 1, Visibility.PRIVATE);
  console.log(\`Created TTL paste with key: \${key3}\`);
  console.log(\`Immediate fetch: \${(await pasteService.getPaste(key3, "bob")) ? "Found" : "Expired/Not Found"}\`);
  try {
    await pasteService.getPaste(key3, "alice");
  } catch (e: any) {
    console.log(\`Read by another user rejected: \${e.message}\`);
  }

  console.log("Sleeping for 1.2 seconds to allow paste expiration...");
  await new Promise((resolve) => setTimeout(resolve, 1200));

  console.log(\`Post-sleep fetch: \${(await pasteService.getPaste(key3, "bob")) ? "Found" : "Expired/Not Found"}\`);

  // 5. Delete authorization test
  try {
    console.log("Attempting unauthorized deletion of Alice's paste by Bob...");
    await pasteService.deletePaste(key1, "bob");
  } catch (e: any) {
    console.log(\`Deletion failed as expected: \${e.message}\`);
  }

  await pasteService.deletePaste(key1, "alice");
  console.log(\`Alice's paste deleted successfully. Try fetching: \${(await pasteService.getPaste(key1, "alice")) ? "Found" : "Not Found"}\`);

  pasteService.shutdown();
  console.log("=== END OF TS DEMO ===");
}

runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import hashlib
import threading
from enum import Enum
from typing import Dict, Optional

class Visibility(Enum):
    PUBLIC = "PUBLIC"
    PRIVATE = "PRIVATE"
    UNLISTED = "UNLISTED"

class Paste:
    def __init__(self, paste_id: int, short_key: str, content: str, creator_id: Optional[str], expiry_time_ms: int, visibility: Visibility, creation_time_ms: int):
        self.id = paste_id
        self.short_key = short_key
        self.content = content
        self.creator_id = creator_id
        self.expiry_time_ms = expiry_time_ms
        self.visibility = visibility
        self.creation_time_ms = creation_time_ms

    def is_expired(self, now_ms: int) -> bool:
        return self.expiry_time_ms != -1 and now_ms > self.expiry_time_ms

class Base62Encoder:
    BASE62_CHARACTERS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

    @staticmethod
    def encode(value: int) -> str:
        sb = []
        val = value
        while val > 0:
            remainder = val % 62
            sb.append(Base62Encoder.BASE62_CHARACTERS[remainder])
            val //= 62
        while len(sb) < 7:
            sb.append("0")
        sb.reverse()
        return "".join(sb)

    @staticmethod
    def decode(short_key: str) -> int:
        value = 0
        for char in short_key:
            index = Base62Encoder.BASE62_CHARACTERS.find(char)
            if index == -1:
                continue
            value = value * 62 + index
        return value

class PasteService:
    def __init__(self):
        self.paste_store: Dict[str, Paste] = {}
        self.content_hash_to_key: Dict[str, str] = {}
        self.global_id_counter = 1000000000
        self.lock = threading.RLock()

    def create_paste(self, content: str, creator_id: Optional[str], ttl_seconds: int, visibility: Visibility) -> str:
        now_ms = int(time.time() * 1000)
        expiry_time_ms = now_ms + (ttl_seconds * 1000) if ttl_seconds > 0 else -1

        # Content Deduplication
        content_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
        
        with self.lock:
            existing_key = self.content_hash_to_key.get(content_hash)
            if existing_key:
                existing_paste = self.paste_store.get(existing_key)
                if existing_paste and not existing_paste.is_expired(now_ms):
                    if existing_paste.creator_id == creator_id and existing_paste.visibility == visibility:
                        # Reuse the key, but the repeat paste restarts the clock with the TTL it asked for
                        existing_paste.expiry_time_ms = expiry_time_ms
                        return existing_paste.short_key

            self.global_id_counter += 1
            short_key = Base62Encoder.encode(self.global_id_counter)

            paste = Paste(self.global_id_counter, short_key, content, creator_id, expiry_time_ms, visibility, now_ms)
            self.paste_store[short_key] = paste
            self.content_hash_to_key[content_hash] = short_key

            return short_key

    def get_paste(self, short_key: str, requester_id: Optional[str]) -> Optional[Paste]:
        # PRIVATE pastes are readable only by their creator
        paste = self._lookup_live(short_key)
        if (paste and paste.visibility == Visibility.PRIVATE
                and paste.creator_id is not None and paste.creator_id != requester_id):
            raise ValueError("This paste is private.")
        return paste

    def _lookup_live(self, short_key: str) -> Optional[Paste]:
        with self.lock:
            paste = self.paste_store.get(short_key)
            if not paste:
                return None

            now_ms = int(time.time() * 1000)
            if paste.is_expired(now_ms):
                # Lazy Eviction
                del self.paste_store[short_key]
                content_hash = hashlib.sha256(paste.content.encode("utf-8")).hexdigest()
                self.content_hash_to_key.pop(content_hash, None)
                return None

            return paste

    def delete_paste(self, short_key: str, requester_id: str) -> None:
        with self.lock:
            paste = self.paste_store.get(short_key)
            if paste:
                if paste.creator_id is not None and paste.creator_id != requester_id:
                    raise ValueError("Only creator can delete this paste.")
                del self.paste_store[short_key]
                content_hash = hashlib.sha256(paste.content.encode("utf-8")).hexdigest()
                self.content_hash_to_key.pop(content_hash, None)

    def purge_expired_pastes(self) -> None:
        now_ms = int(time.time() * 1000)
        with self.lock:
            expired_keys = [k for k, p in self.paste_store.items() if p.is_expired(now_ms)]
            for k in expired_keys:
                paste = self.paste_store.pop(k, None)
                if paste:
                    content_hash = hashlib.sha256(paste.content.encode("utf-8")).hexdigest()
                    self.content_hash_to_key.pop(content_hash, None)
            if expired_keys:
                print(f"[Sweeper] Cleaned up {len(expired_keys)} expired Python pastes.")

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON PASTEBIN SYSTEM DEMO ===")
    service = PasteService()

    # 1. Create standard paste
    k1 = service.create_paste("Hello from Python!", "alice", -1, Visibility.PUBLIC)
    print(f"Created paste 1. Short key: {k1}")

    # 2. Fetch paste 1
    p1 = service.get_paste(k1, "alice")
    print(f"Fetched paste 1: '{p1.content}' [Visibility: {p1.visibility.value}]")

    # 3. Deduplication Check
    k2 = service.create_paste("Hello from Python!", "alice", -1, Visibility.PUBLIC)
    print(f"Created duplicate paste. Reused key: {k2} (Matches k1: {k1 == k2})")

    # 3b. Dedup with a changed TTL: same key, but the new expiry wins
    k4 = service.create_paste("Refreshable text", "alice", 60, Visibility.PUBLIC)
    k5 = service.create_paste("Refreshable text", "alice", -1, Visibility.PUBLIC)
    expiry_now = "never" if service.get_paste(k5, "alice").expiry_time_ms == -1 else "set"
    print(f"Repeat paste with changed TTL reused key: {str(k4 == k5).lower()}, expiry now: {expiry_now}")

    # 4. Temporary paste with 1-second TTL
    k3 = service.create_paste("Confidential Python configuration", "bob", 1, Visibility.PRIVATE)
    print(f"Created TTL paste with key: {k3}")
    print(f"Immediate fetch: {'Found' if service.get_paste(k3, 'bob') else 'Expired/Not Found'}")
    try:
        service.get_paste(k3, "alice")
    except ValueError as e:
        print(f"Read by another user rejected: {e}")

    print("Sleeping for 1.2 seconds to allow paste expiration...")
    time.sleep(1.2)

    print(f"Post-sleep fetch: {'Found' if service.get_paste(k3, 'bob') else 'Expired/Not Found'}")

    # 5. Delete authorization test
    try:
        print("Attempting unauthorized deletion of Alice's paste by Bob...")
        service.delete_paste(k1, "bob")
    except ValueError as e:
        print(f"Deletion failed as expected: {e}")

    service.delete_paste(k1, "alice")
    print(f"Alice's paste deleted successfully. Try fetching: {'Found' if service.get_paste(k1, 'alice') else 'Not Found'}")

    # 6. Concurrency simulation
    print("Simulating concurrent edits using Python threads...")
    threads = []
    results = []

    def writer_task(idx):
        res = service.create_paste(f"Thread payload #{idx}", f"user_{idx}", 5, Visibility.PUBLIC)
        results.append(res)

    for i in range(5):
        t = threading.Thread(target=writer_task, args=(i,))
        threads.append(t)
        t.start()

    for t in threads:
        t.join()

    print(f"Concurrent thread keys generated: {results}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "64-pastebin-lld",
  quickCard: {
    kind: "lld",
    entities: [
      "PasteService",
      "Paste",
      "Base62Encoder",
      "Visibility",
    ],
    patterns: [
      { pattern: "Single Responsibility", where: "`Base62Encoder` only translates ids to keys, while `PasteService` owns storage and expiry." },
      { pattern: "Read-Write Lock", where: "Java `getPaste()` reads under the read lock and re-checks under the write lock before evicting an expired paste." },
      { pattern: "Lazy Eviction", where: "`getPaste()` drops an expired paste on read, and a scheduled sweeper reclaims the ones nobody reads." },
    ],
    keyIdea: "A monotonic `AtomicLong` run through `Base62Encoder` gives a 7-character key that is unique by construction, with no collision retry. SHA-256 of the content maps to an existing key for O(1) dedup. Expiry is lazy on read plus a sweeper.",
    hazard: "Two readers evicting the same expired paste, or two identical pastes created at once. `getPaste()` re-checks `isExpired()` under the write lock, and `createPaste()` does dedup, id and map writes under one write lock.",
    extensions: [
      "Burn-after-read pastes by deleting inside `getPaste()` after the first successful view.",
      "Replace the full sweep with a min-heap on expiry time so the sweeper only pops pastes that are due.",
      "Custom aliases for short keys with a collision check against `pasteStore`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two clients paste the same text at the same moment. Walk through what createPaste does.",
        answer: "Both compute the SHA-256 outside the lock, then queue for the write lock. The first finds nothing in contentHashToKey, takes the next id from the AtomicLong, encodes it with Base62Encoder, and stores the Paste. The second then sees the hash, finds a live Paste with the same creator and visibility, and returns the same short key. Doing the check and the puts in one critical section is what prevents two keys for one paste.",
        level: "senior",
      },
      {
        question: "Why does getPaste release the read lock before taking the write lock to evict?",
        answer: "A ReentrantReadWriteLock cannot upgrade, so asking for the write lock while holding the read lock would block forever. getPaste lets go of the read lock, takes the write lock, and looks the paste up again. Another thread may already have evicted it, or a sweep may have run, so the second check on isExpired decides whether to remove it. The cost is a second lookup, and that only happens on the rare expired path.",
        level: "senior",
      },
      {
        question: "A user pastes the same text twice with different TTLs. What does the second call return, and what is the trade off?",
        answer: "The dedup branch still reuses the existing short key when creator and visibility match and the old paste is live, but it now replaces the stored Paste with a copy that carries the new expiryTimeMs. So a repeat paste restarts the clock with the TTL it asked for, including never. The trade off is that anyone holding the key sees its lifetime change. Also contentHashToKey holds one key per hash, so two creators with equal text overwrite each other's entry.",
        level: "senior",
      },
      {
        question: "Keys come from a counter, so they are sequential. What is the risk and how do you change it?",
        answer: "getPaste now takes a requesterId and throws when the paste is PRIVATE and the creatorId differs, so PRIVATE is enforced on read. UNLISTED still has no check, so anyone who can walk the key space can read it. To hide the order I would scramble the id before Base62Encoder.encode with a bijection modulo 62 to the seventh power, which keeps uniqueness without a collision retry. Random keys with a retry loop are the simpler alternative.",
        level: "staff",
      },
      {
        question: "What breaks at 10x pastes, and when the service runs on many servers?",
        answer: "Every create takes the single write lock, and purgeExpiredPastes scans all of pasteStore under that same lock and recomputes SHA-256 per removed paste, so each sweep stalls writers. I would store the hash in Paste and use a min heap by expiry so the sweeper pops only due items. Across servers the in memory AtomicLong repeats ids, so each node leases id blocks from a counter service, and dedup moves to a unique index.",
        level: "staff",
      },
      {
        question: "How do you test expiry without the demo's one second sleep?",
        answer: "PasteService calls System.currentTimeMillis directly in createPaste, getPaste and purgeExpiredPastes, so tests must sleep. I would inject a LongSupplier clock in the constructor and let tests move it. Then I create a paste with ttl 1, advance two seconds, assert getPaste returns null and the entry left pasteStore, and call purgeExpiredPastes directly for the sweeper path. The scheduled executor should be optional so tests do not start a thread.",
        level: "senior",
      },
      {
        question: "Add burn after read. Why can the current getPaste not just delete on first view?",
        answer: "getPaste serves hits under the read lock, so many readers can pass at once and two of them could both see the paste before either deletes it. For a burn flag, getPaste must take the write lock for those pastes, remove the entry from pasteStore and contentHashToKey, then return the content. Readers of normal pastes keep the shared lock. The cost is that burn pastes serialize, and a crash after removal but before the response loses the content.",
        level: "senior",
      },
    ],
  },
  title: "Pastebin (LLD)",
  order: 64,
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
              <li><strong>Monotonic Base62 Shortening Key Engine</strong>: Translates unique numeric IDs to a 7-character alphanumeric string.</li>
              <li><strong>Dynamic TTL & Expiry Controller</strong>: Ensures expiration limits are fully validated on read operations, rejecting accesses to out-of-date pastes.</li>
              <li><strong>Content Hash Deduplicator</strong>: Evaluates identical raw pastes dynamically using SHA-256 to reuse short keys.</li>
              <li><strong>Visibility Configurations</strong>: Reads of a Private paste are limited to its creator, and Public and Unlisted pastes are open to anyone holding the key.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Physical Web Frontend Content Renderers</strong>: Omits syntax highlight libraries, text layout widgets, and browser extensions.</li>
              <li><strong>Direct DNS Server Route Registries</strong>: Skips concrete reverse proxy routing setups, load balancers, and CDN networks.</li>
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
          <p>The service owns two maps, one from short key to paste and one from content hash to short key for deduplication, plus an atomic id generator and a background sweeper. Short keys come from a stateless Base62 encoder. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Pastebin (LLD)  ·  UML Class Diagram
================================================================================================================

  ┌─────────────────────────────────────────────────────────┐
  │                      PasteService                       │
  ├─────────────────────────────────────────────────────────┤
  │ - pasteStore: Map<String, Paste>                        │
  │ - contentHashToKey: Map<String, String>                 │
  │ - globalIdGenerator: AtomicLong                         │
  │ - rwLock: ReentrantReadWriteLock                        │
  │ - sweeperExecutor: ScheduledExecutorService             │
  ├─────────────────────────────────────────────────────────┤
  │ + createPaste(content, creator, ttl, vis)  «AHA dedup»  │
  │ + getPaste(key, requester)  «AHA lazy evict»            │
  │ + purgeExpiredPastes()  «sweeper»                       │
  └──────────────────┬──────────────────────────────────────┘
                     │
                     ┼────────────────────────────────────────────┬───────────────────────────────────────┐
                     │ stores                                     │ keys via                              │ scoped by
                     ▼                                            ▼                                       ▼
  ┌─────────────────────────────────────┐      ┌────────────────────────────────────┐      ┌────────────────────────────┐
  │                Paste                │      │              «static»              │      │           «enum»           │
  ├─────────────────────────────────────┤      │           Base62Encoder            │      │         Visibility         │
  │ - id: long                          │      ├────────────────────────────────────┤      ├────────────────────────────┤
  │ - shortKey: String                  │      │ - BASE62_CHARACTERS: String        │      │ PUBLIC, PRIVATE, UNLISTED  │
  │ - content, creatorId: String        │      ├────────────────────────────────────┤      └────────────────────────────┘
  │ - expiryTimeMs: long  (-1 = never)  │      │ + encode(id)  «AHA no collisions»  │
  │ - visibility: Visibility            │      │ + decode(key)                      │
  │ - creationTimeMs: long              │      └────────────────────────────────────┘
  ├─────────────────────────────────────┤
  │ + isExpired(now)                    │
  └─────────────────────────────────────┘

  AHA: a monotonic counter -> Base62 gives a ~7-char key that is unique BY CONSTRUCTION (no retry loop).
  SHA-256 of content maps to an existing key so identical pastes are deduped in O(1). Expiry is HYBRID:
  lazy evict on read guarantees stale data is never served; a background sweeper reclaims never-read pastes.

  Legend:   ──▶ stores/keys    rwLock: many readers, exclusive writers    «static» encoder  «enum» visibility
`} />
          <ul>
            <li><strong>Paste</strong>: Preserves content, creator, absolute expiry time, visibility, and creation time.</li>
            <li><strong>Dual index</strong>: <code>pasteStore</code> serves reads by key while <code>contentHashToKey</code> enables SHA-256 deduplication.</li>
            <li><strong>Stateless encoding</strong>: <code>Base62Encoder</code> maps a monotonic numeric id to a short alphanumeric key.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples short-string translation logic (<code>Base62Encoder</code>) from the primary storage engine (<code>PasteService</code>).</li>
            <li><strong>Key Generation Is Not A Strategy</strong>: <code>Base62Encoder</code> is a static utility that <code>PasteService</code> calls directly, and there is no key generator interface. Swapping in random UUID keys would first need that interface.</li>
            <li><strong>Lazy Eviction Plus A Sweeper</strong>: <code>getPaste</code> evicts an expired paste when it is read, and a scheduled background task purges expired pastes that nobody reads. Both paths live inside <code>PasteService</code>, so the sweeper is a convenience and not an extension point.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Base62 Keys, Content Dedup & Hybrid Expiry",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Pastebin looks trivial until you ask three questions: how to turn an id into a short URL, how to avoid storing the same text twice, and how to make expired data actually disappear without scanning everything constantly.</p>
          <h3>Base62 Turns A Counter Into A Short URL</h3>
          <p>A monotonic counter guarantees uniqueness but a raw number is long and ugly in a URL. Base62 re-expresses that number in sixty-two URL-safe characters, so a billion-scale id collapses to roughly seven characters. The aha moment is that encoding is reversible and collision-free by construction: because each id is unique, its Base62 string is unique, so no lookup or retry loop is ever needed to find a free key.</p>
          <h3>Deduplication By Content Hash</h3>
          <p>Identical pastes are common, so the service hashes content with SHA-256 and keeps a map from hash to existing key. A new paste that hashes to an existing, still-valid entry with the same creator and visibility returns the old key instead of storing a duplicate, and refreshes that paste&rsquo;s expiry to the TTL of the new request. The hash collapses an expensive full-text comparison into a constant-time map lookup.</p>
          <h3>Lazy Plus Sweeper Expiry</h3>
          <p>Expiry uses two mechanisms that cover each other. On every read the service checks the time to live and evicts the entry if it has expired, so a stale paste is never served even for a moment. But lazy eviction alone leaves never-read expired pastes lingering forever, so a background sweeper periodically purges them to reclaim memory. Together they give both correctness on the read path and bounded storage over time.</p>
          <ol>
            <li>Increment a counter and Base62-encode it into a short key.</li>
            <li>Hash content and reuse an existing key on a valid match.</li>
            <li>On read, evict and return nothing if the paste has expired.</li>
            <li>Periodically sweep expired pastes that were never read.</li>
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
          <h3>Paste Creation & Lazy Expiry Pipelines</h3>
          <ol>
            <li><strong>Deduplicating Paste Creation</strong>:
              <ol type="a">
                <li>Acquire the raw content and compute its unique SHA-256 cryptographic check-sum hash.</li>
                <li>Verify if a non-expired paste with the same hash, creator, and visibility already exists. If yes, set its expiry from the new TTL and return the existing key.</li>
                <li>Otherwise, increment the global numeric generator counter and convert it into a 7-character Base62 key.</li>
                <li>Create and store a new Paste object in the database.</li>
              </ol>
            </li>
            <li><strong>Lazy Read-Time Expiry Verification</strong>:
              <ol type="a">
                <li>Query paste store by the requested short key.</li>
                <li>Evaluate if a TTL is active and check if the current system timestamp exceeds the allowed lifetime limit.</li>
                <li>If expired, delete the record immediately (Lazy Eviction) and return null to the reader.</li>
                <li>If the paste is Private and the requester is not its creator, reject the read.</li>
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
            Ensuring high-frequency, thread-safe paste writes under concurrent anonymous traffic:
          </p>
          <ul>
            <li><strong>Concurrent Collections & Locks</strong>: Structures storage tables with a single <code>PasteService</code> lock in all three blueprints, a <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> in Java, a promise-queue Mutex in TypeScript and an <code>RLock</code> in Python. In Java, <code>getPaste</code> reads under the read lock. When it finds an expired paste it releases the read lock, takes the write lock and checks again before deleting, which is the safe replacement for a read-to-write upgrade because another thread may have evicted the paste in the gap.</li>
            <li><strong>Atomic ID Generators</strong>: Drives unique numeric keys using thread-safe atomic counters to prevent collision risks.</li>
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
          <p>Production reference implementations demonstrating content deduplication, Base62 encoders, and lazy evictions in Java, TypeScript, and Python.</p>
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
          <p>Pastebin is a keyed-store problem with encoding and expiry, so it connects to other caching, TTL, and short-key designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory KV Store</Link> shares keyed storage with TTL-based expiry.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares time-window expiry and background cleanup.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/67-thumbnail-service" className="content-internal-link">Thumbnail Service</Link> shares content-hash keying and deduplication.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates encoding from storage and expiry.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> lets readers share the Java store and makes eviction exclusive.</li>
          </ul>
        </div>
      ),
    },
  ],
};
