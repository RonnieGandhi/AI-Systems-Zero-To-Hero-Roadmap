import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Email Client";
export const summary = "Design an email client supporting send/receive, folder hierarchy, full-text search, threading, and filter rules for automated sorting.";
export const category = "Messaging";
export const difficulty = 3;
export const keyFocus = "Search, Folder Hierarchy";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class Email {
    private final String id;
    private final String sender;
    private final List<String> recipients;
    private final String subject;
    private final String body;
    private final List<String> attachments;
    private volatile boolean read;
    private final String messageId;
    private final String inReplyTo; // Parent message ID
    private volatile String threadId;

    public Email(String id, String sender, List<String> recipients, String subject, String body, List<String> attachments, String messageId, String inReplyTo) {
        this.id = id;
        this.sender = sender;
        this.recipients = recipients;
        this.subject = subject;
        this.body = body;
        this.attachments = attachments;
        this.read = false;
        this.messageId = messageId;
        this.inReplyTo = inReplyTo;
    }

    public String getId() { return id; }
    public String getSender() { return sender; }
    public List<String> getRecipients() { return recipients; }
    public String getSubject() { return subject; }
    public String getBody() { return body; }
    public List<String> getAttachments() { return attachments; }
    public boolean isRead() { return read; }
    public void setRead(boolean read) { this.read = read; }
    public String getMessageId() { return messageId; }
    public String getInReplyTo() { return inReplyTo; }
    public String getThreadId() { return threadId; }
    public void setThreadId(String threadId) { this.threadId = threadId; }

    @Override
    public String toString() {
        return "Email{id='" + id + "', sender='" + sender + "', subject='" + subject + "', threadId='" + threadId + "'}";
    }
}

class Folder {
    private final String id;
    private final String name;
    private final String parentId;
    private final Set<String> emailIds = ConcurrentHashMap.newKeySet();

    public Folder(String id, String name, String parentId) {
        this.id = id;
        this.name = name;
        this.parentId = parentId;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getParentId() { return parentId; }
    public Set<String> getEmailIds() { return emailIds; }
}

interface FilterStrategy {
    boolean matches(Email email);
}

class SenderFilterStrategy implements FilterStrategy {
    private final String pattern;
    public SenderFilterStrategy(String pattern) { this.pattern = pattern; }
    @Override public boolean matches(Email email) { return email.getSender().contains(pattern); }
}

class SubjectFilterStrategy implements FilterStrategy {
    private final String keyword;
    public SubjectFilterStrategy(String keyword) { this.keyword = keyword; }
    @Override public boolean matches(Email email) { return email.getSubject().toLowerCase().contains(keyword.toLowerCase()); }
}

class FilterRule {
    private final FilterStrategy strategy;
    private final String targetFolderId;

    public FilterRule(FilterStrategy strategy, String targetFolderId) {
        this.strategy = strategy;
        this.targetFolderId = targetFolderId;
    }

    public boolean matches(Email email) {
        return strategy.matches(email);
    }

    public String getTargetFolderId() { return targetFolderId; }
}

class FilterStrategyFactory {
    public static FilterStrategy createSenderFilter(String pattern) {
        return new SenderFilterStrategy(pattern);
    }
    public static FilterStrategy createSubjectFilter(String keyword) {
        return new SubjectFilterStrategy(keyword);
    }
}

class SearchIndex {
    private final Map<String, Map<String, Integer>> subjectIndex = new ConcurrentHashMap<>();
    private final Map<String, Map<String, Integer>> bodyIndex = new ConcurrentHashMap<>();

    public void index(Email email) {
        indexText(email.getId(), email.getSubject(), subjectIndex);
        indexText(email.getId(), email.getBody(), bodyIndex);
    }

    private void indexText(String emailId, String text, Map<String, Map<String, Integer>> index) {
        if (text == null) return;
        // Using bracket-range split to prevent backslash escapes issue under Next.js Turbopack
        String[] tokens = text.toLowerCase().split("[^a-zA-Z0-9]+");
        for (String token : tokens) {
            if (token.isEmpty()) continue;
            index.computeIfAbsent(token, k -> new ConcurrentHashMap<>())
                 .merge(emailId, 1, Integer::sum);
        }
    }

