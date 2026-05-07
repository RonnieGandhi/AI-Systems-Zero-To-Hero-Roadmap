# 26. Design Pastebin

---

## 1. Functional Requirements (FR)

- **Create paste**: User submits text content, gets a unique short URL (e.g., `pastebin.com/abc123`)
- **Read paste**: Anyone with the URL can view the paste content
- **Expiration**: Pastes expire after a configurable duration (10 min, 1 hour, 1 day, 1 week, never)
- **Syntax highlighting**: Support multiple programming languages for code display
- **Private pastes**: Only accessible via the exact URL (not listed publicly)
- **User accounts** (optional): Registered users can manage, edit, and delete their pastes
- **Raw view**: View paste as plain text (no formatting)
- **Paste size limit**: Max 10 MB per paste

---

## 2. Non-Functional Requirements (NFRs)

- **High Availability**: 99.99% — reads are critical
- **Low Latency**: Paste loads in < 100 ms
- **Read-Heavy**: Read:Write ratio ≈ 5:1
- **Scalability**: Support millions of pastes, 10K+ reads/sec
- **Durability**: Pastes must not be lost before their expiry
- **Unique URLs**: No collisions on paste identifiers

---

## 3. Capacity Estimations

| Metric | Value |
|---|---|
| New pastes / day | 1M |
| Reads / day | 5M |
| Writes / sec | ~12 |
| Reads / sec | ~58 (peak 300) |
| Avg paste size | 10 KB |
| Storage / day | 1M × 10 KB = 10 GB |
| Storage / year | 3.6 TB |
| Retention (avg 6 months) | ~1.8 TB active |
| Metadata per paste | 500 bytes |
| Metadata storage | 1M × 500B × 365 = ~180 GB/year |

---

## 4. High-Level Design (HLD)

```
                              ┌─────────────┐
                              │   Clients   │
                              │(Browser/API)│
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │    CDN      │  ← Cache read-only paste pages at edge
                              │(CloudFront) │    (static pastes served without origin hit)
                              └──────┬──────┘
                                     │ (on miss / write)
                              ┌──────▼──────┐
                              │  DNS +      │
                              │  Global LB  │  ← GeoDNS routes to nearest region
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │ API Gateway │  ← Rate limiting, CAPTCHA, auth, SSL
                              └──────┬──────┘
                                     │
                  ┌──────────────────┼──────────────────┐
                  │                  │                  │
           ┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐
           │ Write       │   │ Read        │   │ Delete/     │
           │ Service     │   │ Service     │   │ Expiry Svc  │
           └──────┬──────┘   └──────┬──────┘   └──────┬──────┘
                  │                  │                  │
           ┌──────▼──────┐   ┌──────▼──────┐          │
           │  Key Gen    │   │   Redis     │          │
           │  Service    │   │   Cluster   │  ← Cache hot pastes; TTL aligned to expiry
           │  (KGS)      │   │   (Cache)   │
           └──────┬──────┘   └──────┬──────┘
                  │                  │ (cache miss)
                  │           ┌──────▼──────┐
                  │           │  MySQL      │  ← Paste metadata (key, expiry, user, lang)
                  │           │  (Vitess /  │
                  │           │  RDS)       │
                  └───────────┴──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │   S3        │  ← Paste content (up to 10 MB each)
                              │ (Object     │    Prefixed: pastes/{2chars}/{key}
                              │  Store)     │
                              └─────────────┘

           ┌─────────────────────────────────────────┐
           │            Background Workers            │
           │  ┌──────────────┐   ┌──────────────┐    │
           │  │ Cleanup      │   │ Analytics    │    │
           │  │ Worker       │   │ Worker       │    │
           │  │ (hourly scan │   │ (Kafka →     │    │
           │  │  for expired │   │  ClickHouse) │    │
           │  │  pastes)     │   │              │    │
           │  └──────────────┘   └──────────────┘    │
           └─────────────────────────────────────────┘
```

### Component Deep Dive

