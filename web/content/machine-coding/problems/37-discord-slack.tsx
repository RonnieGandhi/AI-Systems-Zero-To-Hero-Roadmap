import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Discord / Slack (Messaging)";
export const summary = "Design a team messaging platform supporting workspaces, channels, direct messages, real-time message delivery, read receipts, and online presence.";
export const category = "Messaging";
export const difficulty = 4;
export const keyFocus = "Session Management, Pub-Sub";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum UserPresence {
    ONLINE, AWAY, DND, OFFLINE
}

class User {
    private final String userId;
    private final String username;

    public User(String userId, String username) {
        this.userId = userId;
        this.username = username;
    }

    public String getUserId() { return userId; }
    public String getUsername() { return username; }
}

class Message {
    private final String id;
    private final String senderId;
    private final String channelId;
    private final String content;
    private final long timestamp;

    public Message(String id, String senderId, String channelId, String content) {
        this.id = id;
        this.senderId = senderId;
        this.channelId = channelId;
        this.content = content;
        this.timestamp = System.currentTimeMillis();
    }

    public String getId() { return id; }
    public String getSenderId() { return senderId; }
    public String getChannelId() { return channelId; }
    public String getContent() { return content; }
    public long getTimestamp() { return timestamp; }
}

interface MessageSubscriber {
    void onMessage(Message msg);
    String getUserId();
}

class UserSession implements MessageSubscriber {
    private final String sessionId;
    private final String userId;

    public UserSession(String sessionId, String userId) {
        this.sessionId = sessionId;
        this.userId = userId;
    }

    @Override
    public void onMessage(Message msg) {
        System.out.println("[Session " + sessionId + " | User " + userId + "] Received Live Message in Channel " 
                           + msg.getChannelId() + " from " + msg.getSenderId() + ": " + msg.getContent());
    }

    @Override
    public String getUserId() { return userId; }
}

class Channel {
    private final String channelId;
    private final String name;
    private final List<Message> history = new CopyOnWriteArrayList<>();
    private final Set<MessageSubscriber> activeSubscribers = ConcurrentHashMap.newKeySet();

    public Channel(String channelId, String name) {
        this.channelId = channelId;
        this.name = name;
    }

    public String getChannelId() { return channelId; }
    public String getName() { return name; }

    public void subscribe(MessageSubscriber sub) {
        activeSubscribers.add(sub);
    }

    public void unsubscribe(MessageSubscriber sub) {
        activeSubscribers.remove(sub);
    }

    public void publish(Message msg) {
        history.add(msg);
        for (MessageSubscriber sub : activeSubscribers) {
            sub.onMessage(msg);
        }
    }

    public List<Message> getHistory() { return new ArrayList<>(history); }
}

class Workspace {
    private final String id;
    private final String name;
    private final Map<String, Channel> channels = new ConcurrentHashMap<>();
    private final Set<String> members = ConcurrentHashMap.newKeySet();

    public Workspace(String id, String name) {
        this.id = id;
        this.name = name;
    }

    public String getId() { return id; }
    public void addChannel(Channel ch) { channels.put(ch.getChannelId(), ch); }
    public Channel getChannel(String chId) { return channels.get(chId); }
    public Map<String, Channel> getChannels() { return channels; }
    public void addMember(String userId) { members.add(userId); }
    public boolean hasMember(String userId) { return members.contains(userId); }
}

class PresenceManager {
    private final Map<String, UserPresence> presenceMap = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> presenceWatchers = new ConcurrentHashMap<>();

    public void setPresence(String userId, UserPresence presence) {
        presenceMap.put(userId, presence);
        System.out.println("Presence alert: User " + userId + " is now " + presence);
        Set<String> watchers = presenceWatchers.get(userId);
        if (watchers != null) {
            for (String watcher : watchers) {
                System.out.println("-> Notified " + watcher + " about User " + userId + "'s presence status: " + presence);
            }
        }
    }

    public UserPresence getPresence(String userId) {
        return presenceMap.getOrDefault(userId, UserPresence.OFFLINE);
    }

    public void watchPresence(String watcherUserId, String targetUserId) {
        presenceWatchers.computeIfAbsent(targetUserId, k -> ConcurrentHashMap.newKeySet()).add(watcherUserId);
    }
}

class ReadReceiptTracker {
    // Map of UserID -> (ChannelID -> LastReadMessageID)
    private final Map<String, Map<String, String>> readReceipts = new ConcurrentHashMap<>();

    public void markAsRead(String userId, String channelId, String messageId) {
        readReceipts.computeIfAbsent(userId, k -> new ConcurrentHashMap<>()).put(channelId, messageId);
        System.out.println("User " + userId + " read up to message: " + messageId + " in channel " + channelId);
    }

    public String getLastReadMessage(String userId, String channelId) {
        Map<String, String> userReceipts = readReceipts.get(userId);
        return userReceipts != null ? userReceipts.get(channelId) : null;
    }
}

