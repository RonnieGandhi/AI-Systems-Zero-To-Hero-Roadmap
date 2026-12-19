import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Pub-Sub System (Kafka-lite)";
export const summary = "Design an in-process pub-sub message broker supporting topics, multiple consumer groups, at-least-once delivery, and backpressure.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Pull-based Consumer Groups & Thread-safe Offset Streams";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

class Message {
    private final String id;
    private final String payload;
    private final long offset;

    public Message(String id, String payload, long offset) {
        this.id = id;
        this.payload = payload;
        this.offset = offset;
    }
    public String getId() { return id; }
    public String getPayload() { return payload; }
    public long getOffset() { return offset; }
}

class Partition {
    private final int id;
    private final List<Message> messages = new CopyOnWriteArrayList<>();
    private final AtomicInteger offsetGenerator = new AtomicInteger(0);

    public Partition(int id) { this.id = id; }
    public int getId() { return id; }

    public synchronized Message append(String payload) {
        int offset = offsetGenerator.getAndIncrement();
        String msgId = "MSG-" + id + "-" + offset;
        Message msg = new Message(msgId, payload, offset);
        messages.add(msg);
        return msg;
    }

    public List<Message> getMessagesFrom(long offset) {
        List<Message> result = new ArrayList<>();
        for (Message m : messages) {
            if (m.getOffset() >= offset) {
                result.add(m);
            }
        }
        return result;
    }
}

class Topic {
    private final String name;
    private final List<Partition> partitions = new ArrayList<>();

    public Topic(String name, int partitionCount) {
        this.name = name;
        for (int i = 0; i < partitionCount; i++) {
            partitions.add(new Partition(i));
        }
    }
    public String getName() { return name; }
    public List<Partition> getPartitions() { return partitions; }
}

class ConsumerGroup {
    private final String id;
    private final Map<Integer, Long> partitionOffsets = new ConcurrentHashMap<>();
    private final Map<Integer, String> partitionOwners = new ConcurrentHashMap<>();

    public ConsumerGroup(String id) { this.id = id; }

    // The first consumer to touch a partition owns it for the whole group.
    public boolean claim(int partitionId, String consumerId) {
        return partitionOwners.computeIfAbsent(partitionId, k -> consumerId).equals(consumerId);
    }
    public String getId() { return id; }

    public long getOffset(int partitionId) {
        return partitionOffsets.getOrDefault(partitionId, 0L);
    }

    public void commit(int partitionId, long offset) {
        partitionOffsets.put(partitionId, offset);
    }
}

class PubSubBroker {
    private final Map<String, Topic> topics = new ConcurrentHashMap<>();
    private final Map<String, ConsumerGroup> groups = new ConcurrentHashMap<>();

    public void createTopic(String name, int partitionCount) {
        topics.put(name, new Topic(name, partitionCount));
    }

    public void registerConsumerGroup(String groupId) {
        groups.put(groupId, new ConsumerGroup(groupId));
    }

    public Message publish(String topicName, int partitionId, String payload) {
        Topic topic = topics.get(topicName);
        if (topic == null || partitionId >= topic.getPartitions().size()) {
            throw new IllegalArgumentException("Invalid topic or partition");
        }
        return topic.getPartitions().get(partitionId).append(payload);
    }

    // Read only: the committed offset does not move until commit() is called.
    public List<Message> poll(String topicName, int partitionId, String groupId, String consumerId) {
        Topic topic = topics.get(topicName);
        ConsumerGroup group = groups.get(groupId);
        if (topic == null || group == null || partitionId >= topic.getPartitions().size()) {
            return Collections.emptyList();
        }
        if (!group.claim(partitionId, consumerId)) {
            return Collections.emptyList(); // another member owns this partition
        }

        Partition partition = topic.getPartitions().get(partitionId);
        return partition.getMessagesFrom(group.getOffset(partitionId));
    }

    // Called after processing: the next offset to read is last processed offset + 1.
    public boolean commit(String groupId, int partitionId, String consumerId, long nextOffset) {
        ConsumerGroup group = groups.get(groupId);
        if (group == null || !group.claim(partitionId, consumerId)) {
            return false;
        }
        group.commit(partitionId, nextOffset);
        return true;
    }
}