    public List<String> search(String query) {
        if (query == null || query.trim().isEmpty()) return Collections.emptyList();
        String[] tokens = query.toLowerCase().split("[^a-zA-Z0-9]+");
        Map<String, Double> scores = new HashMap<>();

        for (String token : tokens) {
            if (token.isEmpty()) continue;
            
            Map<String, Integer> subMatches = subjectIndex.get(token);
            if (subMatches != null) {
                for (Map.Entry<String, Integer> entry : subMatches.entrySet()) {
                    scores.merge(entry.getKey(), entry.getValue() * 3.0, Double::sum);
                }
            }

            Map<String, Integer> bodyMatches = bodyIndex.get(token);
            if (bodyMatches != null) {
                for (Map.Entry<String, Integer> entry : bodyMatches.entrySet()) {
                    scores.merge(entry.getKey(), entry.getValue() * 1.0, Double::sum);
                }
            }
        }

        List<Map.Entry<String, Double>> sorted = new ArrayList<>(scores.entrySet());
        sorted.sort((a, b) -> Double.compare(b.getValue(), a.getValue()));

        List<String> results = new ArrayList<>();
        for (Map.Entry<String, Double> entry : sorted) {
            results.add(entry.getKey());
        }
        return results;
    }
}

class EmailClient {
    private final Map<String, Email> emails = new ConcurrentHashMap<>();
    private final Map<String, Folder> folders = new ConcurrentHashMap<>();
    private final SearchIndex searchIndex = new SearchIndex();
    private final List<FilterRule> filterRules = new CopyOnWriteArrayList<>();

    public EmailClient() {
        createFolder("INBOX", "Inbox", null);
    }

    public void createFolder(String id, String name, String parentId) {
        folders.put(id, new Folder(id, name, parentId));
    }

    public void addFilterRule(FilterRule rule) {
        filterRules.add(rule);
    }

    public void receiveEmail(Email email) {
        emails.put(email.getId(), email);
        searchIndex.index(email);
        
        resolveThreading(email);

        String targetFolderId = "INBOX";
        for (FilterRule rule : filterRules) {
            if (rule.matches(email)) {
                targetFolderId = rule.getTargetFolderId();
                break;
            }
        }

        moveEmail(email.getId(), targetFolderId);
    }

    private void resolveThreading(Email email) {
        if (email.getInReplyTo() != null && emails.containsKey(email.getInReplyTo())) {
            Email parent = emails.get(email.getInReplyTo());
            email.setThreadId(parent.getThreadId());
        } else {
            email.setThreadId(email.getId());
        }
    }

    public void moveEmail(String emailId, String targetFolderId) {
        Email email = emails.get(emailId);
        if (email == null) return;

        // Remove from any folder it's currently inside
        for (Folder folder : folders.values()) {
            folder.getEmailIds().remove(emailId);
        }

        Folder target = folders.computeIfAbsent(targetFolderId, k -> new Folder(k, k, null));
        target.getEmailIds().add(emailId);
    }

    public List<Email> getFolderEmailsPaginated(String folderId, int page, int pageSize) {
        Folder folder = folders.get(folderId);
        if (folder == null) return Collections.emptyList();

        List<String> ids = new ArrayList<>(folder.getEmailIds());
        int start = Math.min(page * pageSize, ids.size());
        int end = Math.min(start + pageSize, ids.size());

        List<Email> paged = new ArrayList<>();
        for (int i = start; i < end; i++) {
            paged.add(emails.get(ids.get(i)));
        }
        return paged;
    }

