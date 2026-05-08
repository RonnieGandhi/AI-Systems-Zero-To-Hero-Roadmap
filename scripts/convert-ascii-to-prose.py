#!/usr/bin/env python3
"""
Convert ASCII art code blocks to prose or markdown tables.
Handles all 'non-diagram' ASCII art blocks across the HLD-Prep problem files.
"""

import re
import os

PROBLEMS_DIR = "/Users/ronnie.gandhi/Documents/HLD-Prep/system-design/Problems"

def read_file(path):
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()

def write_file(path, content):
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)

def strip_fence(text):
    """Remove ``` fences from a code block string (already without the fences)."""
    return text.strip()

def clean_box_chars(text):
    """Replace Unicode box-drawing chars with ASCII equivalents."""
    replacements = [
        ('┼', '+'), ('├', '+'), ('┤', '+'), ('┬', '+'), ('┴', '+'),
        ('┌', '+'), ('┐', '+'), ('└', '+'), ('┘', '+'), ('─', '-'),
        ('═', '='), ('║', '|'), ('╔', '+'), ('╗', '+'), ('╚', '+'),
        ('╝', '+'), ('╠', '+'), ('╣', '+'), ('╦', '+'), ('╩', '+'),
        ('╬', '+'), ('►', '→'), ('◄', '←'), ('▼', '↓'), ('▲', '↑'),
        ('⊕', '⊕'),  # keep XOR symbol
    ]
    for old, new in replacements:
        text = text.replace(old, new)
    return text

def replace_block_with_prose(content, marker, replacement_lines=None, clean_box=True):
    """
    Find a ``` code block containing `marker` and replace with prose.
    If replacement_lines is provided, use those instead of the block content.
    Returns (new_content, changed).
    """
    # Find ``` blocks (untagged only - no language after ```)
    pattern = re.compile(r'```\n(.*?)```', re.DOTALL)
    
    def replacer(m):
        block_content = m.group(1)
        if marker in block_content:
            if replacement_lines is not None:
                return replacement_lines
            cleaned = block_content.rstrip('\n')
            if clean_box:
                cleaned = clean_box_chars(cleaned)
            return '\n' + cleaned + '\n'
        return m.group(0)
    
    new_content = pattern.sub(replacer, content)
    return new_content, new_content != content

def replace_block_with_table(content, marker, table_md):
    """Replace a code block containing marker with a markdown table."""
    pattern = re.compile(r'```\n(.*?)```', re.DOTALL)
    
    def replacer(m):
        block_content = m.group(1)
        if marker in block_content:
            return '\n' + table_md.strip() + '\n'
        return m.group(0)
    
    new_content = pattern.sub(replacer, content)
    return new_content, new_content != content

# ─── 03_Key_Value_Store.md ───────────────────────────────────────────────────

def fix_03_key_value_store():
    path = os.path.join(PROBLEMS_DIR, "03_Key_Value_Store.md")
    content = read_file(path)
    
    # SSTable On-Disk Format - convert box diagram to description
    marker = "Data Block 1"
    prose = """
**SSTable On-Disk Format:**

The file is divided into sequential blocks, each compressed independently:

- **Data Blocks** — The actual key/value pairs sorted by key. Each entry stores: `key | timestamp | value`. Multiple data blocks exist for large files.
- **Index Block (sparse)** — A sparse index mapping the first key of each data block to its byte offset, enabling binary search to locate the right block.
- **Filter Block** — A Bloom filter for each data block. Check the filter first before reading the block to avoid unnecessary disk I/O.
- **Meta Block** — Compression type, encoding info, file creation metadata.
- **Footer** — Fixed-size (48 bytes), located at the end of the file. Contains offsets for the index block and filter block, plus a magic number for validation.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 03_Key_Value_Store.md — SSTable format → prose")
    else:
        print(f"✗ 03_Key_Value_Store.md — SSTable format: marker not found")

# ─── 11_Typeahead_Autocomplete.md ────────────────────────────────────────────

def fix_11_typeahead():
    path = os.path.join(PROBLEMS_DIR, "11_Typeahead_Autocomplete.md")
    content = read_file(path)
    
    marker = "system design"
    prose = """
**Trie Data Structure — Example:**