public class PubSubDriver {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== KAFKA-LITE PUB-SUB SYSTEM SIMULATION ===");
        PubSubBroker broker = new PubSubBroker();

        broker.createTopic("orders", 2);
        broker.registerConsumerGroup("billing-service");
        broker.registerConsumerGroup("analytics-service");

        // Concurrent publishing simulation
        ExecutorService executor = Executors.newFixedThreadPool(2);
        executor.submit(() -> {
            broker.publish("orders", 0, "Order-101-Paid");
            broker.publish("orders", 0, "Order-102-Paid");
        });
        executor.submit(() -> {
            broker.publish("orders", 1, "Order-201-Paid");
            broker.publish("orders", 1, "Order-202-Paid");
        });

        executor.shutdown();
        executor.awaitTermination(1, TimeUnit.SECONDS);

        // Billing Service Polls
        System.out.println("\\n--- Billing Service Polls Partition 0 ---");
        List<Message> billingP0 = broker.poll("orders", 0, "billing-service", "billing-1");
        for (Message m : billingP0) {
            System.out.println("Billing got: " + m.getPayload() + " (Offset: " + m.getOffset() + ")");
        }

        // At-least-once: no commit yet, so the same batch comes back. A second member gets nothing.
        System.out.println("Re-poll before commit: " + broker.poll("orders", 0, "billing-service", "billing-1").size() + " messages");
        System.out.println("Other member billing-2 on P0: " + broker.poll("orders", 0, "billing-service", "billing-2").size() + " messages");
        broker.commit("billing-service", 0, "billing-1", billingP0.get(billingP0.size() - 1).getOffset() + 1);
        System.out.println("Re-poll after commit: " + broker.poll("orders", 0, "billing-service", "billing-1").size() + " messages");

        System.out.println("\\n--- Billing Service Polls Partition 1 ---");
        List<Message> billingP1 = broker.poll("orders", 1, "billing-service", "billing-2");
        for (Message m : billingP1) {
            System.out.println("Billing got: " + m.getPayload() + " (Offset: " + m.getOffset() + ")");
        }

        // Analytics Service Polls
        System.out.println("\\n--- Analytics Service Polls Partition 0 (Independent offsets) ---");
        List<Message> analyticsP0 = broker.poll("orders", 0, "analytics-service", "analytics-1");
        for (Message m : analyticsP0) {
            System.out.println("Analytics got: " + m.getPayload() + " (Offset: " + m.getOffset() + ")");
        }
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Message {
  constructor(
    public readonly id: string,
    public readonly payload: string,
    public readonly offset: number
  ) {}
}

export class Partition {
  private messages: Message[] = [];
  private nextOffset = 0;

  constructor(public readonly id: number) {}

  public append(payload: string): Message {
    const msgId = "MSG-" + this.id + "-" + this.nextOffset;
    const msg = new Message(msgId, payload, this.nextOffset++);
    this.messages.push(msg);
    return msg;
  }

  public getMessagesFrom(offset: number): Message[] {
    return this.messages.filter((m) => m.offset >= offset);
  }
}

export class Topic {
  public partitions: Partition[] = [];
  constructor(public readonly name: string, partitionCount: number) {
    for (let i = 0; i < partitionCount; i++) {
      this.partitions.push(new Partition(i));
    }
  }
}

export class ConsumerGroup {
  private partitionOffsets: Map<number, number> = new Map();
  private partitionOwners: Map<number, string> = new Map();
  constructor(public readonly id: string) {}

  // The first consumer to touch a partition owns it for the whole group.
  public claim(partitionId: number, consumerId: string): boolean {
    if (!this.partitionOwners.has(partitionId)) {
      this.partitionOwners.set(partitionId, consumerId);
    }
    return this.partitionOwners.get(partitionId) === consumerId;
  }

  public getOffset(partitionId: number): number {
    return this.partitionOffsets.get(partitionId) ?? 0;
  }

  public commit(partitionId: number, offset: number): void {
    this.partitionOffsets.set(partitionId, offset);
  }
}

export class PubSubBroker {
  private topics: Map<string, Topic> = new Map();
  private groups: Map<string, ConsumerGroup> = new Map();