#### CDN (CloudFront / Fastly)
- **Why CDN**: Paste reads are globally distributed and content is immutable once created → ideal CDN candidate
- **Caching strategy**: Cache rendered paste pages at edge; cache key = paste URL path
- **Cache TTL**: For pastes with expiry set → TTL = min(expiry_remaining, 24h). For never-expiring pastes → TTL = 7 days
- **Invalidation**: On paste deletion → CloudFront invalidation API call (max 15 paths/request; batched)
- **Limitation**: Raw content endpoints (`/raw/{key}`) served through CDN too; cache-control headers set by Read Service

#### API Gateway
- **Rate limiting**: Token bucket per IP — anonymous: 10 pastes/hour, authenticated: 100/hour
- **CAPTCHA**: Invisible reCAPTCHA for anonymous writes; score < 0.5 → block
- **SSL termination**: TLS handled at gateway; services communicate over mTLS internally
- **Routing**: POST `/api/v1/pastes` → Write Service; GET `/{key}`, GET `/raw/{key}` → Read Service

#### Key Generation — Same as URL Shortener

**Option 1: Base62 Encoding of Auto-Increment ID**
- MySQL auto-increment → Base62 encode → 6-8 char string
- Pros: Simple, guaranteed unique
- Cons: Sequential IDs are predictable (security concern for private pastes)

**Option 2: Pre-Generated Key Service (KGS)** ⭐
- Offline: generate all possible 8-character Base62 keys (62^8 ≈ 218 trillion)
- Store in a key pool DB with two tables: `unused_keys` and `used_keys`
- On paste creation: pop a key from `unused_keys` atomically
- Pros: No collision checking, very fast, non-sequential
- Cons: Slightly more complex setup

**Option 3: MD5/SHA-256 Hash of Content**
- Hash the paste content → take first 8 characters
- Pros: Same content → same URL (deduplication)
- Cons: Collision risk, different metadata for same content creates issues

**Recommendation**: KGS for unique, non-predictable keys. 8 characters of Base62 gives 218 trillion keys — more than enough.

#### Write Service
1. Receive paste content + expiration + language
2. Get a unique key from KGS
3. Store paste content in S3: `s3://pastes/{key_prefix}/{key}`
4. Store metadata in MySQL: key, user_id, expiry, language, size, created_at
5. Return URL: `https://pastebin.com/{key}`

#### Read Service
1. Receive `GET /{key}`
2. Check Redis cache → if hit, return
3. If miss → check MySQL for metadata (exists? expired?)
4. If valid → fetch content from S3
5. Populate Redis cache (TTL = min(paste expiry, 1 hour))
6. Return content with syntax highlighting

#### Content Storage: S3 vs Database
- **Why S3 and not DB**: 
  - Paste content can be up to 10 MB — too large for relational DB rows
  - S3 is optimized for object storage, 11-nines durability, cheap
  - DB stores only metadata (small, indexed, queryable)
- **Compression**: Compress text content with zstd before storing in S3 (3-10× savings for code/text)

#### Cleanup Worker
- Runs every hour
- Query MySQL: `SELECT key FROM pastes WHERE expires_at < NOW()`
- Delete content from S3
- Delete metadata from MySQL
- Invalidate Redis cache
- Alternative: MySQL events + TTL in Cassandra if using Cassandra

---

## 5. APIs

### Create Paste
```http
POST /api/v1/pastes
{
  "content": "print('Hello, World!')",
  "language": "python",
  "expiry": "1d",           // 10m, 1h, 1d, 1w, never
  "is_private": false,
  "title": "My first paste"  // optional
}
Response: 201 Created
{
  "key": "abc12345",
  "url": "https://pastebin.com/abc12345",
  "raw_url": "https://pastebin.com/raw/abc12345",
  "expires_at": "2026-03-14T10:00:00Z"
}
```