A trie node stores a character, a count of how many times the full path forms a top query, and child pointers. For the prefix `"sy"`, the path traverses `root → s → y` and exposes completions like:

- `"system"` — count 50,000
- `"system design"` — count 20,000  
- `"system architecture"` — count 5,000

Each node caches its **top-3 completions** so a prefix lookup is O(prefix length), not a subtree traversal. On write, the counts propagate upward and the cached top-3 lists are refreshed asynchronously.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 11_Typeahead_Autocomplete.md — Trie → prose")
    else:
        print(f"✗ 11_Typeahead_Autocomplete.md — Trie: marker not found")

# ─── 20_Proximity_Server.md ──────────────────────────────────────────────────

def fix_20_proximity():
    path = os.path.join(PROBLEMS_DIR, "20_Proximity_Server.md")
    content = read_file(path)
    
    marker = "NW (Americas)"
    prose = """
**QuadTree — Spatial Hierarchy:**

The world is recursively subdivided into four quadrants (NW, NE, SW, SE) until each leaf node contains ≤ 100 businesses. Leaf nodes store the actual business list; internal nodes hold only region boundaries.

Example structure:
- Root (World) → NW (Americas), NE (Europe/Asia), …
  - NW → NW (Canada), NE (NE US), SW (SW US), SE (SE US)
    - NE (NE US) → leaf node with 87 businesses ✓
    - SW (SW US) → NW (Bay Area) → leaf with 95 businesses ✓
    
**Query:** Given a point, traverse from root to the matching leaf in O(log N) steps — typically 4–6 levels deep for the whole planet.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 20_Proximity_Server.md — QuadTree → prose")
    else:
        print(f"✗ 20_Proximity_Server.md — QuadTree: marker not found")

# ─── 29_Distributed_Lock_Manager.md ──────────────────────────────────────────

def fix_29_lock_manager():
    path = os.path.join(PROBLEMS_DIR, "29_Distributed_Lock_Manager.md")
    content = read_file(path)
    
    marker = "Redis 1"
    prose = """
**Redlock — 5 Independent Redis Nodes:**

The algorithm uses **5 completely independent** Redis instances (no replication between them). To acquire a lock, the client:

1. Records the start time.
2. Attempts `SET key uuid NX PX ttl` on all 5 nodes sequentially.
3. Counts successful acquisitions. If **≥ 3 nodes** (quorum) succeed AND the total elapsed time is less than the lock TTL → the lock is held.
4. If quorum is not reached, releases on all nodes immediately.

**Why 5 independent nodes?** If any 2 nodes fail simultaneously, the remaining 3 still form a quorum. Quorum prevents split-brain: no two clients can hold the same lock simultaneously as long as at most 2 nodes fail.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 29_Distributed_Lock_Manager.md — Redlock → prose")
    else:
        print(f"✗ 29_Distributed_Lock_Manager.md — Redlock: marker not found")

# ─── 30_Load_Balancer.md ──────────────────────────────────────────────────────

def fix_30_load_balancer():
    path = os.path.join(PROBLEMS_DIR, "30_Load_Balancer.md")
    content = read_file(path)
    
    marker = "VRRP heartbeat"
    prose = """
**High Availability via VRRP (Virtual Router Redundancy Protocol):**

Two load balancer instances share a **Virtual IP (VIP)**. Only the active node responds to traffic on the VIP.

- **LB 1 (Active)** — Owns the VIP (e.g. `10.0.0.1`), processes all traffic, sends VRRP heartbeat to LB 2 every ~1 second.
- **LB 2 (Passive)** — Monitors heartbeats. If 3 consecutive heartbeats are missed (< 3 seconds), LB 2 assumes LB 1 has failed.
- **Failover** — LB 2 broadcasts a gratuitous ARP to claim the VIP. Clients see no interruption because the IP address is the same.

Failover time is typically under 3 seconds. For sub-second failover, use BFD (Bidirectional Forwarding Detection) alongside VRRP.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 30_Load_Balancer.md — HA VRRP → prose")
    else:
        print(f"✗ 30_Load_Balancer.md — HA VRRP: marker not found")

# ─── 31_1_Distributed_Worker_Queue.md ────────────────────────────────────────

def fix_31_1_worker_queue():
    path = os.path.join(PROBLEMS_DIR, "31_1_Distributed_Worker_Queue.md")
    content = read_file(path)

    # ── Block 1: Exchange routing table → markdown table ──────────────────
    exchange_table = """