    public List<Email> search(String query) {
        List<String> matchedIds = searchIndex.search(query);
        List<Email> list = new ArrayList<>();
        for (String id : matchedIds) {
            list.add(emails.get(id));
        }
        return list;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== STARTING EMAIL CLIENT SIMULATION ===");
        EmailClient client = new EmailClient();

        // 1. Setup Folder Structure and Filtering Rules
        client.createFolder("WORK", "Work-related", null);
        client.createFolder("PROMOTION", "Marketing Deals", null);

        // Filter: Sender contains "boss" -> WORK folder
        client.addFilterRule(new FilterRule(FilterStrategyFactory.createSenderFilter("boss"), "WORK"));
        // Filter: Subject contains "discount" -> PROMOTION folder
        client.addFilterRule(new FilterRule(FilterStrategyFactory.createSubjectFilter("discount"), "PROMOTION"));

        // 2. Receive diverse emails
        System.out.println("Receiving incoming emails...");
        Email normal = new Email("m1", "friend@gmail.com", List.of("user@me.com"), "Weekend plans", "Hi, are we meeting up?", null, "msg-001", null);
        Email work = new Email("m2", "boss@company.com", List.of("user@me.com"), "Urgent Project", "Please review the security audit sheets immediately.", null, "msg-002", null);
        Email promo = new Email("m3", "deals@store.com", List.of("user@me.com"), "Big discount inside!", "Get 50% off storewide today only.", null, "msg-003", null);
        Email threadReply = new Email("m4", "boss@company.com", List.of("user@me.com"), "Re: Urgent Project", "Thanks for the feedback.", null, "msg-004", "m2");

        client.receiveEmail(normal);
        client.receiveEmail(work);
        client.receiveEmail(promo);
        client.receiveEmail(threadReply);

        // 3. Verify folders
        System.out.println("\\n--- Folder Auditing ---");
        System.out.println("INBOX Emails: " + client.getFolderEmailsPaginated("INBOX", 0, 10));
        System.out.println("WORK Emails: " + client.getFolderEmailsPaginated("WORK", 0, 10));
        System.out.println("PROMOTION Emails: " + client.getFolderEmailsPaginated("PROMOTION", 0, 10));

        // 4. Verify threading links
        System.out.println("\\n--- Thread Identification ---");
        System.out.println("Parent email (m2) threadId: " + work.getThreadId());
        System.out.println("Reply email (m4) threadId (should match parent): " + threadReply.getThreadId());

        // 5. Query full text index
        System.out.println("\\n--- Full Text Search Queries ---");
        System.out.println("Search 'security audit' (work matched):");
        for (Email e : client.search("security audit")) {
            System.out.println("  Matched: " + e);
        }

        System.out.println("Search 'discount' (promo matched):");
        for (Email e : client.search("discount")) {
            System.out.println("  Matched: " + e);
        }
        System.out.println("=== EMAIL CLIENT SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Email {
  public threadId?: string;
  public read = false;

  constructor(
    public readonly id: string,
    public readonly sender: string,
    public readonly recipients: string[],
    public readonly subject: string,
    public readonly body: string,
    public readonly attachments: string[],
    public readonly messageId: string,
    public readonly inReplyTo?: string
  ) {}

  public toString(): string {
    return "Email{id='" + this.id + "', sender='" + this.sender + "', subject='" + this.subject + "'}";
  }
}

export class Folder {
  public readonly emailIds = new Set<string>();

  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly parentId?: string
  ) {}
}

export interface FilterStrategy {
  matches(email: Email): boolean;
}

export class SenderFilterStrategy implements FilterStrategy {
  constructor(private readonly pattern: string) {}
  public matches(email: Email): boolean {
    return email.sender.indexOf(this.pattern) !== -1;
  }
}

export class SubjectFilterStrategy implements FilterStrategy {
  constructor(private readonly keyword: string) {}
  public matches(email: Email): boolean {
    return email.subject.toLowerCase().indexOf(this.keyword.toLowerCase()) !== -1;
  }
}

export class FilterRule {
  constructor(
    public readonly strategy: FilterStrategy,
    public readonly targetFolderId: string
  ) {}

  public matches(email: Email): boolean {
    return this.strategy.matches(email);
  }
}

export class FilterStrategyFactory {
  public static createSenderFilter(pattern: string): FilterStrategy {
    return new SenderFilterStrategy(pattern);
  }
  public static createSubjectFilter(keyword: string): FilterStrategy {
    return new SubjectFilterStrategy(keyword);
  }
}

export class SearchIndex {
  private subjectIndex = new Map<string, Map<string, number>>();
  private bodyIndex = new Map<string, Map<string, number>>();

  public index(email: Email): void {
    this.indexText(email.id, email.subject, this.subjectIndex);
    this.indexText(email.id, email.body, this.bodyIndex);
  }

  private indexText(emailId: string, text: string, index: Map<string, Map<string, number>>): void {
    if (!text) return;
    const tokens = text.toLowerCase().split(/[^a-zA-Z0-9]+/);
    for (const token of tokens) {
      if (!token) continue;
      let matches = index.get(token);
      if (!matches) {
        matches = new Map<string, number>();
        index.set(token, matches);
      }
      matches.set(emailId, (matches.get(emailId) || 0) + 1);
    }
  }