### Read Paste
```http
GET /api/v1/pastes/{key}
Response: 200 OK
{
  "key": "abc12345",
  "content": "print('Hello, World!')",
  "language": "python",
  "title": "My first paste",
  "created_at": "2026-03-13T10:00:00Z",
  "expires_at": "2026-03-14T10:00:00Z",
  "views": 42
}
```

### Raw Content
```http
GET /raw/{key}
Response: 200 OK
Content-Type: text/plain
print('Hello, World!')
```

### Delete Paste (for authenticated users)
```http
DELETE /api/v1/pastes/{key}
Authorization: Bearer <token>
Response: 204 No Content
```

---

## 6. Data Model

### MySQL — Paste Metadata

```sql
CREATE TABLE pastes (
    paste_key       CHAR(8) PRIMARY KEY,
    user_id         UUID,                    -- null for anonymous
    title           VARCHAR(256),
    language        VARCHAR(32) DEFAULT 'text',
    content_size    INT,
    s3_path         VARCHAR(256),
    is_private      BOOLEAN DEFAULT FALSE,
    view_count      INT DEFAULT 0,
    expires_at      TIMESTAMP,               -- null = never
    created_at      TIMESTAMP NOT NULL,
    INDEX idx_user (user_id, created_at DESC),
    INDEX idx_expiry (expires_at)
);
```

### S3 — Paste Content

```
Bucket: pastebin-content
Key:    pastes/{first_2_chars_of_key}/{paste_key}
Value:  compressed text content
Metadata: content-type, content-encoding (zstd)
```

**Why prefix with first 2 chars?** S3 partitions by key prefix for performance. Distributing keys across prefixes avoids hot partitions.

### Redis Cache

```
Key:    paste:{key}
Value:  Hash { content, language, title, expires_at, view_count }
TTL:    min(paste_expiry_remaining, 3600)
```

### KGS — Key Pool

```sql
CREATE TABLE unused_keys (
    key_value   CHAR(8) PRIMARY KEY
);

CREATE TABLE used_keys (
    key_value   CHAR(8) PRIMARY KEY,
    used_at     TIMESTAMP
);
```

---

## 7. Fault Tolerance

| Concern | Solution |
|---|---|
| **S3 unavailable** | Multi-region S3 replication; serve from cache if possible |
| **MySQL failure** | Read replicas + standby for failover |
| **KGS failure** | Each app server caches a batch of 1000 keys locally |
| **Expired paste served** | Redis TTL alignment + MySQL check on cache miss |
| **Content corruption** | Checksum stored in metadata; verified on read |
| **Duplicate key** | KGS guarantees uniqueness; DB primary key constraint as safety net |

---

## 8. Additional Considerations

### Abuse Prevention
- **Rate limiting**: Anonymous users: 10 pastes/hour; registered: 100/hour
- **CAPTCHA**: For anonymous paste creation
- **Content scanning**: ML-based detection of malware, phishing, illegal content
- **Size limit**: 10 MB per paste, 512 KB for anonymous users
- **Spam detection**: Flag pastes with known spam patterns

### Analytics
- Track view count per paste (async increment via Kafka → batch update DB)
- Popular pastes dashboard (sorted by view count)
- Language distribution analytics

### Syntax Highlighting
- Server-side: Use Pygments (Python) or highlight.js rendering
- Client-side: Send raw content + language → client renders with highlight.js
- **Recommendation**: Client-side rendering (reduces server load, better UX)

### API for Programmatic Access
- CLI tools: `cat script.py | curl -X POST pastebin.com/api/pastes -d @-`
- SDKs for popular languages
- Authenticated API with API keys for higher rate limits

### Burn After Reading
- Special paste type: deleted after first read
- Implementation: After serving the content, immediately delete from S3 + MySQL
- Use Redis lock to ensure only one reader gets the content

---

## 9. Deep Dive: Engineering Trade-offs

### Storage Architecture: MySQL + S3 vs Pure NoSQL

