import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Notification Service";
export const summary = "Design a multi-channel notification service supporting push, SMS, and email delivery with priority routing strategies, rate limiting, message decorators, and delivery tracking.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Simple Factory, Adapter Pattern, Strategy Pattern, Decorator Pattern, Rate Limiting";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum ChannelType { SMS, EMAIL, PUSH }
enum Priority {
    URGENT(0), HIGH(1), NORMAL(2);
    private final int value;
    Priority(int val) { this.value = val; }
    public int getValue() { return value; }
}

interface SendableNotification {
    String getId();
    String getRecipient();
    String getContent();
    ChannelType getChannel();
    Priority getPriority();
}

class SimpleNotification implements SendableNotification {
    private final String id;
    private final String recipient;
    private final String content;
    private final ChannelType channel;
    private final Priority priority;

    public SimpleNotification(String id, String recipient, String content, ChannelType channel, Priority priority) {
        this.id = id;
        this.recipient = recipient;
        this.content = content;
        this.channel = channel;
        this.priority = priority;
    }

    public String getId() { return id; }
    public String getRecipient() { return recipient; }
    public String getContent() { return content; }
    public ChannelType getChannel() { return channel; }
    public Priority getPriority() { return priority; }
}

// ─── DECORATOR PATTERN (ENRICHMENT) ──────────────────────────────────────────
abstract class NotificationDecorator implements SendableNotification {
    protected final SendableNotification decorated;
    public NotificationDecorator(SendableNotification decorated) { this.decorated = decorated; }
    public String getId() { return decorated.getId(); }
    public String getRecipient() { return decorated.getRecipient(); }
    public String getContent() { return decorated.getContent(); }
    public ChannelType getChannel() { return decorated.getChannel(); }
    public Priority getPriority() { return decorated.getPriority(); }
}

class EncryptedNotificationDecorator extends NotificationDecorator {
    public EncryptedNotificationDecorator(SendableNotification decorated) { super(decorated); }
    @Override
    public String getContent() { 
        return "[ENCRYPTED] " + Base64.getEncoder().encodeToString(decorated.getContent().getBytes()); 
    }
}

class TrackingNotificationDecorator extends NotificationDecorator {
    private final String trackerId;
    public TrackingNotificationDecorator(SendableNotification decorated, String trackerId) {
        super(decorated);
        this.trackerId = trackerId;
    }
    @Override
    public String getContent() { 
        return decorated.getContent() + " [TrackingRef: " + trackerId + "]"; 
    }
}

// ─── STRATEGY PATTERN (DYNAMIC ROUTING) ──────────────────────────────────────
interface RoutingStrategy {
    ChannelType route(SendableNotification notification);
}

class CostEffectiveRouting implements RoutingStrategy {
    @Override
    public ChannelType route(SendableNotification n) {
        if (n.getPriority() == Priority.URGENT) return ChannelType.SMS;
        return ChannelType.EMAIL;
    }
}

class PushPreferredRouting implements RoutingStrategy {
    @Override
    public ChannelType route(SendableNotification n) {
        return ChannelType.PUSH;
    }
}

// ─── RATE LIMITER (TOKEN BUCKET) ──────────────────────────────────────────────
class TokenBucketRateLimiter {
    private final int capacity;
    private final long refillRateMs;
    private int tokens;
    private long lastRefillTime;

    public TokenBucketRateLimiter(int capacity, long refillRateMs) {
        this.capacity = capacity;
        this.refillRateMs = refillRateMs;
        this.tokens = capacity;
        this.lastRefillTime = System.currentTimeMillis();
    }

    public synchronized boolean tryAcquire() {
        refill();
        if (tokens > 0) {
            tokens--;
            return true;
        }
        return false;
    }

    private void refill() {
        long now = System.currentTimeMillis();
        long elapsed = now - lastRefillTime;
        if (elapsed >= refillRateMs) {
            int newTokens = (int) (elapsed / refillRateMs);
            tokens = Math.min(capacity, tokens + newTokens);
            lastRefillTime = now;
        }
    }
}

// ─── FACTORY METHOD FOR CHANNELS ─────────────────────────────────────────────
interface NotificationChannel {
    boolean send(SendableNotification notification);
}

// ─── ADAPTER PATTERN: THREE VENDOR SDKS WITH INCOMPATIBLE SHAPES ──────────────
class TwilioLikeClient {
    private final AtomicInteger sequence = new AtomicInteger();
    public String createMessage(String to, String body) {
        System.out.println("[Twilio] createMessage to=" + to + " body=" + body);
        return "SM-" + sequence.incrementAndGet();
    }
}

class ApnsLikeClient {
    public int push(String deviceToken, String payloadJson) {
        System.out.println("[APNs] push token=" + deviceToken + " payload=" + payloadJson);
        return 200;
    }
}

class SmtpLikeClient {
    public int send(String from, String to, String subject, String html) {
        System.out.println("[SMTP] from=" + from + " to=" + to + " subject=" + subject + " html=" + html);
        return 250;
    }
}

class TwilioSmsAdapter implements NotificationChannel {
    private final TwilioLikeClient client;
    public TwilioSmsAdapter(TwilioLikeClient client) { this.client = client; }
    @Override
    public boolean send(SendableNotification n) {
        String sid = client.createMessage(n.getRecipient(), n.getContent());
        return sid != null && !sid.isEmpty();
    }
}

class ApnsPushAdapter implements NotificationChannel {
    private final ApnsLikeClient client;
    public ApnsPushAdapter(ApnsLikeClient client) { this.client = client; }
    @Override
    public boolean send(SendableNotification n) {
        String escaped = n.getContent().replace("\\\\", "\\\\\\\\").replace("\\"", "\\\\\\"");
        String payload = "{\\"aps\\":{\\"alert\\":\\"" + escaped + "\\"}}";
        return client.push(n.getRecipient(), payload) == 200;
    }
}