class MessagingService {
    private final Map<String, Workspace> workspaceRegistry = new ConcurrentHashMap<>();
    private final Map<String, UserSession> activeSessions = new ConcurrentHashMap<>();
    private final PresenceManager presenceManager = new PresenceManager();
    private final ReadReceiptTracker readReceiptTracker = new ReadReceiptTracker();

    public void registerWorkspace(Workspace ws) {
        workspaceRegistry.put(ws.getId(), ws);
    }

    public Workspace getWorkspace(String wsId) { return workspaceRegistry.get(wsId); }

    public void userLogin(String userId, String sessionId) {
        UserSession session = new UserSession(sessionId, userId);
        UserSession previous = activeSessions.put(userId, session);
        // A second login replaces the old session, so the old one must stop receiving messages
        if (previous != null) unsubscribeEverywhere(previous);
        presenceManager.setPresence(userId, UserPresence.ONLINE);

        // Auto-subscribe to all workspace channels the user belongs to
        for (Workspace ws : workspaceRegistry.values()) {
            if (ws.hasMember(userId)) {
                for (Channel ch : ws.getChannels().values()) {
                    ch.subscribe(session);
                }
            }
        }
    }

    public void userLogout(String userId) {
        UserSession session = activeSessions.remove(userId);
        presenceManager.setPresence(userId, UserPresence.OFFLINE);
        if (session != null) unsubscribeEverywhere(session);
    }

    private void unsubscribeEverywhere(UserSession session) {
        for (Workspace ws : workspaceRegistry.values()) {
            for (Channel ch : ws.getChannels().values()) {
                ch.unsubscribe(session);
            }
        }
    }

    public void postMessage(String wsId, String chId, String senderId, String text) {
        Workspace ws = getWorkspace(wsId);
        if (ws == null || !ws.hasMember(senderId)) {
            System.out.println("Sender " + senderId + " is not a member of Workspace " + wsId);
            return;
        }

        Channel channel = ws.getChannel(chId);
        if (channel == null) {
            System.out.println("Channel " + chId + " does not exist in workspace.");
            return;
        }

        String msgId = UUID.randomUUID().toString().substring(0, 8);
        Message message = new Message(msgId, senderId, chId, text);
        channel.publish(message);

        // Auto-mark as read for sender
        readReceiptTracker.markAsRead(senderId, chId, msgId);
    }

    public PresenceManager getPresenceManager() { return presenceManager; }
    public ReadReceiptTracker getReadReceiptTracker() { return readReceiptTracker; }
}