```
Option 1: MySQL (metadata) + S3 (content) ⭐
  Why split?
  - Paste content can be up to 10 MB — relational DB rows are not designed
    for blob storage. MySQL MEDIUMTEXT limit is 16 MB but:
    • Full table scans become expensive (10 MB rows skipped by scanner)
    • Replication bandwidth bloat
    • Backup size explosion
  - S3: 11-nines durability, cheap, scales to exabytes, CDN-friendly
  - MySQL: ACID transactions for metadata, indexed lookups, TTL via events

Option 2: Cassandra for both metadata and content
  ✓ No SPOF, auto-replication
  ✗ Cassandra has 2GB max cell size but not recommended for large blobs
  ✗ No TTL on Cassandra for partial row data (content stored separately anyway)
  ✗ More complex operational setup than MySQL + S3

Option 3: DynamoDB + S3
  ✓ Fully managed
  ✓ Auto-scaling
  ✗ AWS vendor lock-in
  ✗ Higher cost at scale vs MySQL (Pastebin's workload is simple key-value)

Decision: MySQL + S3 is the right choice for Pastebin's scale. MySQL handles
  ~1M metadata records/day (manageable). S3 handles the heavy lifting for content.
```

### Expiry Implementation: MySQL Events vs Cassandra TTL vs Cron Job

```
Option 1: MySQL Scheduled Events (built-in cron)
  CREATE EVENT cleanup_expired_pastes
  ON SCHEDULE EVERY 1 HOUR
  DO DELETE FROM pastes WHERE expires_at < NOW() LIMIT 10000;
  
  ✓ No external infrastructure
  ✓ Transactional — deletes are consistent
  ✗ Doesn't clean S3 (need separate job for that)
  ✗ Can't handle burst of expirations (at midnight, lots expire simultaneously)
  ✗ Manual S3 cleanup needed

Option 2: Cassandra TTL ⭐ (if using Cassandra for metadata)
  INSERT ... USING TTL 86400
  ✓ Zero application code
  ✗ Creates tombstones → read slowdown until compaction
  ✗ Doesn't clean S3

Option 3: Background Worker + S3 Lifecycle Policy ⭐ (recommended)
  Worker (hourly):
    SELECT key FROM pastes WHERE expires_at < NOW() LIMIT 5000
    → Delete from S3 (batch delete API: up to 1000 objects per request)
    → DELETE FROM pastes WHERE key IN (...)
    → DEL Redis key
  
  S3 Lifecycle Rule as safety net:
    Prefix: pastes/
    Action: Expire after 6 months (catches orphaned objects)
  
  ✓ Transactional: DB + S3 + Redis cleaned together
  ✓ Handles large batches gracefully
  ✓ S3 lifecycle provides belt-and-suspenders cleanup
  ✗ Small delay: paste may be visible up to 1 hour past expiry

  "Burn after reading" uses immediate deletion (synchronous), not this batch job.
```

### Read Path Optimization: When to Skip the Cache

```
Standard read path:
  Client → CDN (edge cache hit ~40%) → Redis (cache hit ~85%) → MySQL → S3

For anonymous pastes: CDN caches the rendered page → most reads never reach
  backend at all.

For pastes that BYPASS cache:
  - "Burn after reading" pastes: never cached (cache would allow second read after deletion)
  - Private pastes (if auth required): no public CDN caching
  - Raw content requests for dynamic rendering: Cache-Control: no-store for dev/tool use

Effective cache hit rates:
  CDN: ~40% of total requests (popular public pastes)
  Redis: ~85% of remaining requests (recently-accessed pastes)
  MySQL + S3: ~9% of requests (cold pastes)
  
  Result: < 10% of requests reach MySQL/S3 → system scales with small infrastructure.
```

### Deduplication: When Should the Same Content Get the Same URL?