class SmtpEmailAdapter implements NotificationChannel {
    private final SmtpLikeClient client;
    private final String fromAddress;
    public SmtpEmailAdapter(SmtpLikeClient client, String fromAddress) {
        this.client = client;
        this.fromAddress = fromAddress;
    }
    @Override
    public boolean send(SendableNotification n) {
        return client.send(fromAddress, n.getRecipient(), "Notification", "<p>" + n.getContent() + "</p>") == 250;
    }
}

class ChannelFactory {
    private static final Map<ChannelType, NotificationChannel> channels = new ConcurrentHashMap<>();
    public static void register(ChannelType type, NotificationChannel channel) {
        channels.put(type, channel);
    }
    public static NotificationChannel getChannel(ChannelType type) {
        return channels.get(type);
    }
}

// ─── CONCURRENT NOTIFICATION SERVICE ──────────────────────────────────────────
class NotificationService {
    private final PriorityBlockingQueue<SendableNotification> queue = new PriorityBlockingQueue<>(100,
            Comparator.comparingInt(n -> n.getPriority().getValue()));
    private final Set<String> idempotencyStore = ConcurrentHashMap.newKeySet();
    private final List<SendableNotification> deadLetterQueue = new CopyOnWriteArrayList<>();
    private final TokenBucketRateLimiter rateLimiter = new TokenBucketRateLimiter(5, 500); // 5 per 500ms
    private final RoutingStrategy routingStrategy;
    private final ExecutorService executor = Executors.newFixedThreadPool(2);
    private volatile boolean running = true;

    public NotificationService(RoutingStrategy routingStrategy) {
        this.routingStrategy = routingStrategy;
        for (int i = 0; i < 2; i++) {
            executor.submit(this::processQueue);
        }
    }

    public boolean submitNotification(SendableNotification n) {
        if (!idempotencyStore.add(n.getId())) {
            System.out.println("[Service] Discarding duplicate notification ID: " + n.getId());
            return false;
        }
        queue.offer(n);
        return true;
    }