  public search(query: string): string[] {
    if (!query) return [];
    const tokens = query.toLowerCase().split(/[^a-zA-Z0-9]+/);
    const scores = new Map<string, number>();

    for (const token of tokens) {
      if (!token) continue;

      const subMatches = this.subjectIndex.get(token);
      if (subMatches) {
        for (const [emailId, count] of subMatches.entries()) {
          scores.set(emailId, (scores.get(emailId) || 0) + count * 3.0);
        }
      }

      const bodyMatches = this.bodyIndex.get(token);
      if (bodyMatches) {
        for (const [emailId, count] of bodyMatches.entries()) {
          scores.set(emailId, (scores.get(emailId) || 0) + count * 1.0);
        }
      }
    }

    return Array.from(scores.entries())
      .sort((a, b) => b[1] - a[1])
      .map(entry => entry[0]);
  }
}

export class EmailClient {
  private emails = new Map<string, Email>();
  private folders = new Map<string, Folder>();
  private searchIndex = new SearchIndex();
  private filterRules: FilterRule[] = [];

  constructor() {
    this.createFolder("INBOX", "Inbox");
  }

  public createFolder(id: string, name: string, parentId?: string): void {
    this.folders.set(id, new Folder(id, name, parentId));
  }

  public addFilterRule(rule: FilterRule): void {
    this.filterRules.push(rule);
  }

  public receiveEmail(email: Email): void {
    this.emails.set(email.id, email);
    this.searchIndex.index(email);

    this.resolveThreading(email);

    let targetFolderId = "INBOX";
    for (const rule of this.filterRules) {
      if (rule.matches(email)) {
        targetFolderId = rule.targetFolderId;
        break;
      }
    }

    this.moveEmail(email.id, targetFolderId);
  }

  private resolveThreading(email: Email): void {
    if (email.inReplyTo && this.emails.has(email.inReplyTo)) {
      const parent = this.emails.get(email.inReplyTo)!;
      email.threadId = parent.threadId;
    } else {
      email.threadId = email.id;
    }
  }

  public moveEmail(emailId: string, targetFolderId: string): void {
    const email = this.emails.get(emailId);
    if (!email) return;

    for (const folder of this.folders.values()) {
      folder.emailIds.delete(emailId);
    }

    let target = this.folders.get(targetFolderId);
    if (!target) {
      target = new Folder(targetFolderId, targetFolderId);
      this.folders.set(targetFolderId, target);
    }
    target.emailIds.add(emailId);
  }

  public getFolderEmailsPaginated(folderId: string, page: number, pageSize: number): Email[] {
    const folder = this.folders.get(folderId);
    if (!folder) return [];

    const ids = Array.from(folder.emailIds);
    const start = Math.min(page * pageSize, ids.length);
    const end = Math.min(start + pageSize, ids.length);

    const paged: Email[] = [];
    for (let i = start; i < end; i++) {
      paged.push(this.emails.get(ids[i])!);
    }
    return paged;
  }