```
Problem: 10,000 users paste the same "Hello World" snippet.
  Option A: All get unique URLs (KGS approach) — no dedup
  Option B: Hash content → same URL (dedup approach)

Trade-offs:
  Dedup (SHA-256 of content):
    ✓ Storage savings (one S3 object for 10K copies)
    ✓ URL is content-addressable (deterministic)
    ✗ User A can "own" user B's paste URL
    ✗ Privacy issue: if user A deletes paste, user B's URL breaks
    ✗ Different expiry times for same URL creates conflict
    ✗ Different metadata (title, language) for same content = chaos

  No dedup (KGS approach) ⭐:
    ✓ Each user fully owns their URL
    ✓ Independent expiry, deletion, metadata
    ✗ Slightly more storage (negligible for text — 10K × 100B = 1 MB)

   Decision: No dedup for Pastebin. Storage savings are negligible for text content.
   Dedup makes sense for BINARY content (images, files) where cost matters.
   Pastebin is text-only up to 10 MB → no need for dedup complexity.
```

---

## 10. Interview Guide

### ❌ Where Candidates Fail

1. **Using DB as the primary storage for pastes**: Candidates propose storing pastes directly in MySQL/Postgres. At 1M pastes/day × 10 KB avg, this becomes 10 GB/day. Database isn't optimized for large blobs. Missing: use S3 for content + DB for metadata.

2. **No expiration strategy**: Candidates design system but forget that pastes expire (10 min → 1 year). Naive approach: cron job deletes expired rows from DB every hour. This doesn't delete from S3 (two-phase deletion is hard). Missing: S3 lifecycle policies + eventual cleanup.

3. **Unique ID generation oversimplified**: Candidates suggest incrementing IDs or UUIDs without realizing that short URLs (pastebin.com/abc123) require 6-character readable IDs, not 128-bit UUIDs. Missing: base62 encoding or Crockford base32, collision checking, or dedicated KGS service.

4. **Read cache strategy naive**: Candidates say "cache in Redis" without understanding the read pattern. Pastes are read many times (hot), but many pastes are read zero times (cold). Missing: multi-layer caching (CDN edge + Redis + database), with different TTLs per layer.

5. **Rate limiting forgotten**: Candidates don't address spam use cases (malware distribution via Pastebin, data exfiltration). Missing: per-user rate limits, content filtering (regex for credit cards, API keys), and reporting mechanism.

### 🔥 Interviewers Will Push On

**Q1: You're designing Pastebin for 58 reads/sec peak, and most reads hit only 10 popular pastes. How do you ensure these hot pastes don't overload your backend, while still supporting tail traffic (millions of unpopular pastes)?**

Answer: Multi-layer caching + CDN + strategic expiry.

Strategy:
1. **Layer 1: CDN (CloudFront/Akamai)**:
   - Public pastes (visibility = "public"): cacheable in CDN
   - Cache key: paste_url (e.g., pastebin.com/abc123)
   - Cache TTL: 1 hour (fresh enough, much faster than backend)
   - Cache hit rate: ~40% (popular pastes cached at edge)
   
   - Private pastes (visibility = "private"): NOT cacheable (require auth)
   - These skip CDN and go directly to origin

2. **Layer 2: Redis (hot cache)**:
   - Store recently-accessed pastes (last 1000 reads)
   - Key: paste:{short_url}
   - Value: paste_content (up to 10 MB, fits in Redis for most pastes)
   - TTL: 5 minutes (if paste not accessed in 5 min, evict)
   - Hit rate: ~85% for repeat reads
   - Time: < 5ms per read

3. **Layer 3: Database (cold storage)**:
   - Infrequent reads fall through to MySQL
   - Query: SELECT content FROM pastes WHERE short_url = ?
   - Time: 50-100ms per read (includes I/O)
   - Hit rate: ~15% of all reads

4. **Layer 4: S3 (archive)**:
   - Paste content: stored in S3 after write
   - DB just stores metadata (url, owner, expiry, size, created_at)
   - For massive pastes (9.9 MB): don't store in Redis/DB
   - On read: fetch from S3 directly
   - Time: 200-500ms (S3 latency)