  public createTopic(name: string, partitionCount: number): void {
    this.topics.set(name, new Topic(name, partitionCount));
  }

  public registerConsumerGroup(groupId: string): void {
    this.groups.set(groupId, new ConsumerGroup(groupId));
  }

  public publish(topicName: string, partitionId: number, payload: string): Message {
    const topic = this.topics.get(topicName);
    if (!topic || partitionId >= topic.partitions.length) {
      throw new Error("Topic/partition invalid");
    }
    return topic.partitions[partitionId].append(payload);
  }

  // Read only: the committed offset does not move until commit() is called.
  public poll(topicName: string, partitionId: number, groupId: string, consumerId: string): Message[] {
    const topic = this.topics.get(topicName);
    const group = this.groups.get(groupId);
    if (!topic || !group || partitionId >= topic.partitions.length) {
      return [];
    }
    if (!group.claim(partitionId, consumerId)) {
      return []; // another member owns this partition
    }

    const partition = topic.partitions[partitionId];
    return partition.getMessagesFrom(group.getOffset(partitionId));
  }

  // Called after processing: the next offset to read is last processed offset + 1.
  public commit(groupId: string, partitionId: number, consumerId: string, nextOffset: number): boolean {
    const group = this.groups.get(groupId);
    if (!group || !group.claim(partitionId, consumerId)) {
      return false;
    }
    group.commit(partitionId, nextOffset);
    return true;
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== RUNNING TYPESCRIPT PUB-SUB DRIVER ===");
  const broker = new PubSubBroker();
  broker.createTopic("transactions", 2);
  broker.registerConsumerGroup("fraud-alert");

  broker.publish("transactions", 0, "Txn-999-USD");
  broker.publish("transactions", 0, "Txn-1000-USD");
  broker.publish("transactions", 1, "Txn-1001-EUR");

  const fraudGroupP0 = broker.poll("transactions", 0, "fraud-alert", "fraud-1");
  fraudGroupP0.forEach((m) => {
    console.log("Fraud Alert Group read: " + m.payload + " (Offset: " + m.offset + ")");
  });

  // At-least-once: no commit yet, so the same batch comes back. A second member gets nothing.
  console.log("Re-poll before commit: " + broker.poll("transactions", 0, "fraud-alert", "fraud-1").length + " messages");
  console.log("Other member fraud-2 on P0: " + broker.poll("transactions", 0, "fraud-alert", "fraud-2").length + " messages");
  broker.commit("fraud-alert", 0, "fraud-1", fraudGroupP0[fraudGroupP0.length - 1].offset + 1);
  console.log("Re-poll after commit: " + broker.poll("transactions", 0, "fraud-alert", "fraud-1").length + " messages");

  const fraudGroupP1 = broker.poll("transactions", 1, "fraud-alert", "fraud-2");
  fraudGroupP1.forEach((m) => {
    console.log("Fraud Alert Group read: " + m.payload + " (Offset: " + m.offset + ")");
  });
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from threading import Lock
import threading

class Message:
    def __init__(self, msg_id: str, payload: str, offset: int):
        self.id = msg_id
        self.payload = payload
        self.offset = offset

class Partition:
    def __init__(self, partition_id: int):
        self.id = partition_id
        self.messages = []
        self.next_offset = 0
        self._lock = Lock()

    def append(self, payload: str) -> Message:
        with self._lock:
            msg_id = f"MSG-{self.id}-{self.next_offset}"
            msg = Message(msg_id, payload, self.next_offset)
            self.next_offset += 1
            self.messages.append(msg)
            return msg

    def get_messages_from(self, offset: int) -> list[Message]:
        with self._lock:
            return [m for m in self.messages if m.offset >= offset]

class Topic:
    def __init__(self, name: str, partition_count: int):
        self.name = name
        self.partitions = [Partition(i) for i in range(partition_count)]

class ConsumerGroup:
    def __init__(self, group_id: str):
        self.id = group_id
        self.partition_offsets = {}
        self.partition_owners = {}
        self._lock = Lock()

    def claim(self, partition_id: int, consumer_id: str) -> bool:
        # The first consumer to touch a partition owns it for the whole group.
        with self._lock:
            return self.partition_owners.setdefault(partition_id, consumer_id) == consumer_id

    def get_offset(self, partition_id: int) -> int:
        with self._lock:
            return self.partition_offsets.get(partition_id, 0)

    def commit(self, partition_id: int, offset: int):
        with self._lock:
            self.partition_offsets[partition_id] = offset

class PubSubBroker:
    def __init__(self):
        self.topics = {}
        self.groups = {}
        self._lock = Lock()

    def create_topic(self, name: str, partition_count: int):
        with self._lock:
            self.topics[name] = Topic(name, partition_count)

    def register_consumer_group(self, group_id: str):
        with self._lock:
            self.groups[group_id] = ConsumerGroup(group_id)

    def publish(self, topic_name: str, partition_id: int, payload: str) -> Message:
        topic = self.topics.get(topic_name)
        if not topic or partition_id >= len(topic.partitions):
            raise ValueError("Invalid topic/partition")
        return topic.partitions[partition_id].append(payload)

    # Read only: the committed offset does not move until commit() is called.
    def poll(self, topic_name: str, partition_id: int, group_id: str, consumer_id: str) -> list[Message]:
        topic = self.topics.get(topic_name)
        group = self.groups.get(group_id)
        if not topic or not group or partition_id >= len(topic.partitions):
            return []
        if not group.claim(partition_id, consumer_id):
            return []  # another member owns this partition

        partition = topic.partitions[partition_id]
        return partition.get_messages_from(group.get_offset(partition_id))

    # Called after processing: the next offset to read is last processed offset + 1.
    def commit(self, group_id: str, partition_id: int, consumer_id: str, next_offset: int) -> bool:
        group = self.groups.get(group_id)
        if not group or not group.claim(partition_id, consumer_id):
            return False
        group.commit(partition_id, next_offset)
        return True

if __name__ == "__main__":
    print("=== RUNNING KAFKA-LITE PYTHON DRIVER ===")
    broker = PubSubBroker()
    broker.create_topic("clicks", 2)
    broker.register_consumer_group("dashboard-aggregator")

    broker.publish("clicks", 0, "click_home_page")
    broker.publish("clicks", 0, "click_pricing_page")
    broker.publish("clicks", 1, "click_signup_page")

    dashboard_p0 = broker.poll("clicks", 0, "dashboard-aggregator", "dash-1")
    for m in dashboard_p0:
        print(f"Dashboard got click: {m.payload} on Partition 0")

    # At-least-once: no commit yet, so the same batch comes back. A second member gets nothing.
    print(f"Re-poll before commit: {len(broker.poll('clicks', 0, 'dashboard-aggregator', 'dash-1'))} messages")
    print(f"Other member dash-2 on P0: {len(broker.poll('clicks', 0, 'dashboard-aggregator', 'dash-2'))} messages")
    broker.commit("dashboard-aggregator", 0, "dash-1", dashboard_p0[-1].offset + 1)
    print(f"Re-poll after commit: {len(broker.poll('clicks', 0, 'dashboard-aggregator', 'dash-1'))} messages")

    dashboard_p1 = broker.poll("clicks", 1, "dashboard-aggregator", "dash-2")
    for m in dashboard_p1:
        print(f"Dashboard got click: {m.payload} on Partition 1")
`;

export const content: ProblemContent = {
  slug: "11-pub-sub",
  quickCard: {
    kind: "lld",
    entities: [
      "PubSubBroker",
      "Topic",
      "Partition",
      "Message",
      "ConsumerGroup",
    ],
    patterns: [
      { pattern: "Pull-based pub-sub", where: "Producers only call `publish`. Each `ConsumerGroup` keeps its own offsets and calls `poll`, so the broker never pushes." },
      { pattern: "Copy-on-write snapshot", where: "`Partition` stores messages in a `CopyOnWriteArrayList`, so readers iterate a snapshot without blocking writers." },
    ],
    keyIdea: "Separate storage from consumption. A `Partition` is an append-only log with monotonic offsets and nothing is deleted on read. Each `ConsumerGroup` stores one next-offset per partition, so many groups share one log and a rewind is just writing a smaller offset.",
    hazard: "Duplicate or skipped offsets. `Partition.append` is `synchronized` over an `AtomicInteger`, so offsets stay gap-free. Only `commit` moves the offset, so delivery is at-least-once and consumers must be idempotent.",
    extensions: [
      "Route by key: hash a message key to a partition so one entity's events stay ordered.",
      "Add rebalancing so a partition owned by a dead member moves to a live one in the group.",
      "Add retention by trimming messages once every group has committed past them, keeping offsets stable.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two producers publish to the same partition at once. How do you know offsets have no gaps or duplicates?",
        answer: "Partition.append() is synchronized, so the offset draw from AtomicInteger.getAndIncrement(), the Message creation and the add to the CopyOnWriteArrayList happen as one step. Two producers take turns and get consecutive offsets in list order. Different partitions have different monitors, so publishing to partition 0 and 1 runs in parallel. The cost is that one hot partition serializes all its producers, which is why key routing matters.",
        level: "senior",
      },
      {
        question: "Walk through what delivery guarantee poll() gives, and what happens if the consumer crashes after it returns but before commit().",
        answer: "poll() only reads getMessagesFrom(group.getOffset(partitionId)) and leaves the committed offset alone. The consumer processes the batch and then calls PubSubBroker.commit() with lastOffset + 1. A crash before that call means the next poll returns the same batch, so delivery is at least once and duplicates are possible. Consumers must be idempotent, and committing before processing would flip this to at most once.",
        level: "senior",
      },
      {
        question: "Two consumers in the same group poll the same partition at the same time. What stops them reading the same offset, and what is still missing?",
        answer: "ConsumerGroup.claim() uses ConcurrentHashMap.computeIfAbsent so the first consumerId to touch a partition becomes its only owner, and poll() and commit() return nothing or false for any other member. Within a group each partition is read by one consumer. What remains is rebalancing: if the owner dies, the partition stays stuck, so you need heartbeats and a reassignment that bumps an epoch to fence the old owner.",
        level: "staff",
      },
      {
        question: "How would you test that two groups consume independently and that a rewind works?",
        answer: "Publish messages to a partition, then poll with billing-service and assert it gets all of them. Poll with analytics-service and assert it also gets all, because each ConsumerGroup has its own partitionOffsets map. Poll billing again and assert the same batch, then commit and assert an empty list. Then commit offset 0 and poll again to see replay. No clock is involved, so the test is fully deterministic, apart from the producer threads which can be joined first.",
        level: "senior",
      },
      {
        question: "getMessagesFrom() loops over the whole list on every poll. What breaks at 10x, and what would you change?",
        answer: "Each poll walks every Message in the CopyOnWriteArrayList to compare offsets, so cost grows with the log, not with the new messages. Since offsets are dense and start at zero, the offset equals the list index, so the code could use subList from the requested offset in constant time. Also CopyOnWriteArrayList copies the whole array on every append, so a heavy write load needs an array chunk or a segment log instead.",
        level: "staff",
      },
      {
        question: "Add retention so old messages are deleted. What does this do to offsets and to slow groups?",
        answer: "Offsets are stored in Message, so they can stay stable only if the list index is no longer used as the offset. Keep a baseOffset on Partition and trim messages below the smallest committed offset across all ConsumerGroup objects. A slow or newly registered group then asks for an offset that is gone, so poll() must either reset it to baseOffset or return an error. Time based retention drops data a slow group still wants.",
        level: "staff",
      },
      {
        question: "Why is this pull based and not a push to subscribers, and how would you add key based routing?",
        answer: "With pull, PubSubBroker.poll() lets each ConsumerGroup control pace and keep its own offset, so a slow billing service never blocks publish(). Push would need per subscriber queues and backpressure. For keys, publish() currently takes an explicit partitionId, so add an overload that picks the partition by hash of key modulo the partition count. The risk is that changing the partition count later remaps keys and breaks per key ordering.",
        level: "senior",
      },
    ],
  },
  title: "Pub-Sub System (Kafka-lite)",
  order: 11,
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
              <li><strong>Topic Partitions</strong>: Support multi-partition message topic distribution to enable balanced load levels.</li>
              <li><strong>Dynamic Consumer Groups</strong>: Allow multiple consumer groups to pull the same topic message logs independently.</li>
              <li><strong>At-Least-Once Delivery</strong>: Polling never moves the offset. It advances only when the consumer calls commit after processing, enabling reliable log replays.</li>
              <li><strong>Single Owner per Partition</strong>: Within one consumer group, each partition is read by exactly one member.</li>
              <li><strong>Explicit Offset Rewinds</strong>: Let consumer groups rewind offsets to replay previous partition historical logs.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Cluster Networking Broker Consensus</strong>: Ignores Raft/ZooKeeper consensus; system is in-process memory-based.</li>
              <li><strong>No File System Storage Segments</strong>: Does not serialize messages to local partition log files on hard disks.</li>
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
          <p>The broker owns the topic registry and the consumer groups. A topic fans out into partitions, each partition is an append-only log of messages with monotonic offsets, and every consumer group tracks its own read position per partition. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Pub-Sub System (Kafka-lite)  ·  UML Class Diagram
================================================================================================

                       ┌────────────────────────────────────────────┐
                       │                PubSubBroker                │
                       ├────────────────────────────────────────────┤
                       │ - topics: Map<String, Topic>               │
                       │ - groups: Map<String, ConsumerGroup>       │
                       ├────────────────────────────────────────────┤
                       │ + createTopic(name, parts): void           │
                       │ + registerConsumerGroup(id): void          │
                       │ + publish(topic, part, payload): Message   │
                       │ + poll(topic, part, group, consumer): List │
                       │ + commit(group, part, consumer, off): bool │
                       └──────────────────────┬─────────────────────┘
                                              │
                   ┌──────────────────────────┴──────────────────────────┐
                   │                                                     │
                   ▼                                                     ▼
  ┌────────────────────────────────┐                ┌─────────────────────────────────────────┐
  │             Topic              │                │              ConsumerGroup              │
  ├────────────────────────────────┤                ├─────────────────────────────────────────┤
  │ - name: String                 │                │ - id: String                            │
  │ - partitions: List<Partition>  │                │ - partitionOffsets: Map<Integer, Long>  │
  └────────────────┬───────────────┘                │ - partitionOwners: Map<Integer, String> │
                   │                                ├─────────────────────────────────────────┤
                   │                                │ + claim(part, consumer): boolean        │
                   │                                │ + getOffset(part): long                 │
                   │                                │ + commit(part, offset): void            │
                   │                                └─────────────────────────────────────────┘
                   │
                   │ contains many
                   ▼
  ┌───────────────────────────────────────────┐
  │                 Partition                 │
  ├───────────────────────────────────────────┤
  │ - id: int                                 │
  │ - messages: List<Message>                 │
  │ - offsetGenerator: AtomicInteger          │
  ├───────────────────────────────────────────┤
  │ + append(payload): Message  «sync»        │
  │ + getMessagesFrom(offset): List<Message>  │
  └────────────────┬──────────────────────────┘
                   │ holds many
                   ▼
        ┌────────────────────┐
        │      Message       │
        ├────────────────────┤
        │ - id: String       │
        │ - payload: String  │
        │ - offset: long     │
        └────────────────────┘

  AHA: a Partition is an append-only log with monotonic offsets; the broker never
  deletes on read. Each ConsumerGroup stores its own next-offset per partition, so
  many readers share one log. poll() does not move the offset, commit() does  =>  at-least-once.

  Legend:   ◆── owns / contains    ┄▶ reads via offset
`} />
          <ul>
            <li><strong>Partition as an append-only log</strong>: each <code>Partition</code> assigns a monotonically increasing offset on append, which is what makes replay and ordered reads possible.</li>
            <li><strong>Independent group offsets</strong>: a <code>ConsumerGroup</code> stores a per-partition offset, so billing and analytics read the same log at their own pace without interfering.</li>
            <li><strong>At-least-once commit</strong>: <code>poll</code> leaves the group&rsquo;s offset alone and only an explicit <code>commit</code> advances it, so a crash before commit re-delivers rather than drops.</li>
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
            <li><strong>Pull-Based Publish & Subscribe</strong>:
              Producers only call <code>publish</code> and never learn which <code>ConsumerGroup</code> reads the message later. This is not the Observer pattern, because the broker keeps no subscriber list and sends no callbacks. Each <code>ConsumerGroup</code> remembers its own offset per partition and pulls new messages with <code>poll</code>.
            </li>
            <li><strong>Copy-On-Write Snapshot</strong>:
              Each <code>Partition</code> stores its messages in a <code>CopyOnWriteArrayList</code>, so a reader iterates over a snapshot of the array and never blocks a producer that is appending.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Offset-Based Delivery & At-Least-Once Semantics",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>The log plus an offset per reader</h3>
          <p>
            The core trick that makes this scale is separating storage from consumption. A partition is a simple append-only log where every message gets the next integer offset. The broker never deletes a message when it is read. Instead each consumer group remembers a single number per partition, the offset of the next message it wants, so many independent readers share one copy of the log and nobody blocks anybody else.
          </p>
          <ol>
            <li>Publish appends the payload and stamps it with the next offset for that partition.</li>
            <li>Poll reads the group&rsquo;s stored offset and returns every message at or after it without changing the offset. After processing, the consumer commits the offset past the last message it handled.</li>
            <li>Rewinding is just writing a smaller offset back, which replays history for free.</li>
          </ol>
          <h3>At-least-once versus at-most-once</h3>
          <p>
            When the offset is committed decides the delivery guarantee. Committing after the consumer has processed the batch gives at-least-once: if the consumer crashes before committing, the same messages come back on the next poll, so nothing is lost but a duplicate is possible. Committing before processing would instead give at-most-once, where a crash loses the in-flight batch. This design commits only on an explicit call after processing, so downstream handlers must be idempotent to absorb the occasional repeat.
          </p>
          <h3>Why partitions exist</h3>
          <p>
            Ordering is only guaranteed within a partition, never across them. By hashing a key to a partition, all events for one entity stay ordered while unrelated entities spread across partitions for parallel throughput. This is the fundamental trade that lets the system scale horizontally while still preserving per-key order.
          </p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Message Streaming Pipeline</h3>
          <ol>
            <li>Producer invokes <code>publish(topic, partitionId, payload)</code>.</li>
            <li>Broker fetches topic and target partition:
              <ol type="a">
                <li>Acquire exclusive partition lock.</li>
                <li>Generate incremented offset: <code>offset = offsetGenerator++</code>.</li>
                <li>Append new <code>Message</code> to internal partition sequence array, release lock.</li>
              </ol>
            </li>
            <li>Consumer invokes <code>poll(topic, partitionId, groupId)</code>:
              <ol type="a">
                <li>Retrieve consumer group&apos;s current committed offset for partition: <code>nextOffset = group.getOffset(partitionId)</code>.</li>
                <li>Claim the partition for the calling consumer. If another member of the group owns it, return an empty list.</li>
                <li>Fetch all partition messages starting from <code>nextOffset</code> and return them without moving the offset.</li>
              </ol>
            </li>
            <li>After processing, consumer invokes <code>commit(groupId, partitionId, consumerId, lastOffset + 1)</code>, which only the owning member may do.</li>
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
            In high-throughput message brokers, multiple producer threads publish payloads while multiple consumer threads pull offsets simultaneously:
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: Store topic registers and offset values inside high-performance thread-safe classes (<code>ConcurrentHashMap</code>).</li>
            <li><strong>Single Owner per Partition</strong>: <code>ConsumerGroup.claim</code> uses <code>computeIfAbsent</code> so only the first consumer to touch a partition owns it, and two members of one group never read the same offset.</li>
            <li><strong>Atomic Offset Generators</strong>: Coordinate sequential partition index allocations using hardware atomic counters (<code>AtomicInteger</code>) to eliminate sequence gaps.</li>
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
          <p>Highly scalable production blueprints showing partitioned logs, independent group offsets, and at-least-once delivery in Java, TypeScript, and Python.</p>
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
          <p>The pub-sub broker is the backbone of event-driven design: a durable log, many independent readers, and ordered partitions. Its ideas feed directly into notification, logging, and queueing systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> is a natural consumer of this broker, fanning events out to email, SMS, and push channels.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> shares the append-only log and asynchronous consumer model.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> also pulls work items from a queue and tracks progress per worker.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> decouples publishers from the subscribers that react to events.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how consumers absorb the duplicates that at-least-once delivery can produce.</li>
          </ul>
        </div>
      ),
    },
  ],
};