| Exchange Type | Routing Behavior | Example Use Case |
|---|---|---|
| **Direct** | Route to queue whose binding key exactly matches the routing key (1-to-1) | `routing_key="order.created"` → queue `"order-process"` |
| **Fanout** | Route to all bound queues, ignoring the routing key (broadcast) | Notification to all subscribers on event |
| **Topic** | Route by wildcard pattern on the routing key (`*` = one word, `#` = zero or more) | `"order.*"` matches `"order.created"` and `"order.cancelled"` |
| **Headers** | Route by matching arbitrary message header attributes instead of routing key | Route by `content-type: json` or `region: eu` |
"""
    new_content, changed = replace_block_with_table(content, "Producers NEVER send directly", exchange_table)
    if changed:
        content = new_content
        print(f"✓ 31_1_Distributed_Worker_Queue.md — Exchange table → markdown table")
    else:
        print(f"✗ 31_1_Distributed_Worker_Queue.md — Exchange table: marker not found")

    # ── Block 2: Storage Engine description → prose ───────────────────────
    storage_marker = "Worker queues need RANDOM DELETES"
    new_content, changed = replace_block_with_prose(content, storage_marker, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 31_1_Distributed_Worker_Queue.md — Storage Engine → prose")
    else:
        print(f"✗ 31_1_Distributed_Worker_Queue.md — Storage Engine: marker not found")

    # ── Block 3: Message schema → prose ──────────────────────────────────
    msg_marker = "message_id          UUID"
    prose = """
**Message Schema (stored on disk):**

| Field | Type | Description |
|---|---|---|
| `message_id` | UUID | Globally unique identifier |
| `queue_id` | VARCHAR | Which queue this message belongs to |
| `body` | BLOB (≤ 256 KB) | Message payload |
| `attributes` | MAP\<string, string\> | User-defined metadata |
| `sent_timestamp` | BIGINT | When the message was produced |
| `visible_after` | BIGINT | Visibility deadline (for in-flight messages) |
| `receive_count` | INT | How many times this message has been dequeued |
| `delay_seconds` | INT | Initial delivery delay |
"""
    new_content, changed = replace_block_with_prose(content, msg_marker, replacement_lines=prose)
    if changed:
        content = new_content
        print(f"✓ 31_1_Distributed_Worker_Queue.md — Message schema → table")
    else:
        print(f"✗ 31_1_Distributed_Worker_Queue.md — Message schema: marker not found")

    # ── Block 4: Worker Queue vs Event Log → markdown table ───────────────
    wq_table = """
| Dimension | Worker Queue (RabbitMQ/SQS) | Event Log (Kafka) |
|---|---|---|
| **Mental model** | Task list / inbox | Immutable event ledger |
| **Message after ACK** | DELETED | RETAINED (configurable retention) |
| **Consumer state** | Broker tracks | Consumer tracks own offset |
| **Delivery model** | Push (broker → worker) | Pull (consumer polls log) |
| **Routing** | Exchange → binding → queue | Topic + partition |
| **Ordering** | Per-queue FIFO (approx.) | Strict per-partition |
| **Replay** | Not supported | Full replay from any offset |
| **Scaling consumers** | Add workers freely | Must stay ≤ partition count |
| **Best for** | Task execution, work distribution | Event sourcing, analytics, audit |
"""
    new_content, changed = replace_block_with_table(content, "Mental model", wq_table)
    if changed:
        content = new_content
        print(f"✓ 31_1_Distributed_Worker_Queue.md — Worker Queue vs Event Log → table")
    else:
        print(f"✗ 31_1_Distributed_Worker_Queue.md — Worker Queue vs Event Log: marker not found")

    write_file(path, content)

# ─── 31_2_Distributed_Message_Broker.md ──────────────────────────────────────

def fix_31_2_message_broker():
    path = os.path.join(PROBLEMS_DIR, "31_2_Distributed_Message_Broker.md")
    content = read_file(path)
    
    # Producer Write Path — numbered steps box → prose
    producer_marker = "Producer.send(topic="
    prose_producer = """
**Producer Write Path (client-side):**

When a producer calls `send(topic, key, value)`:

1. **Serialize** — Key and value are serialized to bytes using the configured schema (Avro, Protobuf, or JSON).
2. **Partition** — The target partition is selected: `hash(key) % numPartitions`. Using a key ensures all messages for the same entity (e.g. same user) go to the same partition and remain ordered.
3. **Batch** — The record is appended to an in-memory batch buffer for that partition. Batching continues until `batch.size` (16 KB) or `linger.ms` (5 ms) is reached, whichever comes first.
4. **Compress** — The batch is compressed (LZ4 by default, 3–5× size reduction), reducing both network bandwidth and broker disk I/O.
5. **Send** — A single TCP request carries the compressed batch to the leader broker for that partition. The request includes `acks` (0 = fire-and-forget, 1 = leader only, `all` = full ISR).
6. **Acknowledge** — The leader appends to its WAL, replicates to ISR followers, then sends back an ACK offset. The producer retries on failure (idempotent mode prevents duplicates).
"""
    new_content, changed = replace_block_with_prose(content, producer_marker, replacement_lines=prose_producer)
    if changed:
        content = new_content
        print(f"✓ 31_2_Distributed_Message_Broker.md — Producer Write Path → prose")
    else:
        print(f"✗ 31_2_Distributed_Message_Broker.md — Producer Write Path: marker not found")

    # Consumer Read Path — numbered steps box → prose
    consumer_marker = "Consumer.poll(timeout="
    prose_consumer = """
**Consumer Read Path (client-side):**

When a consumer calls `poll(timeout)`:

1. **Fetch** — For each assigned partition, sends a `FetchRequest` to the partition leader: `{partition, offset, max_bytes: 1 MB}`.
2. **Page Cache Hit** — For recent data (tail of the log), the broker serves directly from the OS page cache — zero disk I/O.
3. **Disk Read** — For older data, the broker performs a sequential disk read (still fast due to sequential access patterns).
4. **Zero-Copy Transfer** — The broker uses `sendfile()` syscall to transfer data directly from page cache to the network socket, bypassing user-space copies.
5. **Deserialize** — The consumer deserializes each record using the registered schema.
6. **Process** — The consumer processes the batch of records in user code.
7. **Commit Offset** — The consumer commits the offset back to Kafka (async by default, sync for stronger guarantees), enabling progress tracking and resumption after restart.
"""
    new_content, changed = replace_block_with_prose(content, consumer_marker, replacement_lines=prose_consumer)
    if changed:
        content = new_content
        print(f"✓ 31_2_Distributed_Message_Broker.md — Consumer Read Path → prose")
    else:
        print(f"✗ 31_2_Distributed_Message_Broker.md — Consumer Read Path: marker not found")

    write_file(path, content)

# ─── 52_Mentions_Tagging_System.md ────────────────────────────────────────────

def fix_52_mentions():
    path = os.path.join(PROBLEMS_DIR, "52_Mentions_Tagging_System.md")
    content = read_file(path)
    
    marker = "Amazing trip with @alice"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 52_Mentions_Tagging_System.md — Mention Extraction → prose")
    else:
        print(f"✗ 52_Mentions_Tagging_System.md — Mention Extraction: marker not found")

# ─── 68_Order_Management_System.md ────────────────────────────────────────────

def fix_68_oms():
    path = os.path.join(PROBLEMS_DIR, "68_Order_Management_System.md")
    content = read_file(path)
    
    # Split Shipments description
    marker = "Item A: only at WH-NYC"
    prose = """
**Split Shipments — Example:**

An order with 3 items sourced from different warehouses is automatically split:

- **Item A** — only available at WH-NYC
- **Item B** — only available at WH-LAX
- **Item C** — available at both warehouses, allocated to WH-NYC (proximity optimization)

**Result:** 2 independent shipments are created:
- **Shipment 1** (WH-NYC): Item A + Item C → FedEx tracking #12345
- **Shipment 2** (WH-LAX): Item B → UPS tracking #67890

Each shipment has its own tracking number, carrier assignment, independent state machine, and estimated delivery date. The parent order state is derived from its shipments:
- If any shipment is `SHIPPED` → order is `PARTIALLY_SHIPPED`
- When ALL shipments reach `DELIVERED` → order transitions to `DELIVERED`
- Partial cancellation: cancelling Item B cancels Shipment 2 independently, Shipment 1 continues.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 68_Order_Management_System.md — Split Shipments → prose")
    else:
        print(f"✗ 68_Order_Management_System.md — Split Shipments: marker not found")