5. **Cache invalidation on modification**:
   - User edits a paste: invalidate CDN + Redis
   - CDN: send PURGE request to edge servers
   - Redis: DELETE paste:{short_url}
   - Next read: cache miss, fetch from DB/S3, cache again

Result: 58 reads/sec easily handled. 40% CDN hits (instant), 85% Redis hits (5ms), tail at DB (100ms).

---

**Q2: A user creates a "Burn After Reading" paste (expires after first read). How do you ensure exactly-once deletion + prevent cache race conditions?**

Answer: Atomic deletion + cache coordination.

Strategy:
1. **Storing expiry semantics**:
   - Paste metadata: { short_url, content, visibility, expiry_type }
   - expiry_type: "time" (expires at time T), "burn" (expires after 1 read), "never"
   - For burn: read_count = 0 (initial)

2. **Read flow for burn-after-reading**:
   - Request 1: GET /paste/abc123
   - Check: read_count = 0? If yes, proceed. If no, return "Paste already read and deleted"
   - Atomically: 
     a. Increment read_count to 1 (UPDATE paste SET read_count = 1 WHERE url = 'abc123')
     b. Return content
     c. Schedule deletion (delete from DB + S3 in 1 second)

3. **Race condition: two concurrent reads**:
   - Request A: GET /abc123, transaction 1 starts
   - Request B: GET /abc123, transaction 2 starts
   - Transaction 1: SELECT read_count = 0 ✓, increments to 1, returns content
   - Transaction 2: SELECT read_count = 0 ✓, increments to 1, returns content
   - Both readers see the paste (not exactly-once!)
   
   - Fix: use SELECT FOR UPDATE (row-level lock)
   ```sql
   BEGIN TRANSACTION;
   SELECT read_count FROM pastes WHERE url = 'abc123' FOR UPDATE;
   IF read_count = 0:
     UPDATE pastes SET read_count = 1 WHERE url = 'abc123';
     COMMIT; -- return content
   ELSE:
     ROLLBACK; -- paste already read
     return "Paste deleted"
   ```

4. **Cache race condition**:
   - Cache has paste:{abc123} = {content}
   - User reads: cache hit, returns content
   - Deletion cron runs: deletes from S3 + DB, but misses cache
   - User reads again: cache still has paste (should be gone!)
   
   - Fix: immediately invalidate cache on write
   - On first read + delete: DELETE paste:{abc123} from Redis
   - Next read: cache miss, query DB, DB returns "not found" or "already read"

5. **S3 cleanup**:
   - S3 object key: pastes/abc123
   - After DB deletion, delete from S3:
   ```
   aws s3 rm s3://pastebin-bucket/pastes/abc123
   ```
   - Or use S3 lifecycle: objects deleted from DB are tagged, lifecycle rule deletes after 1 day (belt-and-suspenders)

Result: Exactly-once read + deletion guaranteed. Cache stays in sync.

---

**Q3: Pastebin stores data in US-East. A user in Australia creates a paste, and 1000 other Australian users immediately read it. The read latency for them is 150ms (US round-trip). How do you improve this without duplicating all pastes globally?**

Answer: Write-through CDN + regional caching.

Strategy:
1. **Problem**: Pastes created in US, but read from Australia → long latency
   - Solution isn't to replicate all pastes (storage expensive + consistency hard)
   - Solution: on-demand replication of popular pastes

2. **On-first-read, replicate to edge**:
   - Australian user reads paste → request routed to nearest CDN edge (Sydney)
   - CDN edge doesn't have it (paste just created in US)
   - Origin fetch from US-East: 150ms
   - But: cache response at CDN edge for next Australian reader
   
   - Australian user 2 reads same paste: CDN cache hit in Sydney (5ms)
   - Result: first read pays latency tax, subsequent reads are fast

3. **Proactive replication for popular pastes**:
   - Track: which pastes are popular (high read rate)
   - If paste gets 100+ reads in first 10 minutes: mark as "hot"
   - Replicate to all CDN edge locations via CDN purge + refresh:
     ```
     for each region in [sydney, singapore, london, ...]:
       Push paste to edge via CDN API
     ```
   - Result: subsequent reads from any region are fast