    private void processQueue() {
        while (running) {
            try {
                SendableNotification n = queue.poll(100, TimeUnit.MILLISECONDS);
                if (n == null) continue;

                if (!rateLimiter.tryAcquire()) {
                    System.out.println("[Service] Rate limit hit! Re-queueing notification: " + n.getId());
                    queue.offer(n);
                    Thread.sleep(100);
                    continue;
                }

                boolean success = false;
                try {
                    ChannelType targeted = routingStrategy.route(n);
                    NotificationChannel channel = ChannelFactory.getChannel(targeted);
                    success = channel != null && channel.send(n);
                } catch (RuntimeException e) {
                    System.out.println("[Service] Delivery error for " + n.getId() + ": " + e.getMessage());
                }
                if (!success) {
                    System.out.println("[Service] Delivery failed for: " + n.getId() + ". Sending to DLQ.");
                    deadLetterQueue.add(n);
                    idempotencyStore.remove(n.getId()); // allow a resubmit of a message that was never delivered
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }

    public int deadLetterCount() { return deadLetterQueue.size(); }

    public void shutdown() {
        running = false;
        executor.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== Notification Service Concurrent Driver ===");
        // Each adapter wraps one vendor SDK behind the common NotificationChannel interface.
        ChannelFactory.register(ChannelType.SMS, new TwilioSmsAdapter(new TwilioLikeClient()));
        ChannelFactory.register(ChannelType.PUSH, new ApnsPushAdapter(new ApnsLikeClient()));
        ChannelFactory.register(ChannelType.EMAIL, new SmtpEmailAdapter(new SmtpLikeClient(), "noreply@example.com"));
        NotificationService service = new NotificationService(new CostEffectiveRouting());

        SendableNotification n1 = new SimpleNotification("MSG-001", "+15550199", "Your OTP is 4829", ChannelType.SMS, Priority.URGENT);
        SendableNotification n2 = new SimpleNotification("MSG-002", "alice@example.com", "Welcome onboard!", ChannelType.EMAIL, Priority.NORMAL);
        
        // Wrap with Decorators
        SendableNotification enriched = new TrackingNotificationDecorator(
            new EncryptedNotificationDecorator(n2), "TRACK-999"
        );

        service.submitNotification(n1);
        service.submitNotification(enriched);
        service.submitNotification(n1); // Duplicate check

        Thread.sleep(1000);
        service.shutdown();

        // A routing failure goes to the DLQ without killing the worker, and the id is cleared for a resubmit.
        NotificationService flaky = new NotificationService(n -> { throw new IllegalStateException("no route"); });
        SendableNotification bad = new SimpleNotification("MSG-BAD", "+15550100", "Will fail", ChannelType.SMS, Priority.NORMAL);
        flaky.submitNotification(bad);
        Thread.sleep(300);
        System.out.println("Resubmit after DLQ accepted: " + flaky.submitNotification(bad));
        Thread.sleep(300);
        System.out.println("Worker alive, DLQ size: " + flaky.deadLetterCount());
        flaky.shutdown();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum ChannelType { SMS, EMAIL, PUSH }
export enum Priority { URGENT, HIGH, NORMAL }

export interface SendableNotification {
  id: string;
  recipient: string;
  content: string;
  channel: ChannelType;
  priority: Priority;
}

export class SimpleNotification implements SendableNotification {
  constructor(
    public readonly id: string,
    public readonly recipient: string,
    public readonly content: string,
    public readonly channel: ChannelType,
    public readonly priority: Priority
  ) {}
}

// ─── DECORATOR PATTERN ───────────────────────────────────────────────────────
export abstract class NotificationDecorator implements SendableNotification {
  constructor(protected readonly decorated: SendableNotification) {}

  public get id(): string { return this.decorated.id; }
  public get recipient(): string { return this.decorated.recipient; }
  public get content(): string { return this.decorated.content; }
  public get channel(): ChannelType { return this.decorated.channel; }
  public get priority(): Priority { return this.decorated.priority; }
}

export class EncryptedNotificationDecorator extends NotificationDecorator {
  public get content(): string {
    return \`[ENCRYPTED] \${Buffer.from(this.decorated.content).toString("base64")}\`;
  }
}

export class TrackingNotificationDecorator extends NotificationDecorator {
  constructor(decorated: SendableNotification, private readonly trackerId: string) {
    super(decorated);
  }
  public get content(): string {
    return \`\${this.decorated.content} [TrackingRef: \${this.trackerId}]\`;
  }
}

// ─── STRATEGY PATTERN ────────────────────────────────────────────────────────
export interface RoutingStrategy {
  route(notification: SendableNotification): ChannelType;
}

export class CostEffectiveRouting implements RoutingStrategy {
  public route(n: SendableNotification): ChannelType {
    if (n.priority === Priority.URGENT) return ChannelType.SMS;
    return ChannelType.EMAIL;
  }
}

export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefillTime: number;

  constructor(private readonly capacity: number, private readonly refillRateMs: number) {
    this.tokens = capacity;
    this.lastRefillTime = Date.now();
  }

  public tryAcquire(): boolean {
    this.refill();
    if (this.tokens > 0) {
      this.tokens--;
      return true;
    }
    return false;
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = now - this.lastRefillTime;
    if (elapsed >= this.refillRateMs) {
      const newTokens = Math.floor(elapsed / this.refillRateMs);
      this.tokens = Math.min(this.capacity, this.tokens + newTokens);
      this.lastRefillTime = now;
    }
  }
}

// ─── CHANNELS AND FACTORY ────────────────────────────────────────────────────
export interface NotificationChannel {
  send(notification: SendableNotification): boolean;
}

// ─── ADAPTER PATTERN: THREE VENDOR SDKS WITH INCOMPATIBLE SHAPES ────────────
export class TwilioLikeClient {
  private sequence = 0;
  public createMessage(to: string, body: string): string {
    console.log(\`[Twilio] createMessage to=\${to} body=\${body}\`);
    return \`SM-\${++this.sequence}\`;
  }
}

export class ApnsLikeClient {
  public push(deviceToken: string, payloadJson: string): number {
    console.log(\`[APNs] push token=\${deviceToken} payload=\${payloadJson}\`);
    return 200;
  }
}

export class SmtpLikeClient {
  public send(from: string, to: string, subject: string, html: string): number {
    console.log(\`[SMTP] from=\${from} to=\${to} subject=\${subject} html=\${html}\`);
    return 250;
  }
}

export class TwilioSmsAdapter implements NotificationChannel {
  constructor(private readonly client: TwilioLikeClient) {}
  public send(n: SendableNotification): boolean {
    const sid = this.client.createMessage(n.recipient, n.content);
    return sid.length > 0;
  }
}

export class ApnsPushAdapter implements NotificationChannel {
  constructor(private readonly client: ApnsLikeClient) {}
  public send(n: SendableNotification): boolean {
    const payload = JSON.stringify({ aps: { alert: n.content } });
    return this.client.push(n.recipient, payload) === 200;
  }
}

export class SmtpEmailAdapter implements NotificationChannel {
  constructor(private readonly client: SmtpLikeClient, private readonly fromAddress: string) {}
  public send(n: SendableNotification): boolean {
    return this.client.send(this.fromAddress, n.recipient, "Notification", \`<p>\${n.content}</p>\`) === 250;
  }
}

export class ChannelFactory {
  private static channels: Map<ChannelType, NotificationChannel> = new Map();

  public static register(type: ChannelType, channel: NotificationChannel): void {
    this.channels.set(type, channel);
  }

  public static getChannel(type: ChannelType): NotificationChannel {
    return this.channels.get(type)!;
  }
}

// ─── SERVICE HANDLER ─────────────────────────────────────────────────────────
export class NotificationService {
  private queue: SendableNotification[] = [];
  private idempotencyStore = new Set<string>();
  private deadLetterQueue: SendableNotification[] = [];
  private rateLimiter = new TokenBucketRateLimiter(5, 500);
  private running = true;

  constructor(private readonly routingStrategy: RoutingStrategy) {
    this.startQueueWorker();
  }

  public submitNotification(n: SendableNotification): boolean {
    if (this.idempotencyStore.has(n.id)) {
      console.log(\`[Service] Discarding duplicate ID: \${n.id}\`);
      return false;
    }
    this.idempotencyStore.add(n.id);
    this.queue.push(n);
    this.queue.sort((a, b) => a.priority - b.priority);
    return true;
  }

  public deadLetterCount(): number { return this.deadLetterQueue.length; }

  // Graceful shutdown stops the background worker so the service can be torn down cleanly.
  public shutdown(): void {
    this.running = false;
  }

  private async startQueueWorker(): Promise<void> {
    while (this.running) {
      if (this.queue.length > 0) {
        const n = this.queue[0];
        if (this.rateLimiter.tryAcquire()) {
          this.queue.shift();
          let success = false;
          try {
            const targetChannel = this.routingStrategy.route(n);
            const channel = ChannelFactory.getChannel(targetChannel);
            success = !!channel && channel.send(n);
          } catch (e) {
            console.log(\`[Service] Delivery error for \${n.id}: \${(e as Error).message}\`);
          }
          if (!success) {
            console.log(\`[Service] Dispatch failed for \${n.id}, sending to DLQ\`);
            this.deadLetterQueue.push(n);
            this.idempotencyStore.delete(n.id); // allow a resubmit of a message that was never delivered
          }
        } else {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      } else {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }
}

export function runDriver(): void {
  console.log("=== Notification Service TS Simulation ===");
  // Each adapter wraps one vendor SDK behind the common NotificationChannel interface.
  ChannelFactory.register(ChannelType.SMS, new TwilioSmsAdapter(new TwilioLikeClient()));
  ChannelFactory.register(ChannelType.PUSH, new ApnsPushAdapter(new ApnsLikeClient()));
  ChannelFactory.register(ChannelType.EMAIL, new SmtpEmailAdapter(new SmtpLikeClient(), "noreply@example.com"));
  const service = new NotificationService(new CostEffectiveRouting());

  const n1 = new SimpleNotification("TS-MSG-001", "+18880199", "Authentication OTP is 9081", ChannelType.SMS, Priority.URGENT);
  const n2 = new SimpleNotification("TS-MSG-002", "bob@example.com", "Password changed successfully.", ChannelType.EMAIL, Priority.HIGH);

  const trackingEnriched = new TrackingNotificationDecorator(
    new EncryptedNotificationDecorator(n2), "TRACK-TS-888"
  );

  service.submitNotification(n1);
  service.submitNotification(trackingEnriched);
  service.submitNotification(n1); // Duplicate test

  // Let the worker drain the queue, then stop it so the process exits cleanly.
  setTimeout(() => service.shutdown(), 300);

  // A routing failure goes to the DLQ without killing the worker, and the id is cleared for a resubmit.
  const flaky = new NotificationService({ route: () => { throw new Error("no route"); } });
  const bad = new SimpleNotification("TS-MSG-BAD", "+18880100", "Will fail", ChannelType.SMS, Priority.NORMAL);
  flaky.submitNotification(bad);
  setTimeout(() => {
    console.log("Resubmit after DLQ accepted: " + flaky.submitNotification(bad));
    setTimeout(() => {
      console.log("Worker alive, DLQ size: " + flaky.deadLetterCount());
      flaky.shutdown();
    }, 300);
  }, 300);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import base64
import json
import time
import threading
from enum import IntEnum

class ChannelType(IntEnum):
    SMS = 0
    EMAIL = 1
    PUSH = 2

class Priority(IntEnum):
    URGENT = 0
    HIGH = 1
    NORMAL = 2

class SendableNotification:
    def get_id(self) -> str: pass
    def get_recipient(self) -> str: pass
    def get_content(self) -> str: pass
    def get_channel(self) -> ChannelType: pass
    def get_priority(self) -> Priority: pass

class SimpleNotification(SendableNotification):
    def __init__(self, msg_id: str, recipient: str, content: str, channel: ChannelType, priority: Priority):
        self.id = msg_id
        self.recipient = recipient
        self.content = content
        self.channel = channel
        self.priority = priority

    def get_id(self) -> str: return self.id
    def get_recipient(self) -> str: return self.recipient
    def get_content(self) -> str: return self.content
    def get_channel(self) -> ChannelType: return self.channel
    def get_priority(self) -> Priority: return self.priority

# ─── DECORATOR PATTERN ────────────────────────────────────────────────────────
class NotificationDecorator(SendableNotification):
    def __init__(self, decorated: SendableNotification):
        self.decorated = decorated
    def get_id(self) -> str: return self.decorated.get_id()
    def get_recipient(self) -> str: return self.decorated.get_recipient()
    def get_content(self) -> str: return self.decorated.get_content()
    def get_channel(self) -> ChannelType: return self.decorated.get_channel()
    def get_priority(self) -> Priority: return self.decorated.get_priority()

class EncryptedNotificationDecorator(NotificationDecorator):
    def get_content(self) -> str:
        raw = self.decorated.get_content().encode("utf-8")
        return "[ENCRYPTED] " + base64.b64encode(raw).decode("utf-8")

class TrackingNotificationDecorator(NotificationDecorator):
    def __init__(self, decorated: SendableNotification, tracker_id: str):
        super().__init__(decorated)
        self.tracker_id = tracker_id
    def get_content(self) -> str:
        return f"{self.decorated.get_content()} [TrackingRef: {self.tracker_id}]"

# ─── STRATEGY PATTERN ─────────────────────────────────────────────────────────
class RoutingStrategy:
    def route(self, notification: SendableNotification) -> ChannelType: pass

class CostEffectiveRouting(RoutingStrategy):
    def route(self, n: SendableNotification) -> ChannelType:
        if n.get_priority() == Priority.URGENT:
            return ChannelType.SMS
        return ChannelType.EMAIL

# ─── RATE LIMITER ─────────────────────────────────────────────────────────────
class TokenBucketRateLimiter:
    def __init__(self, capacity: int, refill_rate_sec: float):
        self.capacity = capacity
        self.refill_rate_sec = refill_rate_sec
        self.tokens = capacity
        self.last_refill = time.time()
        self._lock = threading.Lock()

    def try_acquire(self) -> bool:
        with self._lock:
            self._refill()
            if self.tokens > 0:
                self.tokens -= 1
                return True
            return False

    def _refill(self):
        now = time.time()
        elapsed = now - self.last_refill
        if elapsed >= self.refill_rate_sec:
            new_tokens = int(elapsed / self.refill_rate_sec)
            self.tokens = min(self.capacity, self.tokens + new_tokens)
            self.last_refill = now

# ─── CHANNELS AND FACTORY ─────────────────────────────────────────────────────
class NotificationChannel:
    def send(self, n: SendableNotification) -> bool: pass

# ─── ADAPTER PATTERN: THREE VENDOR SDKS WITH INCOMPATIBLE SHAPES ─────────────
class TwilioLikeClient:
    def __init__(self):
        self._sequence = 0

    def create_message(self, to: str, body: str) -> str:
        print(f"[Twilio] create_message to={to} body={body}")
        self._sequence += 1
        return f"SM-{self._sequence}"

class ApnsLikeClient:
    def push(self, device_token: str, payload_json: str) -> int:
        print(f"[APNs] push token={device_token} payload={payload_json}")
        return 200

class SmtpLikeClient:
    def send(self, from_addr: str, to: str, subject: str, html: str) -> int:
        print(f"[SMTP] from={from_addr} to={to} subject={subject} html={html}")
        return 250

class TwilioSmsAdapter(NotificationChannel):
    def __init__(self, client: TwilioLikeClient):
        self.client = client

    def send(self, n: SendableNotification) -> bool:
        sid = self.client.create_message(n.get_recipient(), n.get_content())
        return bool(sid)

class ApnsPushAdapter(NotificationChannel):
    def __init__(self, client: ApnsLikeClient):
        self.client = client

    def send(self, n: SendableNotification) -> bool:
        payload = json.dumps({"aps": {"alert": n.get_content()}})
        return self.client.push(n.get_recipient(), payload) == 200

class SmtpEmailAdapter(NotificationChannel):
    def __init__(self, client: SmtpLikeClient, from_address: str):
        self.client = client
        self.from_address = from_address

    def send(self, n: SendableNotification) -> bool:
        return self.client.send(self.from_address, n.get_recipient(), "Notification", f"<p>{n.get_content()}</p>") == 250

class ChannelFactory:
    _channels = {}

    @classmethod
    def register(cls, channel_type: ChannelType, channel: NotificationChannel) -> None:
        cls._channels[channel_type] = channel

    @classmethod
    def get_channel(cls, channel_type: ChannelType) -> NotificationChannel:
        return cls._channels[channel_type]

# ─── SERVICE IMPLEMENTATION ───────────────────────────────────────────────────
class NotificationService:
    def __init__(self, routing_strategy: RoutingStrategy):
        self.routing_strategy = routing_strategy
        self.queue = []
        self.idempotency_store = set()
        self.dlq = []
        self.rate_limiter = TokenBucketRateLimiter(5, 0.5)
        self._lock = threading.Lock()
        self.running = True
        self.worker = threading.Thread(target=self._process_queue, daemon=True)
        self.worker.start()

    def submit_notification(self, n: SendableNotification) -> bool:
        with self._lock:
            if n.get_id() in self.idempotency_store:
                print(f"[Service] Discarding duplicate ID: {n.get_id()}")
                return False
            self.idempotency_store.add(n.get_id())
            self.queue.append(n)
            self.queue.sort(key=lambda x: x.get_priority().value)
            return True

    def _process_queue(self):
        while self.running:
            n = None
            with self._lock:
                if self.queue:
                    if self.rate_limiter.try_acquire():
                        n = self.queue.pop(0)
            if n:
                success = False
                try:
                    target_channel = self.routing_strategy.route(n)
                    channel = ChannelFactory.get_channel(target_channel)
                    success = channel.send(n)
                except Exception as e:
                    print(f"[Service] Delivery error for {n.get_id()}: {e}")
                if not success:
                    print(f"[Service] Delivery failed for {n.get_id()}. Sending to DLQ.")
                    with self._lock:
                        self.dlq.append(n)
                        self.idempotency_store.discard(n.get_id())  # allow a resubmit of a message that was never delivered
            else:
                time.sleep(0.05)

    def dead_letter_count(self) -> int:
        with self._lock:
            return len(self.dlq)

    def shutdown(self):
        self.running = False

class FlakyRouting(RoutingStrategy):
    def route(self, n: SendableNotification) -> ChannelType:
        raise RuntimeError("no route")

if __name__ == "__main__":
    # Each adapter wraps one vendor SDK behind the common NotificationChannel interface.
    ChannelFactory.register(ChannelType.SMS, TwilioSmsAdapter(TwilioLikeClient()))
    ChannelFactory.register(ChannelType.PUSH, ApnsPushAdapter(ApnsLikeClient()))
    ChannelFactory.register(ChannelType.EMAIL, SmtpEmailAdapter(SmtpLikeClient(), "noreply@example.com"))
    service = NotificationService(CostEffectiveRouting())
    n1 = SimpleNotification("PY-MSG-001", "+14440199", "Live code check OTP: 1982", ChannelType.SMS, Priority.URGENT)
    n2 = SimpleNotification("PY-MSG-002", "charlie@example.com", "Server alarm alert", ChannelType.EMAIL, Priority.HIGH)
    
    enriched = TrackingNotificationDecorator(EncryptedNotificationDecorator(n2), "TRACK-PY-777")
    
    service.submit_notification(n1)
    service.submit_notification(enriched)
    time.sleep(1)
    service.shutdown()

    # A routing failure goes to the DLQ without killing the worker, and the id is cleared for a resubmit.
    flaky = NotificationService(FlakyRouting())
    bad = SimpleNotification("PY-MSG-BAD", "+14440100", "Will fail", ChannelType.SMS, Priority.NORMAL)
    flaky.submit_notification(bad)
    time.sleep(0.3)
    print(f"Resubmit after DLQ accepted: {flaky.submit_notification(bad)}")
    time.sleep(0.3)
    print(f"Worker alive, DLQ size: {flaky.dead_letter_count()}")
    flaky.shutdown()
`;

export const content: ProblemContent = {
  slug: "18-notification-service",
  quickCard: {
    kind: "lld",
    entities: [
      "NotificationService",
      "SendableNotification",
      "NotificationDecorator",
      "RoutingStrategy",
      "ChannelFactory",
      "NotificationChannel",
      "TwilioSmsAdapter",
      "TokenBucketRateLimiter",
    ],
    patterns: [
      { pattern: "Decorator", where: "`EncryptedNotificationDecorator` and `TrackingNotificationDecorator` wrap a `SendableNotification` and stack in any order." },
      { pattern: "Strategy", where: "`RoutingStrategy` picks the channel, for example `CostEffectiveRouting` or `PushPreferredRouting`." },
      { pattern: "Adapter", where: "`TwilioSmsAdapter`, `ApnsPushAdapter` and `SmtpEmailAdapter` wrap three differently shaped vendor clients behind `send(n)`." },
      { pattern: "Factory", where: "`ChannelFactory` maps a `ChannelType` to the registered adapter for that channel." },
    ],
    keyIdea: "The token bucket refills lazily from the clock on each acquire, so there is no timer thread. An empty bucket re-queues the message instead of dropping it, which keeps dispatch rate-safe and lossless.",
    hazard: "Duplicate sends and over-spent tokens under concurrent workers. `idempotencyStore.add(id)` on a `ConcurrentHashMap.newKeySet()` rejects repeats, and `tryAcquire()` is `synchronized`, so refill and decrement are atomic.",
    extensions: [
      "Retry failed sends with backoff and a max attempt count before parking on the dead-letter queue.",
      "A per-channel `TokenBucketRateLimiter`, so SMS and Email gateways throttle independently.",
      "Add a Slack or WhatsApp channel as one more adapter over its SDK plus one `ChannelFactory.register` call.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a WhatsApp channel. What do you add and what stays untouched?",
        answer: "Add WHATSAPP to ChannelType, write a WhatsAppAdapter that implements NotificationChannel and wraps the vendor client, and call ChannelFactory.register once at startup. NotificationService, TokenBucketRateLimiter and the decorators stay as they are, and a routing strategy only changes if it should pick the new channel. The failure mode is forgetting the register call, because ChannelFactory.getChannel then returns null, and processQueue treats that as a failed delivery and parks the message on the dead letter queue.",
        level: "senior",
      },
      {
        question: "What happens to a worker thread when a vendor client throws or a channel is missing, and what is still imperfect?",
        answer: "processQueue wraps the routing, the ChannelFactory lookup and channel.send in a try catch for RuntimeException, and checks for a null channel. Either problem counts as a failed delivery, so the message goes to deadLetterQueue and the worker keeps polling. Before that fix the exception escaped the loop and ended the worker. The remaining gap is that a retryable vendor timeout and a permanent error land in the same queue.",
        level: "senior",
      },
      {
        question: "Why does the order of EncryptedNotificationDecorator and TrackingNotificationDecorator matter?",
        answer: "Each decorator overrides getContent and wraps the one inside it. In the driver, Tracking wraps Encrypted, so the output is the encrypted text followed by the plain TrackingRef, which stays readable by the vendor. Reversing the order would encrypt the tracking reference too. Because all other getters delegate to the wrapped object, the id, recipient and priority never change, so idempotency and queue ordering are unaffected.",
        level: "senior",
      },
      {
        question: "How do you test the rate limiter and the retry on an empty bucket deterministically?",
        answer: "TokenBucketRateLimiter reads System.currentTimeMillis in its constructor and in refill, so inject a clock supplier and advance it by hand. Assert that five tryAcquire calls pass, the sixth fails, and one more passes after 500 ms. For the service, register a fake NotificationChannel in ChannelFactory that counts calls and records order. Note that ChannelFactory is static, so each test must register again and clear state.",
        level: "senior",
      },
      {
        question: "A send fails and goes to the dead letter queue. Can the caller resubmit it?",
        answer: "Yes. submitNotification calls idempotencyStore.add on the id before delivery, and processQueue now removes that id when the message lands on deadLetterQueue, so a resubmit is accepted. The cost is that a duplicate submitted while the first copy is still on the dead letter queue is also accepted. A state per id such as QUEUED, SENT or FAILED would reject QUEUED and SENT only. Successful ids are never removed, so the set grows without bound and needs a TTL.",
        level: "staff",
      },
      {
        question: "Does the rate limiter treat priorities fairly when the bucket is empty?",
        answer: "No. A worker that fails tryAcquire offers the notification back into the PriorityBlockingQueue, sleeps 100 ms and loops. The message keeps its priority, so an URGENT item is retried first, which is good. But the limiter is one global bucket, so a flood of NORMAL emails can use every token and delay an OTP SMS. Use a per channel bucket, or reserve tokens for URGENT, as the cost is more configuration.",
        level: "staff",
      },
      {
        question: "The service moves to many instances. Which in-memory pieces break?",
        answer: "Three pieces are local. The idempotencyStore would let the same id through on each instance, so use a shared set with an atomic add, such as Redis SETNX with a TTL. The PriorityBlockingQueue loses messages on a crash, so use a durable broker. The TokenBucketRateLimiter would allow N times the vendor limit, so it needs a shared counter. All of this is behind existing seams, so the adapters stay the same.",
        level: "staff",
      },
    ],
  },
  title: "Notification Service",
  order: 18,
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
              <li><strong>Multi-Channel Dynamic Routing</strong>: Route notifications dynamically via SMS, Email, and Push based on cost or speed strategies.</li>
              <li><strong>Highly Granular Priority Blocking queues</strong>: Implement urgent, high, and normal priority levels inside active queues.</li>
              <li><strong>Pluggable Message Enrichment (Decorator Pattern)</strong>: Enrich notifications dynamically with features like tracking tokens, base64 encryption, or metadata signatures without changing the core structures.</li>
              <li><strong>Gateway Rate Limiting</strong>: Refill and throttle outbound dispatching to match target SMS/Email API rate capacities.</li>
              <li><strong>Deduplication Filtering</strong>: Safe idempotency check to avoid repeat deliveries of the same messages.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Network Mail Transport Socket</strong>: The vendor clients are small stand-ins that print instead of opening sockets, so real SMTP, Twilio API, or APNS configuration is out of scope.</li>
              <li><strong>No Dynamic Content Layout Templates</strong>: All template processing, localization, and rich formats reside out-of-scope.</li>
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
          <p>The service is the hub: it buffers notifications in a priority queue, throttles them through a token-bucket limiter, picks a channel through a routing strategy, and resolves the concrete sender through a factory. Each sender is an adapter that wraps one vendor SDK client. Message content is built up through a decorator chain, and every channel, strategy, and notification type sits behind an interface. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Notification Service  ·  UML Class Diagram
============================================================================================================

                                       ┌───────────────────────────────────────────────────────┐
                                       │                  NotificationService                  │
                                       ├───────────────────────────────────────────────────────┤
                                       │ - queue: PriorityBlockingQueue<SendableNotification>  │
                                       │ - idempotencyStore: Set<String>                       │
                                       │ - deadLetterQueue: List<SendableNotification>         │
                                       │ - rateLimiter: TokenBucketRateLimiter                 │
                                       │ - routingStrategy: RoutingStrategy                    │
                                       │ - running: boolean                                    │
                                       ├───────────────────────────────────────────────────────┤
                                       │ + submitNotification(n): boolean                      │
                                       │ - processQueue(): void  «worker»                      │
                                       │ + shutdown(): void                                    │
                                       └───────────────────────────┬───────────────────────────┘
                                                                   │
                      ┌────────────────────────────────────────────┼──────────────────────────────────────────────────┐
                      │ throttles                                  │ routes-via                                       │ resolves
                      ▼                                            ▼                                                  ▼
  ┌───────────────────────────────────────┐          ┌──────────────────────────┐          ┌────────────────────────────────────────────────────┐
  │        TokenBucketRateLimiter         │          │       «interface»        │          │                   ChannelFactory                   │
  ├───────────────────────────────────────┤          │     RoutingStrategy      │          ├────────────────────────────────────────────────────┤
  │ - capacity, tokens: int               │          ├──────────────────────────┤          │ - channels: Map<ChannelType, NotificationChannel>  │
  │ - refillRateMs, lastRefillTime: long  │          │ + route(n): ChannelType  │          ├────────────────────────────────────────────────────┤
  ├───────────────────────────────────────┤          └───────────△──────────────┘          │ + getChannel(type): NotificationChannel            │
  │ + tryAcquire(): boolean  «sync»       │                      ┊                         └──────────────────────────┬─────────────────────────┘
  │ - refill(): void  «AHA lazy clock»    │                      ┊                                                    │
  └───────────────────────────────────────┘                      ┊ implements                                         │
                                                      ┌──────────┴────────────────┐                                   │
                                                      ┊                           ┊                                   │
                                    ┌─────────────────┴─────────┐    ┌────────────┴──────────────┐                    │
                                    │   CostEffectiveRouting    │    │   PushPreferredRouting    │                    │
                                    ├───────────────────────────┤    ├───────────────────────────┤                    │
                                    │ + route(..): ChannelType  │    │ + route(..): ChannelType  │                    │
                                    └───────────────────────────┘    └───────────────────────────┘                    │
                                                                                                                      │ creates
                                                                                                                      ▼
                                                                                                           ┌─────────────────────┐
                                                                                                           │     «interface»     │
                                                                                                           │ NotificationChannel │
                                                                                                           ├─────────────────────┤
                                                                                                           │ + send(n): boolean  │
                                                                                                           └──────────△──────────┘
                                                                                                                      ┊
                                                                                                           implements ┊
                                                                                                                      ┊
                                                                                                                      ┼───────────────────────┬────────────────┐
                                                                                                                      ┊                       ┊                ┊
                                                                                                          ┌───────────┴──────────┐   ┌────────┴─────────┐   ┌──┴───────────────┐
                                                                                                          │   TwilioSmsAdapter   │   │ SmtpEmailAdapter │   │ ApnsPushAdapter  │
                                                                                                          ├──────────────────────┤   ├──────────────────┤   ├──────────────────┤
                                                                                                          │ - client             │   │ - client         │   │ - client         │
                                                                                                          │                      │   │ - fromAddress    │   │                  │
                                                                                                          └───────────┬──────────┘   └────────┬─────────┘   └────────┬─────────┘
                                                                                                                      │ adapts                │ adapts               │ adapts
                                                                                                                      ▼                       ▼                      ▼
                                                                                                          ┌──────────────────────┐   ┌──────────────────┐   ┌──────────────────┐
                                                                                                          │   TwilioLikeClient   │   │  SmtpLikeClient  │   │  ApnsLikeClient  │
                                                                                                          ├──────────────────────┤   ├──────────────────┤   ├──────────────────┤
                                                                                                          │ + createMessage      │   │ + send(from, to, │   │ + push(token,    │
                                                                                                          │   (to, body): String │   │   subject, html) │   │   payloadJson)   │
                                                                                                          └──────────────────────┘   └──────────────────┘   └──────────────────┘

  ── SendableNotification hierarchy (Decorator) ────────────────────────────────────────────

              ┌─────────────────────────────────────────────┐
              │                 «interface»                 │
              │            SendableNotification             │
              ├─────────────────────────────────────────────┤
              │ + getId / getRecipient / getContent(): ...  │
              │ + getChannel(): ChannelType                 │
              │ + getPriority(): Priority                   │
              └──────────────────────△──────────────────────┘
                          implements ┊
                ┌────────────────────┴─────────────────────┐
                ┊                                          ┊
  ┌─────────────┴─────────────┐          ┌─────────────────┴──────────────────┐
  │    SimpleNotification     │          │             «abstract»             │
  ├───────────────────────────┤          │       NotificationDecorator        │
  │ - id, recipient, content  │          ├────────────────────────────────────┤
  │ - channel, priority       │          │ # decorated: SendableNotification  │
  └───────────────────────────┘          ├────────────────────────────────────┤
                                         │ + getContent(): String             │
                                         └─────────────────△──────────────────┘
                                                           │ extends (wraps) -> stackable
                                        ┌──────────────────┴───────────────────┐
                                        │                                      │
                        ┌───────────────┴────────────────┐     ┌───────────────┴───────────────┐
                        │ EncryptedNotificationDecorator │     │ TrackingNotificationDecorator │
                        ├────────────────────────────────┤     ├───────────────────────────────┤
                        │ + getContent(): String         │     │ - trackerId: String           │
                        └────────────────────────────────┘     ├───────────────────────────────┤
                                                               │ + getContent(): String        │
                                                               └───────────────────────────────┘


  AHA: token bucket refills lazily from the clock on each acquire (no timer thread).
  Empty bucket -> message is re-queued, never dropped: rate-safe AND lossless.

  Legend:   ◆── owns    ──▶ uses/creates    △── implements/extends    ·· wraps (decorator)
`} />
          <ul>
            <li><strong>Decorator enrichment</strong>: <code>NotificationDecorator</code> wraps any <code>SendableNotification</code>, so encryption and tracking stack in any order without new subclasses.</li>
            <li><strong>Adapter-wrapped vendor SDKs</strong>: <code>TwilioSmsAdapter</code>, <code>ApnsPushAdapter</code> and <code>SmtpEmailAdapter</code> implement <code>NotificationChannel</code> and hide the three differently shaped vendor clients behind one <code>send(n)</code>.</li>
            <li><strong>Factory-resolved channels</strong>: <code>ChannelFactory</code> maps a <code>ChannelType</code> to a registered adapter, so a new channel is one <code>register</code> call away.</li>
            <li><strong>Pluggable routing and throttling</strong>: <code>RoutingStrategy</code> chooses the channel and <code>TokenBucketRateLimiter</code> enforces gateway limits, both independent of the service loop.</li>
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
            <li><strong>Simple Factory (Channel Registry)</strong>:
              <code>ChannelFactory.getChannel(type)</code> looks a channel up in a map keyed by <code>ChannelType</code>. It is a registry of shared instances and not the Factory Method pattern, because no creator subclass decides which class to build. The design follows the <Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open Closed Principle (OCP)</Link>, since adding a channel such as Slack or WhatsApp takes one new adapter class and one <code>register</code> call while the sending loop stays unchanged.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/adapter" className="content-internal-link">Adapter Pattern</Link> (Vendor SDKs)</strong>:
              The three vendor clients have deliberately incompatible shapes, namely <code>TwilioLikeClient.createMessage(to, body)</code>, <code>ApnsLikeClient.push(deviceToken, payloadJson)</code> and <code>SmtpLikeClient.send(from, to, subject, html)</code>. <code>TwilioSmsAdapter</code>, <code>ApnsPushAdapter</code> and <code>SmtpEmailAdapter</code> each implement <code>NotificationChannel</code>, convert the notification into the arguments their vendor expects, and turn the vendor return value (a message id, HTTP status 200 or SMTP code 250) into the boolean the service understands. The service never sees a vendor type, and swapping a vendor means writing one new adapter.
            </li>
            <li><strong>Decorator Pattern (Message Enrichment)</strong>:
              Enables adding behaviors (like payload encryption or delivery tracking) to notifications dynamically at runtime without subclassing the concrete classes.
            </li>
            <li><strong>Strategy Pattern (Channel Routing)</strong>:
              Encapsulates the decision engine of which channel to target (e.g. prioritize speed by selecting Push, or cost-minimization by using Email) into pluggable classes.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>NotificationChannel</code> only delivers a message over its own transport. <code>NotificationService</code> manages deduplication, priority ordering, rate limiting, and queueing flows.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Token-Bucket Throttling & Priority Dispatch",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two algorithms carry this design: a token-bucket rate limiter that smooths bursts into a gateway-safe stream, and a priority-ordered dispatch loop that keeps urgent messages ahead of routine ones.</p>
          <h3>Lazy Token Refill</h3>
          <p>Rather than running a background timer, the bucket refills lazily. On each acquire it computes how much time has passed and adds the proportional number of tokens, capped at capacity. The aha moment is that elapsed-time arithmetic replaces a scheduler entirely: the bucket is correct even if it is idle for minutes and then hit by a burst, because the refill is derived from the clock, not from ticks.</p>
          <h3>Priority Dispatch with Back-Pressure</h3>
          <ol>
            <li>Submissions are deduplicated by id, then ordered in a priority queue so URGENT drains before NORMAL.</li>
            <li>A worker peeks the head and tries to acquire a token. If the bucket is empty it backs off briefly and retries, leaving the message queued.</li>
            <li>On success it routes, resolves the channel adapter, and sends through it. A failed send is parked on a dead-letter queue rather than lost.</li>
          </ol>
          <p>Re-queueing on an empty bucket rather than dropping is the subtlety that keeps the system both rate-safe and lossless under load.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Alert Processing Sequence</h3>
          <ol>
            <li>Caller submits notification: <code>submitNotification(notification)</code>.</li>
            <li>Verify deduplication ID standing. If duplicate, discard.</li>
            <li>Push the enriched, decorated notification onto the thread-safe Priority Queue.</li>
            <li>Dedicated worker threads pick up entries:
              <ol type="a">
                <li>Check gateway Rate Limiter. If exhausted, push notification back to queue with transient delay.</li>
                <li>Evaluate <code>RoutingStrategy</code> to pick target channel.</li>
                <li>Acquire the registered channel adapter using <code>ChannelFactory</code>.</li>
                <li>Deliver the message through the adapter, which calls its vendor client. If the adapter returns false, throws, or the channel is missing, log, append to the Dead Letter Queue (DLQ) and remove the id from the idempotency store so a resubmit is accepted.</li>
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
            When processing high volumes of notifications from concurrent application threads, the scheduler can suffer race conditions:
          </p>
          <ul>
            <li><strong>Thread-Safe Priority Queues</strong>: Manage operations in a thread-safe <code>PriorityBlockingQueue</code>. Workers <code>poll</code> it with a timeout, as described on the <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer and Blocking Queue</Link> page, and the queue is unbounded.</li>
            <li><strong>Fixed Worker Pool</strong>: <code>Executors.newFixedThreadPool(2)</code> runs two <code>processQueue</code> loops, following the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>. A volatile <code>running</code> flag plus the timed poll lets each worker notice shutdown quickly.</li>
            <li><strong>Concurrent Deduplication Stores</strong>: Store transaction IDs inside safe concurrency structures (<code>ConcurrentHashMap.newKeySet()</code>) to verify deduplication.</li>
            <li><strong>Thread-Safe Limiting</strong>: Coordinate token refills inside synchronized rate-limiting procedures.</li>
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
          <p>Thread-safe priority messaging blueprints with vendor adapters, decorators, routing, and rate limiting in Java, TypeScript, and Python.</p>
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
          <p>A notification service combines a message pipeline, rate limiting, and pluggable channels, so it sits at the crossroads of several other infrastructure designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> is the standalone token-bucket component reused here to protect gateways.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/11-pub-sub" className="content-internal-link">Publisher-Subscriber System</Link> shares the queue-and-worker delivery backbone at larger scale.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> uses the same pluggable-sink idea that channels model here.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/adapter" className="content-internal-link">Adapter</Link> wraps each vendor SDK behind the common channel interface.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> resolves a channel type to its registered adapter.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/decorator" className="content-internal-link">Decorator</Link> enriches message content without subclassing.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes channel routing a swappable policy.</li>
          </ul>
        </div>
      ),
    },
  ],
};