# ─── 69_Review_Rating_System.md ───────────────────────────────────────────────

def fix_69_reviews():
    path = os.path.join(PROBLEMS_DIR, "69_Review_Rating_System.md")
    content = read_file(path)
    
    # Aggregate Rating
    marker = "Product has 50,000 reviews"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 69_Review_Rating_System.md — Aggregate Rating → prose")
    else:
        print(f"✗ 69_Review_Rating_System.md — Aggregate Rating: marker not found")
    
    # Fake Review Detection
    marker2 = "Account age < 7 days"
    new_content, changed = replace_block_with_prose(content, marker2, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 69_Review_Rating_System.md — Fake Review Detection → prose")
    else:
        print(f"✗ 69_Review_Rating_System.md — Fake Review Detection: marker not found")
    
    write_file(path, content)

# ─── 70_Price_Comparison_Engine.md ────────────────────────────────────────────

def fix_70_price_comparison():
    path = os.path.join(PROBLEMS_DIR, "70_Price_Comparison_Engine.md")
    content = read_file(path)
    
    marker = "Affiliate APIs (best quality)"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 70_Price_Comparison_Engine.md — Price Ingestion Pipeline → prose")
    else:
        print(f"✗ 70_Price_Comparison_Engine.md — Price Ingestion Pipeline: marker not found")

# ─── 71_Coupon_Discount_Engine.md ─────────────────────────────────────────────

def fix_71_coupon():
    path = os.path.join(PROBLEMS_DIR, "71_Coupon_Discount_Engine.md")
    content = read_file(path)
    
    marker = 'User applies two coupons: "SUMMER25"'
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 71_Coupon_Discount_Engine.md — Stacking Rules → prose")
    else:
        print(f"✗ 71_Coupon_Discount_Engine.md — Stacking Rules: marker not found")

# ─── 72_Surge_Pricing_System.md ───────────────────────────────────────────────

def fix_72_surge():
    path = os.path.join(PROBLEMS_DIR, "72_Surge_Pricing_System.md")
    content = read_file(path)
    
    marker = "For each zone (H3 cell, resolution 7"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 72_Surge_Pricing_System.md — Surge Calculation Algorithm → prose")
    else:
        print(f"✗ 72_Surge_Pricing_System.md — Surge Calculation Algorithm: marker not found")

# ─── 73_Digital_Wallet_System.md ──────────────────────────────────────────────

def fix_73_wallet():
    path = os.path.join(PROBLEMS_DIR, "73_Digital_Wallet_System.md")
    content = read_file(path)
    
    # Fraud Detection
    marker = "Two-tier fraud detection"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 73_Digital_Wallet_System.md — Fraud Detection → prose")
    else:
        print(f"✗ 73_Digital_Wallet_System.md — Fraud Detection: marker not found")

# ─── 74_Fraud_Detection_System.md ────────────────────────────────────────────

def fix_74_fraud():
    path = os.path.join(PROBLEMS_DIR, "74_Fraud_Detection_System.md")
    content = read_file(path)
    
    marker = "200 features per transaction"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 74_Fraud_Detection_System.md — Feature Computation → prose")
    else:
        print(f"✗ 74_Fraud_Detection_System.md — Feature Computation: marker not found")

# ─── 76_Stock_Exchange_Matching_Engine.md ─────────────────────────────────────

def fix_76_exchange():
    path = os.path.join(PROBLEMS_DIR, "76_Stock_Exchange_Matching_Engine.md")
    content = read_file(path)
    
    # Sequencer description
    marker = "Why total ordering? Fairness."
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 76_Stock_Exchange_Matching_Engine.md — Sequencer → prose")
    else:
        print(f"✗ 76_Stock_Exchange_Matching_Engine.md — Sequencer: marker not found")

# ─── 77_Banking_Ledger_System.md ──────────────────────────────────────────────

def fix_77_banking():
    path = os.path.join(PROBLEMS_DIR, "77_Banking_Ledger_System.md")
    content = read_file(path)
    
    # Double-Entry Posting
    marker = "Every financial event creates balanced entries"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 77_Banking_Ledger_System.md — Double-Entry Posting → prose")
    else:
        print(f"✗ 77_Banking_Ledger_System.md — Double-Entry Posting: marker not found")

    # Balance Computation
    marker2 = "Approach 1: Calculated balance"
    new_content, changed = replace_block_with_prose(content, marker2, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 77_Banking_Ledger_System.md — Balance Computation → prose")
    else:
        print(f"✗ 77_Banking_Ledger_System.md — Balance Computation: marker not found")

    write_file(path, content)

# ─── 78_Multi_Currency_Payment.md ─────────────────────────────────────────────

def fix_78_fx():
    path = os.path.join(PROBLEMS_DIR, "78_Multi_Currency_Payment.md")
    content = read_file(path)
    
    marker = 'User sees price: "$100 USD"'
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        write_file(path, new_content)
        print(f"✓ 78_Multi_Currency_Payment.md — FX Rate Locking → prose")
    else:
        print(f"✗ 78_Multi_Currency_Payment.md — FX Rate Locking: marker not found")

# ─── 79_AB_Testing_Platform.md ────────────────────────────────────────────────

def fix_79_ab_testing():
    path = os.path.join(PROBLEMS_DIR, "79_AB_Testing_Platform.md")
    content = read_file(path)
    
    # Deterministic User Assignment — add python language tag (keep as code)
    python_marker = "def get_variant(user_id, experiment_id"
    pattern = re.compile(r'```\n(.*?def get_variant.*?)```', re.DOTALL)
    new_content = pattern.sub(lambda m: '```python\n' + m.group(1) + '```', content)
    if new_content != content:
        content = new_content
        print(f"✓ 79_AB_Testing_Platform.md — Deterministic Assignment → python code block")
    else:
        print(f"✗ 79_AB_Testing_Platform.md — Deterministic Assignment: marker not found")

    # Statistical Analysis Engine → prose
    marker2 = "Conversion rate per variant"
    new_content, changed = replace_block_with_prose(content, marker2, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 79_AB_Testing_Platform.md — Statistical Analysis → prose")
    else:
        print(f"✗ 79_AB_Testing_Platform.md — Statistical Analysis: marker not found")

    write_file(path, content)

# ─── 80_Content_Moderation_System.md ─────────────────────────────────────────

def fix_80_content_moderation():
    path = os.path.join(PROBLEMS_DIR, "80_Content_Moderation_System.md")
    content = read_file(path)

    # The file has a stray ``` after "Data Stores:" section (line 78 area)
    # This stray ``` wraps the section headings inside a code block.
    # Fix: remove the stray ```.
    # The stray ``` appears immediately after "ClickHouse (moderation analytics, model performance metrics)\n```\n"
    # followed by section headings. We need to remove the second ``` from that pair.
    
    # Find the specific pattern: ``` then blank lines then ## 5. Component Deep Dives
    stray_pattern = re.compile(
        r'(ClickHouse \(moderation analytics, model performance metrics\)\n)```(\n\n\n## 5\.)',
        re.DOTALL
    )
    new_content = stray_pattern.sub(r'\1\2', content)
    if new_content != content:
        content = new_content
        print(f"✓ 80_Content_Moderation_System.md — Removed stray ``` before section 5")
    else:
        print(f"✗ 80_Content_Moderation_System.md — Stray ``` not found with expected pattern")

    # Also fix "Data Stores:" section — format as bullet list
    data_stores_pattern = re.compile(
        r'(```\n\n)(Data Stores:\n  PostgreSQL \(moderation decisions, appeals, policies\)\n  Redis \(rate limiting, user trust scores, model results cache\)\n  Kafka \(content events, moderation events\)\n  S3 \(content storage for review\)\n  ClickHouse \(moderation analytics, model performance metrics\)\n)',
        re.DOTALL
    )
    replacement = r'\1\n**Data Stores:**\n- PostgreSQL — moderation decisions, appeals, policies\n- Redis — rate limiting, user trust scores, model results cache\n- Kafka — content events, moderation events\n- S3 — content storage for review\n- ClickHouse — moderation analytics, model performance metrics\n\n'
    
    # Actually - the data stores section is outside the code block (plain text).
    # Let me use a simpler replacement.
    ds_old = """\nData Stores:
  PostgreSQL (moderation decisions, appeals, policies)
  Redis (rate limiting, user trust scores, model results cache)
  Kafka (content events, moderation events)
  S3 (content storage for review)
  ClickHouse (moderation analytics, model performance metrics)"""

    ds_new = """
**Data Stores:**
- PostgreSQL — moderation decisions, appeals, policies
- Redis — rate limiting, user trust scores, model results cache
- Kafka — content events, moderation events
- S3 — content storage for review
- ClickHouse — moderation analytics, model performance metrics"""

    if ds_old in content:
        content = content.replace(ds_old, ds_new, 1)
        print(f"✓ 80_Content_Moderation_System.md — Data Stores → bullet list")
    else:
        print(f"✗ 80_Content_Moderation_System.md — Data Stores text not found exactly")

    # The "ClickHouse — Analytics" section is now a stray code block (previously block 14 at pos 15026)
    # which wraps the ClickHouse SQL. That block is already tagged as ```sql so it's fine.
    # The "Human Review Queue Flow" ASCII diagram block needs to be replaced by the mermaid SVG
    # (handled in the TypeScript script). But let's strip the section's code block for now.
    # The stray code blocks wrapping section headers will be fixed by removing the first stray.
    # Actually, since section content blocks remain valid ```(content)``` blocks,
    # the remaining structure should be fine.

    write_file(path, content)

# ─── 85_Time_Series_Database.md ───────────────────────────────────────────────

def fix_85_tsdb():
    path = os.path.join(PROBLEMS_DIR, "85_Time_Series_Database.md")
    content = read_file(path)
    
    marker = "block-ulid/"
    prose = """
**On-Disk Block Format (Prometheus TSDB):**

Each block is a directory (named by ULID timestamp) containing:

- **`meta.json`** — Block metadata: ULID, min/max time range, sample counts, series counts, and compaction level. Used for range queries to skip irrelevant blocks.
- **`index`** — Inverted index mapping label name-value pairs to series IDs (posting lists), plus series metadata mapping each series ID to its label set and chunk file references.
- **`chunks/`** — Compressed time-series data files (max 512 MB each). Each chunk stores a single series' samples in Gorilla compression format (XOR delta-of-delta encoding). Typical compression ratio: ~1.37 bytes per sample.
- **`tombstones`** — Deletion markers. Deletes are lazy: marked here until the next compaction physically removes the data.

A 2-hour block for 100K series with 15-second scrape intervals ≈ 480 samples/series × 100K series = 48M samples ≈ 66 MB on disk.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 85_Time_Series_Database.md — On-Disk Block Format → prose")
    else:
        print(f"✗ 85_Time_Series_Database.md — On-Disk Block Format: marker not found")

# ─── 86_Blob_Storage_S3.md ────────────────────────────────────────────────────

def fix_86_blob_storage():
    path = os.path.join(PROBLEMS_DIR, "86_Blob_Storage_S3.md")
    content = read_file(path)
    
    marker = "Volume file (append-only, like a log-structured file)"
    prose = """
**Data Node — Block Format:**

A data node's storage is organized as an **append-only volume file** (similar to a log-structured file):

- **Volume File** — A large pre-allocated file containing fixed-size 64 MB blocks appended sequentially. New data is always written at the end; blocks are never overwritten (immutable once written).
- **Large Object Storage** — Objects ≥ 64 MB span multiple consecutive blocks, with each 64 MB block holding one chunk.
- **Small Object Packing** — Multiple small objects (e.g. 15 KB + 32 KB + 8 KB) are packed into a single 64 MB block to avoid wasted space. Each packed object has a header containing: `{object_id, size, checksum, compression_codec}`.
- **Block Index** — An in-memory index maps `object_id → (volume_id, block_offset, length)` for O(1) random access. This index is persisted to disk periodically and rebuilt from the volume file on restart.

**Deletion** — Implemented as a soft delete: the block index entry is removed, but the physical bytes remain until a compaction pass reclaims space by rewriting live objects to a new volume and discarding the old one.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 86_Blob_Storage_S3.md — Data Node Block Format → prose")
    else:
        print(f"✗ 86_Blob_Storage_S3.md — Data Node Block Format: marker not found")

# ─── 91_P2P_File_Transfer_BitTorrent.md ───────────────────────────────────────

def fix_91_bittorrent():
    path = os.path.join(PROBLEMS_DIR, "91_P2P_File_Transfer_BitTorrent.md")
    content = read_file(path)
    
    # Kademlia DHT Lookup
    marker = "Our node:    NodeA = 01101001"
    new_content, changed = replace_block_with_prose(content, marker, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 91_P2P_File_Transfer_BitTorrent.md — Kademlia DHT Lookup → prose")
    else:
        print(f"✗ 91_P2P_File_Transfer_BitTorrent.md — Kademlia DHT Lookup: marker not found")

    # Routing Table Maintenance
    marker2 = "K-bucket management rules"
    new_content, changed = replace_block_with_prose(content, marker2, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 91_P2P_File_Transfer_BitTorrent.md — Routing Table Maintenance → prose")
    else:
        print(f"✗ 91_P2P_File_Transfer_BitTorrent.md — Routing Table Maintenance: marker not found")

    # Choking/Unchoking Algorithm
    marker3 = "Each peer connection has 4 boolean states"
    new_content, changed = replace_block_with_prose(content, marker3, clean_box=True)
    if changed:
        content = new_content
        print(f"✓ 91_P2P_File_Transfer_BitTorrent.md — Choking Algorithm → prose")
    else:
        print(f"✗ 91_P2P_File_Transfer_BitTorrent.md — Choking Algorithm: marker not found")

    write_file(path, content)

# ─── 100_Search_Ranking_Learning_to_Rank.md ───────────────────────────────────

def fix_100_search_ranking():
    path = os.path.join(PROBLEMS_DIR, "100_Search_Ranking_Learning_to_Rank.md")
    content = read_file(path)
    
    # Feature Store Architecture — the box diagram shows YAML config inside a box.
    # Convert to prose description.
    marker = "SHARED FEATURE DEFINITIONS"
    prose = """
**Feature Store Architecture:**

The Feature Store is built around a **shared feature definitions file** (`features.yaml`) that acts as the single source of truth for all ML features. Each feature specifies its type, data source, aggregation window, and version — ensuring consistency between online (serving) and offline (training) pipelines.

Key components:

- **Feature Pipeline** — Processes raw event logs (click logs, purchase logs, etc.) using Apache Beam or Flink. Computes aggregations defined in `features.yaml` (e.g. `user_click_count_7d`) and writes to both the online and offline stores.
- **Online Feature Store (Redis)** — Low-latency serving store for real-time inference. Keyed by `entity_id` (e.g. `user_id`), returns feature vectors in < 5 ms. Features are pre-computed and cached here.
- **Offline Feature Store (S3 / Parquet)** — Historical feature snapshots used for model training. Stores point-in-time correct feature values alongside training labels to prevent data leakage.
- **Feature Versioning** — `version: 3` on a feature means the pipeline has been updated 3 times. Models pin to a specific version; old versions are maintained until all models migrate.

The separation of online vs offline stores is critical: online needs low latency, offline needs high throughput and historical completeness.
"""
    new_content, changed = replace_block_with_prose(content, marker, replacement_lines=prose)
    if changed:
        write_file(path, new_content)
        print(f"✓ 100_Search_Ranking_Learning_to_Rank.md — Feature Store Architecture → prose")
    else:
        print(f"✗ 100_Search_Ranking_Learning_to_Rank.md — Feature Store Architecture: marker not found")


# ─── Main ─────────────────────────────────────────────────────────────────────

def main():
    print("Converting ASCII art blocks to prose/tables...")
    print()
    
    fix_03_key_value_store()
    fix_11_typeahead()
    fix_20_proximity()
    fix_29_lock_manager()
    fix_30_load_balancer()
    fix_31_1_worker_queue()
    fix_31_2_message_broker()
    fix_52_mentions()
    fix_68_oms()
    fix_69_reviews()
    fix_70_price_comparison()
    fix_71_coupon()
    fix_72_surge()
    fix_73_wallet()
    fix_74_fraud()
    fix_76_exchange()
    fix_77_banking()
    fix_78_fx()
    fix_79_ab_testing()
    fix_80_content_moderation()
    fix_85_tsdb()
    fix_86_blob_storage()
    fix_91_bittorrent()
    fix_100_search_ranking()
    
    print()
    print("Done!")

if __name__ == "__main__":
    main()