4. **Regional write-through cache**:
   - Instead of CDN only, deploy Redis cache in each region
   - Sydney region gets its own Redis instance
   - Australian user reads: Sydney Redis check first (5ms), then CDN (50ms), then US origin (150ms)
   - Australian user writes: write to US-East primary + async replicate to Sydney Redis

5. **Accepting trade-off: eventual consistency**:
   - User in Australia modifies paste
   - Modification written to US-East DB
   - But Sydney Redis might still have old version for 5 seconds
   - Risk: Australian user sees their own modification delayed
   - Mitigation: client-side cache (local browser storage) shows modification immediately
   - When user refreshes: eventually sees consistent version

Result: Australian users get fast reads (5-50ms from edge cache) instead of 150ms.

---

**Q4: A malicious user uploads a paste with credit card numbers + passwords. Another user reports it. How do you detect + remove this malicious content quickly, while respecting privacy?**

Answer: Content filtering + reporting + quarantine.

Strategy:
1. **Proactive content scanning on upload**:
   - User submits paste: before storing, scan for sensitive patterns
   - Regex patterns: \d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4} (credit card)
   - Regex patterns: password\s*=\s*[\w]+ (hardcoded password)
   - If match: warn user "This paste contains sensitive info. Continue?"
   - If user continues: flag paste as "may contain sensitive data" (metadata)

2. **ML-based classification**:
   - Beyond regex: use ML classifier
   - Train on known malicious pastes (credit card dumps, API key leaks)
   - Classifier outputs: P(malicious)
   - If P > 0.8: quarantine paste (don't delete, but hide from search + public view)

3. **Reporting + moderation**:
   - User reports paste: send to moderation queue
   - Metadata: reported_by, reason ("contains credit cards", "spam", etc.), timestamp
   - Moderation team reviews (within 1 hour SLA)
   - Decision: delete + notify reporter OR dismiss (false positive)

4. **Rapid removal**:
   - Once mods confirm malicious: delete immediately
   - Delete from DB: mark as deleted
   - Delete from S3: remove object
   - Delete from Redis cache: invalidate
   - Delete from CDN: purge edge cache
   - Result: paste inaccessible within 10 seconds globally

5. **Privacy in reporting**:
   - Reporter's identity: kept private from paste owner
   - Report reasons logged but not exposed to public
   - Paste owner receives: "Your paste violated TOS, it's been removed" (no details about reporter)

6. **False positive handling**:
   - If paste is incorrectly removed: user can appeal
   - Appeal workflow: user submits explanation, mods re-review
   - If legit: restore paste + apologize

Result: Malicious content removed within 1 hour. Privacy respected. False positives rare.

### 🏢 Real-World References

1. **Pastebin's Actual Model**: Real Pastebin uses a KGS (Key Generation Service) for short URLs. They also use multiple data centers (US + EU) for redundancy. Shows that even a "simple" service has distributed systems complexity.

2. **GitHub Gists**: GitHub's Gist service (similar to Pastebin) uses raw.githubusercontent.com for raw content + cache headers. Result: first read is slow, but browser + CDN cache subsequent reads. Shows the read-heavy optimization.

3. **Termbin**: Alternative to Pastebin, minimalist design. Uses sequential IDs (0, 1, 2, ...) which is simpler but enumerable (privacy concern). Shows the security vs simplicity trade-off.

4. **Malware Distribution via Pastebin**: Researchers have shown that malware is distributed through pastebin-like services. Real-world services deploy NLP + ML to detect malicious patterns (not just regex). Shows the arms race between attackers + defenders.

5. **GDPR Compliance in Content Storage**: Pastebin had to implement right-to-be-forgotten (GDPR Article 17). This means: if a user requests deletion, all their pastes must be deleted from backups too (not just live DB). Shows regulatory impact on system design.