  public search(query: string): Email[] {
    const matchedIds = this.searchIndex.search(query);
    return matchedIds.map(id => this.emails.get(id)!);
  }
}

export function runDemoSimulation() {
  console.log("=== TS EMAIL CLIENT SIMULATION ===");
  const client = new EmailClient();
  client.addFilterRule(new FilterRule(FilterStrategyFactory.createSenderFilter("boss"), "WORK"));

  const workEmail = new Email("work-1", "boss@corp.com", ["me@me.com"], "Review code", "Please verify client updates", [], "mId-101");
  client.receiveEmail(workEmail);

  const matched = client.getFolderEmailsPaginated("WORK", 0, 10);
  console.log("WORK folder emails length: " + matched.length + ", first subject: " + (matched[0] ? matched[0].subject : "none"));
  console.log("=== TS SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import re

class Email:
    def __init__(self, email_id: str, sender: str, recipients: list, subject: str, body: str, attachments: list, message_id: str, in_reply_to: str = None):
        self.id = email_id
        self.sender = sender
        self.recipients = recipients
        self.subject = subject
        self.body = body
        self.attachments = attachments
        self.read = False
        self.message_id = message_id
        self.in_reply_to = in_reply_to
        self.thread_id = None

    def __str__(self):
        return f"Email(id='{self.id}', sender='{self.sender}', subject='{self.subject}')"

class Folder:
    def __init__(self, folder_id: str, name: str, parent_id: str = None):
        self.id = folder_id
        self.name = name
        self.parent_id = parent_id
        self.email_ids = set()

from abc import ABC, abstractmethod

class FilterStrategy(ABC):
    @abstractmethod
    def matches(self, email: Email) -> bool:
        pass

class SenderFilterStrategy(FilterStrategy):
    def __init__(self, pattern: str):
        self.pattern = pattern
    def matches(self, email: Email) -> bool:
        return self.pattern in email.sender

class SubjectFilterStrategy(FilterStrategy):
    def __init__(self, keyword: str):
        self.keyword = keyword
    def matches(self, email: Email) -> bool:
        return self.keyword.lower() in email.subject.lower()

class FilterRule:
    def __init__(self, strategy: FilterStrategy, target_folder_id: str):
        self.strategy = strategy
        self.target_folder_id = target_folder_id

    def matches(self, email: Email) -> bool:
        return self.strategy.matches(email)

class FilterStrategyFactory:
    @staticmethod
    def create_sender_filter(pattern: str) -> FilterStrategy:
        return SenderFilterStrategy(pattern)

    @staticmethod
    def create_subject_filter(keyword: str) -> FilterStrategy:
        return SubjectFilterStrategy(keyword)

class SearchIndex:
    def __init__(self):
        self.subject_index = {}
        self.body_index = {}

    def index(self, email: Email):
        self._index_text(email.id, email.subject, self.subject_index)
        self._index_text(email.id, email.body, self.body_index)

    def _index_text(self, email_id: str, text: str, index: dict):
        if not text:
            return
        tokens = re.findall(r"[a-zA-Z0-9]+", text.lower())
        for token in tokens:
            if token not in index:
                index[token] = {}
            index[token][email_id] = index[token].get(email_id, 0) + 1

    def search(self, query: str) -> list:
        if not query:
            return []
        tokens = re.findall(r"[a-zA-Z0-9]+", query.lower())
        scores = {}

        for token in tokens:
            if token in self.subject_index:
                for email_id, count in self.subject_index[token].items():
                    scores[email_id] = scores.get(email_id, 0.0) + count * 3.0
            if token in self.body_index:
                for email_id, count in self.body_index[token].items():
                    scores[email_id] = scores.get(email_id, 0.0) + count * 1.0

        sorted_results = sorted(scores.items(), key=lambda x: x[1], reverse=True)
        return [email_id for email_id, score in sorted_results]

class EmailClient:
    def __init__(self):
        self.emails = {}
        self.folders = {}
        self.search_index = SearchIndex()
        self.filter_rules = []
        self.create_folder("INBOX", "Inbox")

    def create_folder(self, folder_id: str, name: str, parent_id: str = None):
        self.folders[folder_id] = Folder(folder_id, name, parent_id)

    def add_filter_rule(self, rule: FilterRule):
        self.filter_rules.append(rule)

    def receive_email(self, email: Email):
        self.emails[email.id] = email
        self.search_index.index(email)
        self._resolve_threading(email)

        target_folder = "INBOX"
        for rule in self.filter_rules:
            if rule.matches(email):
                target_folder = rule.target_folder_id
                break

        self.move_email(email.id, target_folder)

    def _resolve_threading(self, email: Email):
        if email.in_reply_to and email.in_reply_to in self.emails:
            parent = self.emails[email.in_reply_to]
            email.thread_id = parent.thread_id
        else:
            email.thread_id = email.id

    def move_email(self, email_id: str, target_folder_id: str):
        email = self.emails.get(email_id)
        if not email:
            return

        for folder in self.folders.values():
            folder.email_ids.discard(email_id)

        if target_folder_id not in self.folders:
            self.create_folder(target_folder_id, target_folder_id)
        
        self.folders[target_folder_id].email_ids.add(email_id)

    def get_folder_emails_paginated(self, folder_id: str, page: int, page_size: int) -> list:
        folder = self.folders.get(folder_id)
        if not folder:
            return []

        ids = list(folder.email_ids)
        start = min(page * page_size, len(ids))
        end = min(start + page_size, len(ids))

        return [self.emails[email_id] for email_id in ids[start:end]]

    def search(self, query: str) -> list:
        matched_ids = self.search_index.search(query)
        return [self.emails[email_id] for email_id in matched_ids]

if __name__ == "__main__":
    print("=== STARTING PYTHON EMAIL SIMULATION ===")
    client = EmailClient()
    client.add_filter_rule(FilterRule(FilterStrategyFactory.create_sender_filter("security"), "ALERTS"))

    alert_mail = Email("m-100", "security-alert@service.com", ["me@me.com"], "Intrusion detected", "Critical system alert occurred.", [], "msgId-100")
    client.receive_email(alert_mail)

    emails_in_alerts = client.get_folder_emails_paginated("ALERTS", 0, 5)
    print(f"ALERTS Folder contents: {[str(x) for x in emails_in_alerts]}")
    print("=== SIMULATION COMPLETED ===")
`;

export const content: ProblemContent = {
  slug: "57-email-client",
  quickCard: {
    kind: "lld",
    entities: [
      "EmailClient",
      "Email",
      "Folder",
      "SearchIndex",
      "FilterRule",
      "FilterStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`FilterRule` delegates to `FilterStrategy`, so sender and subject routing swap without touching `EmailClient`." },
      { pattern: "Factory", where: "`FilterStrategyFactory` builds sender and subject filters through static methods, so callers never name the concrete classes." },
    ],
    keyIdea: "Search inverts mail into token postings with separate subject and body indexes, and a subject hit counts 3x a body hit. A reply inherits its parent's `threadId`, so a deep chain collapses to one key. Filter rules run first-match-wins.",
    hazard: "One email landing in two folders. `receiveEmail()` walks `filterRules` and breaks on the first match, defaulting to INBOX, and `moveEmail()` removes the id from every folder before adding it to one. Concurrent maps avoid split reads.",
    extensions: [
      "Re-resolve `threadId` for a reply that arrived before its parent once the parent lands.",
      "Add a body keyword rule as one more `FilterStrategy` without editing `EmailClient`.",
      "Make the 3x and 1x field weights a pluggable ranking strategy.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A reply arrives before its parent. What happens to its thread, and how do you repair it?",
        answer: "resolveThreading looks up inReplyTo in the emails map, finds nothing, and sets threadId to the reply's own id, so the thread is split. When the parent arrives later, nothing revisits the reply. I would keep a pending map from missing parent to waiting replies, and in receiveEmail after resolveThreading, rewrite those replies' threadId to the parent's. The cost is a pending map that can grow if parents never arrive, so it needs an expiry.",
        level: "senior",
      },
      {
        question: "Does threading use the Message-ID header or the internal id?",
        answer: "The internal id. resolveThreading calls emails.containsKey on getInReplyTo, and emails is keyed by Email id, so the demo only works because m4 names m2 as its parent. The messageId field is stored but never used for lookup. Real mail replies reference the Message-ID header. I would add a messageId to Email map and look the parent up there, which costs one more concurrent map to keep in sync on receive.",
        level: "staff",
      },
      {
        question: "Two replies to the same parent arrive on different threads at once. Can a reply end up with the wrong thread?",
        answer: "Yes, a narrow window exists. receiveEmail puts the email into emails before resolveThreading sets its threadId, so a concurrent reply can find the parent while its threadId is still null and copy null. The threadId field is volatile, which only guarantees visibility, not ordering. Fix by resolving the threadId before emails.put, or by computing the thread inside a per thread lock. The cost is a slightly longer critical path per message.",
        level: "staff",
      },
      {
        question: "Why is moveEmail safe when an email is moved while a user lists the folder?",
        answer: "It removes the id from every Folder emailIds set, then adds it to the target, and each set is a concurrent key set, so readers never see a torn set. It is not atomic across the two steps, so a reader can briefly see the email in no folder. It also scans all folders, so cost grows with folder count. Storing a currentFolderId on Email and removing from just that one folder would be cheaper.",
        level: "senior",
      },
      {
        question: "The inbox has 5 million emails. What breaks in search and pagination?",
        answer: "getFolderEmailsPaginated copies the whole emailIds set into a list and slices it, and the set has no stable order, so pages can repeat or skip items between calls. SearchIndex holds every token in memory and search scores all postings for each token. I would keep each folder as a list sorted by received time, page with a cursor, and move the index to an on disk inverted index with top K retrieval. The cost is more write work per email.",
        level: "staff",
      },
      {
        question: "Product wants a filter on body text and one that matches several conditions together. What do you touch?",
        answer: "Write a BodyFilterStrategy that implements FilterStrategy, and add a method on FilterStrategyFactory. EmailClient and FilterRule stay unchanged because FilterRule only calls matches. For several conditions, add a CompositeFilterStrategy that holds a list and requires all or any to match. The one gap is that receiveEmail stops at the first matching rule, so ordering of filterRules matters and users may expect several rules to apply.",
        level: "senior",
      },
      {
        question: "How do you test search ranking and first match filter routing deterministically?",
        answer: "Nothing depends on time or randomness. Receive m2 with security in the subject and m5 with security only in the body, then assert SearchIndex.search returns m2 first, because a subject hit scores 3 per occurrence and a body hit scores 1. For filters, add overlapping rules for boss and discount, receive an email matching both, and assert it lands only in the first rule's folder. Assert the INBOX is empty for it.",
        level: "senior",
      },
    ],
  },
  title: "Email Client",
  order: 57,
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
              <li><strong>Folder Hierarchy</strong>: Each folder can name a parent through <code>parentId</code>, and every email sits in exactly one folder at a time through explicit, exclusive moves.</li>
              <li><strong>Thread Grouping Chains</strong>: Reconstructing interactive conversations by grouping emails matching mutual parent/references headers.</li>
              <li><strong>Weighted Inverted Search Index</strong>: Scoring query matches over subject (3x weight) and body tokens (1x weight) to return ranked email lists.</li>
              <li><strong>Inbound Filtering Router</strong>: Automating folder assignment triggers based on sender addresses or text keyword checks.</li>
              <li><strong>Folder Pagination</strong>: Maintaining performant scrolling and bounded payload memory by pulling emails inside structured indices.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Low-Level Protocol Transport</strong>: Writing socket parsers for actual SMTP, IMAP, or POP3 packet handlers.</li>
              <li><strong>Rich-Text / HTML Parser</strong>: Rendering complex layouts, inline styling, CSS formatting, or sanitizing malicious scripting inside sandboxes.</li>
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
          <p>The client is the hub: it stores every email, owns the folder tree, feeds the weighted search index, and runs inbound filter rules. Each filter rule delegates its decision to a pluggable strategy, so routing logic is swappable without touching the client. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Email Client  ·  UML Class Diagram
================================================================================================================

                                               ┌───────────────────────────────────────────┐
                                               │                EmailClient                │
                                               ├───────────────────────────────────────────┤
                                               │ - emails: Map<String, Email>              │
                                               │ - folders: Map<String, Folder>            │
                                               │ - searchIndex: SearchIndex                │
                                               │ - filterRules: List<FilterRule>           │
                                               ├───────────────────────────────────────────┤
                                               │ + receiveEmail(e)  «AHA thread + route»   │
                                               │ + search(query)  + moveEmail(id, folder)  │
                                               │ - resolveThreading(e)                     │
                                               └─────────────────────┬─────────────────────┘
                                                                     │
                ┌──────────────────────────────────┬─────────────────┴─────────────────┬───────────────────────────────────┐
                │ owns tree                        │ stores                            │ indexes                           │ routes via
                ▼                                  ▼                                   ▼                                   ▼
  ┌──────────────────────────┐     ┌──────────────────────────────┐     ┌─────────────────────────────┐     ┌─────────────────────────────┐
  │          Folder          │     │            Email             │     │         «inverted»          │     │         FilterRule          │
  ├──────────────────────────┤     ├──────────────────────────────┤     │         SearchIndex         │     ├─────────────────────────────┤
  │ - id, name: String       │     │ - id, sender, subject, body  │     ├─────────────────────────────┤     │ - strategy: FilterStrategy  │
  │ - parentId: String       │     │ - messageId, inReplyTo       │     │ - subjectIndex (weight x3)  │     │ - targetFolderId            │
  │ - emailIds: Set<String>  │     │ - threadId                   │     │ - bodyIndex (weight x1)     │     └──────────────┬──────────────┘
  └──────────────────────────┘     │ - read: boolean              │     ├─────────────────────────────┤                    │
                                   └──────────────────────────────┘     │ + index(e)  + search(q)     │                    │
                                                                        └─────────────────────────────┘                    │ delegates
                                                                                                                           │
                                                                                                                           │
                                                                                                                           ▼
                                                                                                                 ┌───────────────────┐
                                                                                                                 │    «interface»    │
                                                                                                                 │  FilterStrategy   │
                                                                                                                 ├───────────────────┤
                                                                                                                 │ + matches(email)  │
                                                                                                                 └───────────────────┘

  AHA: search inverts mail into token->postings and weights SUBJECT x3 over BODY x1 so title hits rank
  first. A reply INHERITS its parent's threadId (transitively) so a deep chain collapses to one key.
  Receipt runs rules first-match-wins -> exactly one folder; unmatched falls through to INBOX.

  Legend:   ──▶ owns/stores/indexes/routes    ▽── strategy delegation    «inverted» token index
`} />
          <ul>
            <li><strong>Email</strong>: Record carrying message identity, threading headers, body, read state, and resolved thread id.</li>
            <li><strong>Weighted inverted index</strong>: <code>SearchIndex</code> keeps separate subject and body postings so subject hits can score higher than body hits.</li>
            <li><strong>Pluggable routing</strong>: <code>FilterRule</code> holds a <code>FilterStrategy</code>, so sender, subject, or future rules share one routing loop.</li>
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
            <li><strong>Strategy Pattern (Filter Rules)</strong>: <code>FilterRule</code> delegates to a <code>FilterStrategy</code>, so new mail-routing rules plug in without editing <code>EmailClient</code>. The 3x and 1x search weights are fixed in <code>SearchIndex</code> and are not a strategy.</li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory Pattern</Link> (Filter Creation)</strong>: <code>FilterStrategyFactory.createSenderFilter(pattern)</code> and <code>createSubjectFilter(keyword)</code> are static creation methods that return a <code>FilterStrategy</code>, so callers never name <code>SenderFilterStrategy</code> or <code>SubjectFilterStrategy</code>. This is a simple factory and not the factory method form.</li>
            <li><strong>Folder Tree Is Not Composite</strong>: <code>Folder</code> only stores a <code>parentId</code> and the client keeps every folder in one map. The folders are plain data classes with no shared leaf and container interface, and the blueprint never walks the tree, so this is an ordinary parent-id tree.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Search index indexing and query ranking logic are kept entirely decoupled from mail receipt systems.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Weighted Search Ranking & Thread Resolution",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two algorithms give an email client its feel of intelligence: a weighted inverted index that makes search feel relevant, and a reference-chain walk that stitches scattered replies into a single conversation.</p>
          <h3>The Inverted Index And Field Weighting</h3>
          <p>Scanning every email for a query would be linear in mailbox size, so the client inverts the data: each token maps to the emails that contain it and how many times. A query then reads only the tiny posting lists for its tokens and adds up the weighted counts per email. The aha moment is the field weighting. A subject hit counts three times a body hit, so an email whose subject is the query ranks above one that merely mentions it in passing, which matches how people actually search their mail.</p>
          <h3>Resolving Threads From Reply Headers</h3>
          <p>Every message carries its own id and optionally the id of the message it replied to. When a new email arrives, the client looks up the parent: if found, the new email inherits the parent&rsquo;s thread id. If not, the email starts a new thread rooted at itself. Because thread id is inherited transitively, an arbitrarily deep reply chain collapses to one stable identifier, so the entire conversation is retrievable with a single key.</p>
          <h3>Exclusive Routing In One Pass</h3>
          <p>On receipt the client walks its ordered filter rules and stops at the first match, giving each email exactly one destination folder. First-match-wins makes rule priority explicit and keeps an email from being duplicated across folders, while an unmatched email falls through to the inbox.</p>
          <ol>
            <li>Tokenize subject and body into an inverted index with per-field postings.</li>
            <li>Score a query by summing weighted token counts, subject above body.</li>
            <li>Resolve thread id by inheriting the parent&rsquo;s or starting fresh.</li>
            <li>Route by first matching rule, defaulting to the inbox.</li>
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
          <h3>Inbound Mail Receipt and Search Flow</h3>
          <ol>
            <li>An inbound email is received by the <code>EmailClient</code>.</li>
            <li>The message references/replies header chain is parsed to attach or instantiate a matching <code>threadId</code>.</li>
            <li>The body and subject are parsed into token indices inside the weighted <code>SearchIndex</code>.</li>
            <li>Registered filters analyze sender and subject strings to identify folder routing destinations.</li>
            <li>The email id is appended exclusively into the computed target folder lists.</li>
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
            Operating safely under concurrent read/write and indexing actions:
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: Using concurrent maps for indexes and mailbox entities to ensure parallel readers do not experience split-reads during background updates.</li>
            <li><strong>Search Query Isolation</strong>: Building search results compiles dynamic arrays, meaning query operations remain side-effect free and thread-safe.</li>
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
          <p>Clean reference designs demonstrating search token index and routing rules in Java, TypeScript, and Python.</p>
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
          <p>An email client blends full-text search, hierarchy, and rule-based routing, so it connects to other indexing and messaging designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/52-news-feed-ranker" className="content-internal-link">News Feed Ranker</Link> shares weighted multi-signal scoring and ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules</Link> is the contrast case, because it runs every rule and combines weighted scores instead of stopping at the first match.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/43-survey-monkey" className="content-internal-link">Survey Platform</Link> shares strategy-driven, configurable processing pipelines.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the filter rules that route incoming mail.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> creates the sender and subject filter strategies.</li>
          </ul>
        </div>
      ),
    },
  ],
};