public class Main {
    public static void main(String[] args) {
        MessagingService service = new MessagingService();

        // 1. Create Workspace & Channels
        Workspace ws = new Workspace("W-TECH", "TechCorp");
        Channel devChannel = new Channel("C-DEV", "development");
        Channel randomChannel = new Channel("C-RANDOM", "random");
        ws.addChannel(devChannel);
        ws.addChannel(randomChannel);

        ws.addMember("U-Alice");
        ws.addMember("U-Bob");
        service.registerWorkspace(ws);

        // 2. Setup Presence Monitoring
        service.getPresenceManager().watchPresence("U-Alice", "U-Bob");

        // 3. User Login & Auto Subscriptions
        System.out.println("--- Users logging in ---");
        service.userLogin("U-Alice", "S-ALICE-101");
        service.userLogin("U-Bob", "S-BOB-202");

        // 4. Send Message & Verify Fanout
        System.out.println("\\n--- Sending channel message ---");
        service.postMessage("W-TECH", "C-DEV", "U-Alice", "Hey Bob, did you review the PR?");

        // 5. Check Presence Changes
        System.out.println("\\n--- Simulating status update ---");
        service.getPresenceManager().setPresence("U-Bob", UserPresence.AWAY);

        // 6. User logout and verify unsubscribe
        System.out.println("\\n--- Bob logging out ---");
        service.userLogout("U-Bob");

        System.out.println("\\n--- Alice posting after Bob logged out ---");
        service.postMessage("W-TECH", "C-DEV", "U-Alice", "I'll merge it then!");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum UserPresence {
  ONLINE = "ONLINE",
  AWAY = "AWAY",
  DND = "DND",
  OFFLINE = "OFFLINE"
}

export class Message {
  public readonly timestamp: number;
  constructor(
    public readonly id: string,
    public readonly senderId: string,
    public readonly channelId: string,
    public readonly content: string
  ) {
    this.timestamp = Date.now();
  }
}

export interface MessageSubscriber {
  onMessage(msg: Message): void;
  getUserId(): string;
}

export class UserSession implements MessageSubscriber {
  constructor(
    public readonly sessionId: string,
    public readonly userId: string
  ) {}

  public onMessage(msg: Message): void {
    console.log(\`[Session \${this.sessionId} | User \${this.userId}] Received Live Message in \${msg.channelId} from \${msg.senderId}: \${msg.content}\`);
  }

  public getUserId(): string {
    return this.userId;
  }
}

export class Channel {
  public readonly history: Message[] = [];
  private readonly activeSubscribers = new Set<MessageSubscriber>();

  constructor(
    public readonly channelId: string,
    public readonly name: string
  ) {}

  public subscribe(sub: MessageSubscriber): void {
    this.activeSubscribers.add(sub);
  }

  public unsubscribe(sub: MessageSubscriber): void {
    this.activeSubscribers.delete(sub);
  }

  public publish(msg: Message): void {
    this.history.push(msg);
    this.activeSubscribers.forEach(sub => sub.onMessage(msg));
  }

  public getHistory(): Message[] {
    return [...this.history];
  }
}

export class Workspace {
  public readonly channels = new Map<string, Channel>();
  public readonly members = new Set<string>();

  constructor(
    public readonly id: string,
    public readonly name: string
  ) {}

  public addChannel(ch: Channel): void {
    this.channels.set(ch.channelId, ch);
  }

  public getChannel(chId: string): Channel | undefined {
    return this.channels.get(chId);
  }

  public addMember(userId: string): void {
    this.members.add(userId);
  }

  public hasMember(userId: string): boolean {
    return this.members.has(userId);
  }
}

export class PresenceManager {
  private readonly presenceMap = new Map<string, UserPresence>();
  private readonly presenceWatchers = new Map<string, Set<string>>();

  public setPresence(userId: string, presence: UserPresence): void {
    this.presenceMap.set(userId, presence);
    console.log(\`Presence alert: User \${userId} is now \${presence}\`);
    const watchers = this.presenceWatchers.get(userId);
    if (watchers) {
      watchers.forEach(watcher => {
        console.log(\`-> Notified \${watcher} about User \${userId}'s presence status: \${presence}\`);
      });
    }
  }

  public getPresence(userId: string): UserPresence {
    return this.presenceMap.get(userId) || UserPresence.OFFLINE;
  }

  public watchPresence(watcherUserId: string, targetUserId: string): void {
    if (!this.presenceWatchers.has(targetUserId)) {
      this.presenceWatchers.set(targetUserId, new Set());
    }
    this.presenceWatchers.get(targetUserId)!.add(watcherUserId);
  }
}

export class ReadReceiptTracker {
  private readonly readReceipts = new Map<string, Map<string, string>>();

  public markAsRead(userId: string, channelId: string, messageId: string): void {
    if (!this.readReceipts.has(userId)) {
      this.readReceipts.set(userId, new Map());
    }
    this.readReceipts.get(userId)!.set(channelId, messageId);
    console.log(\`User \${userId} read up to message: \${messageId} in channel \${channelId}\`);
  }

  public getLastReadMessage(userId: string, channelId: string): string | undefined {
    return this.readReceipts.get(userId)?.get(channelId);
  }
}

export class MessagingService {
  private readonly workspaceRegistry = new Map<string, Workspace>();
  private readonly activeSessions = new Map<string, UserSession>();
  public readonly presenceManager = new PresenceManager();
  public readonly readReceiptTracker = new ReadReceiptTracker();

  public registerWorkspace(ws: Workspace): void {
    this.workspaceRegistry.set(ws.id, ws);
  }

  public getWorkspace(wsId: string): Workspace | undefined {
    return this.workspaceRegistry.get(wsId);
  }

  public userLogin(userId: string, sessionId: string): void {
    const session = new UserSession(sessionId, userId);
    const previous = this.activeSessions.get(userId);
    this.activeSessions.set(userId, session);
    // A second login replaces the old session, so the old one must stop receiving messages
    if (previous) this.unsubscribeEverywhere(previous);
    this.presenceManager.setPresence(userId, UserPresence.ONLINE);

    this.workspaceRegistry.forEach(ws => {
      if (ws.hasMember(userId)) {
        ws.channels.forEach(ch => ch.subscribe(session));
      }
    });
  }

  public userLogout(userId: string): void {
    const session = this.activeSessions.get(userId);
    this.activeSessions.delete(userId);
    this.presenceManager.setPresence(userId, UserPresence.OFFLINE);
    if (session) this.unsubscribeEverywhere(session);
  }

  private unsubscribeEverywhere(session: UserSession): void {
    this.workspaceRegistry.forEach(ws => {
      ws.channels.forEach(ch => ch.unsubscribe(session));
    });
  }

  public postMessage(wsId: string, chId: string, senderId: string, text: string): void {
    const ws = this.getWorkspace(wsId);
    if (!ws || !ws.hasMember(senderId)) return;

    const channel = ws.getChannel(chId);
    if (!channel) return;

    const msgId = Math.random().toString(36).substring(2, 10);
    const message = new Message(msgId, senderId, chId, text);
    channel.publish(message);

    this.readReceiptTracker.markAsRead(senderId, chId, msgId);
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const service = new MessagingService();

  const ws = new Workspace("W-TECH", "TechCorp");
  ws.addChannel(new Channel("C-DEV", "development"));
  ws.addChannel(new Channel("C-RANDOM", "random"));
  ws.addMember("U-Alice");
  ws.addMember("U-Bob");
  service.registerWorkspace(ws);

  service.presenceManager.watchPresence("U-Alice", "U-Bob");

  console.log("--- Users logging in ---");
  service.userLogin("U-Alice", "S-ALICE-101");
  service.userLogin("U-Bob", "S-BOB-202");

  console.log("\\n--- Sending channel message ---");
  service.postMessage("W-TECH", "C-DEV", "U-Alice", "Hey Bob, did you review the PR?");

  console.log("\\n--- Simulating status update ---");
  service.presenceManager.setPresence("U-Bob", UserPresence.AWAY);

  console.log("\\n--- Bob logging out ---");
  service.userLogout("U-Bob");

  console.log("\\n--- Alice posting after Bob logged out ---");
  service.postMessage("W-TECH", "C-DEV", "U-Alice", "I'll merge it then!");
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import uuid
import threading
from enum import Enum
from typing import Dict, Set, List, Optional

class UserPresence(Enum):
    ONLINE = 1
    AWAY = 2
    DND = 3
    OFFLINE = 4

class Message:
    def __init__(self, message_id: str, sender_id: str, channel_id: str, content: str):
        self.id = message_id
        self.sender_id = sender_id
        self.channel_id = channel_id
        self.content = content
        self.timestamp = time.time()

class MessageSubscriber:
    def on_message(self, msg: Message):
        pass
    def get_user_id(self) -> str:
        pass

class UserSession(MessageSubscriber):
    def __init__(self, session_id: str, user_id: str):
        self.session_id = session_id
        self.user_id = user_id

    def on_message(self, msg: Message):
        print(f"[Session {self.session_id} | User {self.user_id}] Received Live Message in {msg.channel_id} from {msg.sender_id}: {msg.content}")

    def get_user_id(self) -> str:
        return self.user_id

class Channel:
    def __init__(self, channel_id: str, name: str):
        self.channel_id = channel_id
        self.name = name
        self.history: List[Message] = []
        self.active_subscribers: Set[MessageSubscriber] = set()
        self._lock = threading.Lock()

    def subscribe(self, sub: MessageSubscriber):
        with self._lock:
            self.active_subscribers.add(sub)

    def unsubscribe(self, sub: MessageSubscriber):
        with self._lock:
            self.active_subscribers.discard(sub)

    def publish(self, msg: Message):
        with self._lock:
            self.history.append(msg)
            for sub in list(self.active_subscribers):
                sub.on_message(msg)

    def get_history(self) -> List[Message]:
        with self._lock:
            return list(self.history)

class Workspace:
    def __init__(self, workspace_id: str, name: str):
        self.id = workspace_id
        self.name = name
        self.channels: Dict[str, Channel] = {}
        self.members: Set[str] = set()
        self._lock = threading.Lock()

    def add_channel(self, ch: Channel):
        with self._lock:
            self.channels[ch.channel_id] = ch

    def get_channel(self, ch_id: str) -> Optional[Channel]:
        with self._lock:
            return self.channels.get(ch_id)

    def add_member(self, user_id: str):
        with self._lock:
            self.members.add(user_id)

    def has_member(self, user_id: str) -> bool:
        with self._lock:
            return user_id in self.members

class PresenceManager:
    def __init__(self):
        self.presence_map: Dict[str, UserPresence] = {}
        self.presence_watchers: Dict[str, Set[str]] = {}
        self._lock = threading.Lock()

    def set_presence(self, user_id: str, presence: UserPresence):
        with self._lock:
            self.presence_map[user_id] = presence
            print(f"Presence alert: User {user_id} is now {presence.name}")
            watchers = self.presence_watchers.get(user_id, set())
            for watcher in watchers:
                print(f"-> Notified {watcher} about User {user_id}'s presence status: {presence.name}")

    def get_presence(self, user_id: str) -> UserPresence:
        with self._lock:
            return self.presence_map.get(user_id, UserPresence.OFFLINE)

    def watch_presence(self, watcher_user_id: str, target_user_id: str):
        with self._lock:
            if target_user_id not in self.presence_watchers:
                self.presence_watchers[target_user_id] = set()
            self.presence_watchers[target_user_id].add(watcher_user_id)

class ReadReceiptTracker:
    def __init__(self):
        self.read_receipts: Dict[str, Dict[str, str]] = {}
        self._lock = threading.Lock()

    def mark_as_read(self, user_id: str, channel_id: str, message_id: str):
        with self._lock:
            if user_id not in self.read_receipts:
                self.read_receipts[user_id] = {}
            self.read_receipts[user_id][channel_id] = message_id
            print(f"User {user_id} read up to message: {message_id} in channel {channel_id}")

    def get_last_read_message(self, user_id: str, channel_id: str) -> Optional[str]:
        with self._lock:
            return self.read_receipts.get(user_id, {}).get(channel_id)

class MessagingService:
    def __init__(self):
        self.workspace_registry: Dict[str, Workspace] = {}
        self.active_sessions: Dict[str, UserSession] = {}
        self.presence_manager = PresenceManager()
        self.read_receipt_tracker = ReadReceiptTracker()
        self._lock = threading.Lock()

    def register_workspace(self, ws: Workspace):
        with self._lock:
            self.workspace_registry[ws.id] = ws

    def get_workspace(self, ws_id: str) -> Optional[Workspace]:
        with self._lock:
            return self.workspace_registry.get(ws_id)

    def user_login(self, user_id: str, session_id: str):
        with self._lock:
            session = UserSession(session_id, user_id)
            previous = self.active_sessions.get(user_id)
            self.active_sessions[user_id] = session
            # A second login replaces the old session, so the old one must stop receiving messages
            if previous:
                self._unsubscribe_everywhere(previous)
            self.presence_manager.set_presence(user_id, UserPresence.ONLINE)

            for ws in self.workspace_registry.values():
                if ws.has_member(user_id):
                    for ch in ws.channels.values():
                        ch.subscribe(session)

    def user_logout(self, user_id: str):
        with self._lock:
            session = self.active_sessions.pop(user_id, None)
            self.presence_manager.set_presence(user_id, UserPresence.OFFLINE)
            if session:
                self._unsubscribe_everywhere(session)

    def _unsubscribe_everywhere(self, session: UserSession):
        for ws in self.workspace_registry.values():
            for ch in ws.channels.values():
                ch.unsubscribe(session)

    def post_message(self, ws_id: str, ch_id: str, sender_id: str, text: str):
        ws = self.get_workspace(ws_id)
        if not ws or not ws.has_member(sender_id):
            return

        ch = ws.get_channel(ch_id)
        if not ch:
            return

        msg_id = str(uuid.uuid4())[:8]
        message = Message(msg_id, sender_id, ch_id, text)
        ch.publish(message)
        self.read_receipt_tracker.mark_as_read(sender_id, ch_id, msg_id)
if __name__ == "__main__":
    service = MessagingService()

    # 1. Create Workspace & Channels
    ws = Workspace("W-TECH", "TechCorp")
    dev_channel = Channel("C-DEV", "development")
    random_channel = Channel("C-RANDOM", "random")
    ws.add_channel(dev_channel)
    ws.add_channel(random_channel)

    ws.add_member("U-Alice")
    ws.add_member("U-Bob")
    service.register_workspace(ws)

    # 2. Setup Presence Monitoring
    service.presence_manager.watch_presence("U-Alice", "U-Bob")

    # 3. User Login & Auto Subscriptions
    print("--- Users logging in ---")
    service.user_login("U-Alice", "S-ALICE-101")
    service.user_login("U-Bob", "S-BOB-202")

    # 4. Send Message & Verify Fanout
    print("\\n--- Sending channel message ---")
    service.post_message("W-TECH", "C-DEV", "U-Alice", "Hey Bob, did you review the PR?")

    # 5. Check Presence Changes
    print("\\n--- Simulating status update ---")
    service.presence_manager.set_presence("U-Bob", UserPresence.AWAY)

    # 6. User logout and verify unsubscribe
    print("\\n--- Bob logging out ---")
    service.user_logout("U-Bob")

    print("\\n--- Alice posting after Bob logged out ---")
    service.post_message("W-TECH", "C-DEV", "U-Alice", "I'll merge it then!")
`;

export const content: ProblemContent = {
  slug: "37-discord-slack",
  quickCard: {
    kind: "lld",
    entities: [
      "MessagingService",
      "Workspace",
      "Channel",
      "MessageSubscriber",
      "UserSession",
      "PresenceManager",
      "ReadReceiptTracker",
    ],
    patterns: [
      { pattern: "Observer", where: "`Channel` is the topic and `publish()` calls every `MessageSubscriber`, so the sender never knows who is online." },
      { pattern: "Single Responsibility", where: "`PresenceManager` and `ReadReceiptTracker` keep status and receipts off the fan-out path." },
      { pattern: "Facade", where: "`MessagingService` is the single entry for login, logout and posting, hiding workspace, channel, presence and receipt wiring." },
    ],
    keyIdea: "A `UserSession` is itself a `MessageSubscriber`. Login subscribes it to every member channel and logout unsubscribes it, so being subscribed means being online and fan-out needs no online-user lookup.",
    hazard: "Users join and leave while `publish()` iterates. `Channel` keeps subscribers in a concurrent key set and history in a `CopyOnWriteArrayList`, so reads never block appends. `userLogin` first unsubscribes any old session.",
    extensions: [
      "Offline members: queue undelivered messages in a notification store and replay them on the next `userLogin()`.",
      "Unread badges: compare each user's last-read id in `ReadReceiptTracker` with the tail of channel history.",
      "Private channels and DMs: check membership inside `Channel.subscribe()` so login only subscribes allowed users.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why is UserSession a MessageSubscriber, and what does that buy you?",
        answer: "It makes subscription the same thing as being online. userLogin subscribes the session to every channel of each workspace the user belongs to, and userLogout unsubscribes it, so Channel.publish never looks up who is online. It just walks activeSubscribers. The cost is that every login touches every channel, which is slow for a user in thousands of channels, and there is no place for a user who is offline, so their messages are not delivered at all.",
        level: "senior",
      },
      {
        question: "Two logins for the same user arrive at the same time. What can go wrong?",
        answer: "Both call activeSessions.put, so one gets the other's session back as previous and unsubscribes it. But the first login may still be in its subscribe loop. The sequence can end with the old session subscribed again after it was removed, so the user gets duplicate messages from a ghost session. The map is safe but the login steps are not atomic. A per user lock, or a subscribe step that checks that the session is still the current one, fixes it.",
        level: "staff",
      },
      {
        question: "Users want to be logged in on phone and laptop together. What do you change?",
        answer: "activeSessions maps one userId to one UserSession, and userLogin kicks out the previous one. I would change it to a map from userId to a set of sessions keyed by sessionId, and make logout take a sessionId. Presence then becomes ONLINE while any session exists, so setPresence to OFFLINE should only run when the last session leaves. Channel and publish need no change, because each session is already its own subscriber.",
        level: "senior",
      },
      {
        question: "A large channel has a slow subscriber. How does that hurt publish, and how do you fix it?",
        answer: "Channel.publish calls sub.onMessage inline on the posting thread, so one slow session delays the sender and every subscriber after it in the iteration. Because the history add happens first, the message is stored, but the caller waits. I would give each UserSession its own bounded queue and have onMessage only enqueue, with a separate delivery thread draining it. The new failure mode is a full queue, where you drop the oldest or disconnect the session.",
        level: "staff",
      },
      {
        question: "How do you support offline users so they see missed messages?",
        answer: "History already exists in Channel, so no new storage is needed for the messages. ReadReceiptTracker holds each user's last read message id per channel. On userLogin I would compare that id with the channel history and replay the messages after it. Today getHistory copies the whole list, so I would add a method that returns messages after an id. The catch is that the sender's own post is marked read, and the receipt is stored only as an id, which needs ordered ids to compare.",
        level: "senior",
      },
      {
        question: "Why does postMessage check membership in Workspace and not in Channel.publish?",
        answer: "Workspace owns the member set, and MessagingService is the facade that wires the checks, so the rule sits at the entry point and Channel stays a plain topic. The weakness is that membership is workspace wide, so a private channel would still accept any workspace member. For private channels and direct messages I would add an allowed member check in Channel.subscribe and in publish. Then login only subscribes users who may read it.",
        level: "senior",
      },
      {
        question: "How would you test fan out and unsubscribe on logout deterministically?",
        answer: "Use a recording MessageSubscriber that stores the messages it receives, subscribe it to a Channel, call publish, and assert the list. For logout, call userLogin then userLogout and publish again, then assert that nothing arrives. For the race, run publish in one thread while another subscribes and unsubscribes in a loop, and assert there is no ConcurrentModificationException, since the concurrent key set allows it. Message ids come from UUID, so tests should assert on content.",
        level: "senior",
      },
      {
        question: "Moving to many chat servers, which parts of this design stop working?",
        answer: "Everything keyed by an in memory map becomes local. activeSubscribers only knows sessions connected to this process, so a post on server A never reaches a user on server B. I would keep Channel history in a database and have publish write there and push to a pub sub topic per channel, with each server subscribing for its local sessions. Presence and ReadReceiptTracker move to a shared store. Message order then comes from a per channel sequence number, not the local list order.",
        level: "staff",
      },
    ],
  },
  title: "Discord / Slack (Messaging)",
  order: 37,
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
              <li><strong>Real-time Message Broker (Pub-Sub)</strong>: Publish messages to a channel and call every subscribed session in the same thread.</li>
              <li><strong>Workspace & Channel Trees</strong>: Group channels under a workspace and let only workspace members post. Private channels and DMs are extensions.</li>
              <li><strong>Session Management</strong>: Keep one active session per user, subscribe it on login and unsubscribe it on logout or when a newer login replaces it.</li>
              <li><strong>Read Receipt Tracker</strong>: Keep track of the last read message ID per user per channel dynamically.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Native Audio/Video WebRTC Media Sockets</strong>: Bypasses live video codecs, WebRTC STUN/TURN connection routes, or audio echo cancellation filters.</li>
              <li><strong>No Automatic Link Previews</strong>: Does not scrape external HTML pages to parse Open Graph metadata cards in real time.</li>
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
          <p>The messaging service owns the workspace registry, active sessions, presence, and read receipts. A workspace contains channels, and each channel is a pub-sub topic that fans messages out to its subscribers. A user session is itself a subscriber, which is how a logged-in user receives live messages. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Discord / Slack (Messaging)  ·  UML Class Diagram
========================================================================================================

                                                             ┌────────────────────────────────────────────────────────────┐
                                                             │                      MessagingService                      │
                                                             ├────────────────────────────────────────────────────────────┤
                                                             │ - workspaceRegistry: Map<String, Workspace>                │
                                                             │ - activeSessions: Map<String, UserSession>                 │
                                                             │ - presenceManager: PresenceManager                         │
                                                             │ - readReceiptTracker: ReadReceiptTracker                   │
                                                             ├────────────────────────────────────────────────────────────┤
                                                             │ + userLogin(userId, sessionId): void  «AHA subscribe all»  │
                                                             │ + userLogout(userId): void                                 │
                                                             │ + postMessage(ws, ch, sender, text): void                  │
                                                             └──────────────────────────────┬─────────────────────────────┘
                                                                                            │
                    ┌──────────────────────────────────────────────┬────────────────────────┴────────────────────────┬──────────────────────────────────────────────┐
                    │ registers                                    │ delivers-via                                    │ presence                                     │ receipts
                    ▼                                              ▼                                                 ▼                                              ▼
  ┌───────────────────────────────────┐    ┌──────────────────────────────────────────────┐    ┌───────────────────────────────────────────┐    ┌───────────────────────────────────────┐
  │             Workspace             │    │                   «topic»                    │    │              PresenceManager              │    │          ReadReceiptTracker           │
  ├───────────────────────────────────┤    │                   Channel                    │    ├───────────────────────────────────────────┤    ├───────────────────────────────────────┤
  │ - id, name: String                │    ├──────────────────────────────────────────────┤    │ - presenceMap: Map<String, UserPresence>  │    │ - readReceipts: Map<String, Map<..>>  │
  │ - channels: Map<String, Channel>  │    │ - channelId, name: String                    │    │ - presenceWatchers: Map<..>               │    ├───────────────────────────────────────┤
  │ - members: Set<String>            │    │ - history: List<Message>                     │    ├───────────────────────────────────────────┤    │ + markAsRead(user, ch, msgId)         │
  ├───────────────────────────────────┤    │ - activeSubscribers: Set<MessageSubscriber>  │    │ + setPresence(..)                         │    └───────────────────────────────────────┘
  │ + addChannel(ch)                  │    ├──────────────────────────────────────────────┤    │ + watchPresence(..)                       │
  │ + hasMember(userId): boolean      │    │ + subscribe(sub)/unsubscribe(sub)            │    └───────────────────────────────────────────┘
  └───────────────────────────────────┘    │ + publish(msg): void  «fan-out»              │
                                           └──────────────────────────────────────────────┘

  ┌───────────────────────────────┐
  │            Message            │
  ├───────────────────────────────┤
  │ - id, senderId: String        │
  │ - channelId, content: String  │
  │ - timestamp: long             │
  └───────────────────────────────┘

  ·· Channel holds Messages (history) and notifies MessageSubscribers on publish

  ┌─────────────────────────┐
  │       «interface»       │
  │    MessageSubscriber    │
  ├─────────────────────────┤
  │ + onMessage(msg): void  │
  │ + getUserId(): String   │
  └────────────△────────────┘
               ┊
   implements  ┊
               ┊
  ┌────────────┴─────────────────┐
  │         UserSession          │
  ├──────────────────────────────┤
  │ - sessionId, userId: String  │
  ├──────────────────────────────┤
  │ + onMessage(msg): void       │
  └──────────────────────────────┘

  AHA: a UserSession IS a subscriber. Login subscribes the session to every member channel;
  'being subscribed' == 'being online', so fan-out needs no separate online-user lookup.

  Legend:   ◆── owns    ──▶ registers/delivers    △── implements interface
`} />
          <ul>
            <li><strong>Channel as a topic</strong>: <code>Channel</code> keeps history and a subscriber set, publishing each message to every active subscriber.</li>
            <li><strong>Session is the subscriber</strong>: <code>UserSession</code> implements <code>MessageSubscriber</code>, so login subscribes it and logout removes it.</li>
            <li><strong>Side concerns split out</strong>: <code>PresenceManager</code> and <code>ReadReceiptTracker</code> keep status and receipts off the hot delivery path.</li>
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
            <li><strong>Observer Pattern (Channel Pub-Sub)</strong>:
              <code>Channel</code> notifies every <code>MessageSubscriber</code> without knowing who they are, so the poster is decoupled from the connected sessions and a new subscriber type needs no change to <code>Channel</code>.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Channel</code> owns history and fan-out, <code>PresenceManager</code> owns presence state and watchers, <code>ReadReceiptTracker</code> owns last-read ids, and <code>MessagingService</code> only wires them together.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Pub-Sub Fan-Out & Session Subscription",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The engine of a chat system is message fan-out: one post must reach every connected member of a channel, and only the connected ones. The clean way to model this is publish-subscribe, where the channel is the topic and each live session is a subscriber.</p>
          <h3>The Channel As A Topic</h3>
          <p>A channel keeps two things: an append-only history and a set of active subscribers. Publishing a message appends it to history and then iterates the subscriber set, calling each one. This decouples the sender completely from the receivers. The poster never knows who is online, and a subscriber is just called with the message, which is exactly the Observer pattern applied to messaging.</p>
          <h3>Subscription Follows The Session Lifecycle</h3>
          <p>The aha moment is that a user session is itself a subscriber. When a user logs in, the service creates a session and subscribes it to every channel in the workspaces they belong to, so they immediately start receiving live traffic. When they log out, the same session is unsubscribed everywhere and their presence flips to offline. Logging in again while a session exists replaces it and unsubscribes the old one first. Because membership in the subscriber set is what determines delivery, there is no separate online-user lookup on the hot path, because being subscribed is being online.</p>
          <ol>
            <li>Login creates a session and subscribes it to all member channels.</li>
            <li>Posting validates membership, appends to history, and fans out to subscribers.</li>
            <li>The sender is auto-marked as having read the message just posted.</li>
            <li>Logout unsubscribes the session from every channel and sets presence to OFFLINE.</li>
          </ol>
          <p>Read receipts and presence ride alongside as independent maps. A receipt is just the last message id a user has seen per channel, and presence is a small state map with optional watchers that are only printed in the blueprint. Neither slows down the core fan-out loop. Channels or members added after a user logs in are not subscribed until that user logs in again.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Message Transmission & Fan-Out</h3>
          <ol>
            <li>A member posts a message: <code>postMessage(workspaceId, channelId, senderId, text)</code>.</li>
            <li>The service rejects the post if the workspace is unknown or the sender is not a member, or if the channel does not exist.</li>
            <li>Create a <code>Message</code> with a short random id and append it to the channel&rsquo;s in-memory history.</li>
            <li>Iterate the channel&rsquo;s <code>activeSubscribers</code> and call <code>onMessage</code> on each one:
              <ol type="a">
                <li>Only logged-in sessions are subscribed, so they receive the message immediately.</li>
                <li>Offline members receive nothing and there is no queue, which is an extension.</li>
              </ol>
            </li>
            <li>Mark the message as read for the sender in <code>ReadReceiptTracker</code>.</li>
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
            Thousands of users may post, log in, log out and query presence at once, even in the same large channel.
          </p>
          <ul>
            <li><strong>Concurrent collections in Java</strong>: <code>Channel</code> keeps subscribers in <code>ConcurrentHashMap.newKeySet()</code> and history in a <code>CopyOnWriteArrayList</code>, so <code>publish</code> can iterate while others subscribe or append. Each append copies the history array, which is simple but costly for long histories. Workspaces, sessions, presence and receipts live in <code>ConcurrentHashMap</code> instances.</li>
            <li><strong>Locks in Python</strong>: Each Python <code>Channel</code>, <code>Workspace</code>, <code>PresenceManager</code>, <code>ReadReceiptTracker</code> and the service hold a <code>Lock</code>. <code>Channel.publish</code> delivers to subscribers while holding the channel lock, so a slow subscriber blocks that channel.</li>
            <li><strong>TypeScript</strong>: The TypeScript blueprint is single-threaded and uses plain maps and sets.</li>
            <li><strong>Known limitation</strong>: Fan-out is synchronous on the posting thread. A production system would hand large channels to an executor or a message queue.</li>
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
          <p>Clean reference designs demonstrating pub-sub channels, session subscription, and presence in Java, TypeScript, and Python.</p>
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
          <p>A messaging platform is a pub-sub fan-out system with sessions and presence, so it connects to other observer-driven and large-scale social designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> extends fan-out to offline and multi-channel delivery.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/28-linkedin-social-graph" className="content-internal-link">LinkedIn Social Graph</Link> models another large social system with connection events.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/15-logger-library" className="content-internal-link">Logger Library</Link> shares the publish-and-subscribe appender fan-out mechanics.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> powers the channel-to-subscriber message fan-out.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> frames <code>MessagingService</code> as the single entry point over workspaces, channels, presence and receipts.</li>
          </ul>
        </div>
      ),
    },
  ],
};
