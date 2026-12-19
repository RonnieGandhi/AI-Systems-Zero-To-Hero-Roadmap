"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Quora (LLD)";
export const summary = "Design Quora's core Q&A features covering question creation, answer submission, topic taxonomy, expertise scoring, and a personalized question feed.";
export const category = "Search";
export const difficulty = 3;
export const keyFocus = "Topic Graph, Expertise Score";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Collectors;

enum AnswerStatus {
    DRAFT, PUBLISHED, FLAGGED
}

class User {
    private final String userId;
    private final String name;

    public User(String userId, String name) {
        this.userId = userId;
        this.name = name;
    }

    public String getUserId() { return userId; }
    public String getName() { return name; }
}

class Topic {
    private final String topicId;
    private final String name;
    private final String parentTopicId; // Optional parent topic for hierarchy

    public Topic(String topicId, String name, String parentTopicId) {
        this.topicId = topicId;
        this.name = name;
        this.parentTopicId = parentTopicId;
    }

    public String getTopicId() { return topicId; }
    public String getName() { return name; }
    public String getParentTopicId() { return parentTopicId; }
}

class Answer {
    private final String answerId;
    private final String questionId;
    private final String authorId;
    private final String content;
    private volatile int upvotes;
    private volatile int downvotes;
    private volatile AnswerStatus status;
    private final long createdAt;

    public Answer(String answerId, String questionId, String authorId, String content) {
        this.answerId = answerId;
        this.questionId = questionId;
        this.authorId = authorId;
        this.content = content;
        this.upvotes = 0;
        this.downvotes = 0;
        this.status = AnswerStatus.PUBLISHED;
        this.createdAt = System.currentTimeMillis();
    }

    public String getAnswerId() { return answerId; }
    public String getQuestionId() { return questionId; }
    public String getAuthorId() { return authorId; }
    public String getContent() { return content; }
    public int getUpvotes() { return upvotes; }
    public int getDownvotes() { return downvotes; }
    public AnswerStatus getStatus() { return status; }
    public long getCreatedAt() { return createdAt; }

    public synchronized void incrementUpvotes() { this.upvotes++; }
    public synchronized void incrementDownvotes() { this.downvotes++; }
    public void setStatus(AnswerStatus status) { this.status = status; }
}

class Question {
    private final String questionId;
    private final String title;
    private final String body;
    private final String authorId;
    private final List<String> topicIds;
    private volatile int views;
    private volatile int followerCount;
    private final List<Answer> answers;
    private final long createdAt;
    private volatile String duplicateOfId; // Pointer to primary question if duplicate

    public Question(String questionId, String title, String body, String authorId, List<String> topicIds) {
        this.questionId = questionId;
        this.title = title;
        this.body = body;
        this.authorId = authorId;
        this.topicIds = new ArrayList<>(topicIds);
        this.views = 0;
        this.followerCount = 1; // Author follows by default
        this.answers = new CopyOnWriteArrayList<>();
        this.createdAt = System.currentTimeMillis();
        this.duplicateOfId = null;
    }

    public String getQuestionId() { return questionId; }
    public String getTitle() { return title; }
    public String getBody() { return body; }
    public String getAuthorId() { return authorId; }
    public List<String> getTopicIds() { return topicIds; }
    public int getViews() { return views; }
    public int getFollowerCount() { return followerCount; }
    public List<Answer> getAnswers() { return answers; }
    public long getCreatedAt() { return createdAt; }
    public String getDuplicateOfId() { return duplicateOfId; }

    public synchronized void incrementViews() { this.views++; }
    public synchronized void incrementFollowers() { this.followerCount++; }
    public void setDuplicateOf(String primaryId) { this.duplicateOfId = primaryId; }
    public void addAnswer(Answer answer) { this.answers.add(answer); }
}

class TopicTaxonomy {
    private final Map<String, Topic> topics = new ConcurrentHashMap<>();
    private final Map<String, List<String>> childTopics = new ConcurrentHashMap<>();

    public void addTopic(Topic topic) {
        topics.put(topic.getTopicId(), topic);
        if (topic.getParentTopicId() != null) {
            childTopics.computeIfAbsent(topic.getParentTopicId(), k -> new CopyOnWriteArrayList<>())
                       .add(topic.getTopicId());
        }
    }

    public Topic getTopic(String topicId) {
        return topics.get(topicId);
    }

    public List<String> getChildren(String topicId) {
        return childTopics.getOrDefault(topicId, Collections.emptyList());
    }
}

class ExpertiseService {
    private final TopicTaxonomy taxonomy;
    private final Map<String, Map<String, List<Answer>>> userAnswersByTopic = new ConcurrentHashMap<>();
    private static final double DECAY_FACTOR = 0.5; // Expertise inherited from child topic decays by 50%
    private static final double SMOOTHING = 2.0;

    public ExpertiseService(TopicTaxonomy taxonomy) {
        this.taxonomy = taxonomy;
    }

    public void recordAnswerSubmission(Answer answer, List<String> topicIds) {
        String authorId = answer.getAuthorId();
        userAnswersByTopic.computeIfAbsent(authorId, k -> new ConcurrentHashMap<>());
        for (String topicId : topicIds) {
            userAnswersByTopic.get(authorId)
                             .computeIfAbsent(topicId, k -> new CopyOnWriteArrayList<>())
                             .add(answer);
        }
    }

    // Direct stats in a topic
    private double[] getDirectStats(String userId, String topicId) {
        Map<String, List<Answer>> topicAnswers = userAnswersByTopic.get(userId);
        if (topicAnswers == null) return new double[]{0, 0};
        List<Answer> answers = topicAnswers.get(topicId);
        if (answers == null) return new double[]{0, 0};

        int totalUpvotes = 0;
        int answersCount = 0;
        for (Answer ans : answers) {
            if (ans.getStatus() == AnswerStatus.PUBLISHED) {
                totalUpvotes += ans.getUpvotes();
                answersCount++;
            }
        }
        return new double[]{totalUpvotes, answersCount};
    }

    // Recursively aggregates upvotes and answer counts trickling up from subtopics
    private double[] aggregateStatsRecursive(String userId, String topicId) {
        double[] stats = getDirectStats(userId, topicId);
        double upvotes = stats[0];
        double answers = stats[1];

        List<String> children = taxonomy.getChildren(topicId);
        for (String childId : children) {
            double[] childStats = aggregateStatsRecursive(userId, childId);
            upvotes += childStats[0] * DECAY_FACTOR;
            answers += childStats[1] * DECAY_FACTOR;
        }

        return new double[]{upvotes, answers};
    }

    // Promotes quality over quantity: votes / (answers + smoothing)
    public double getExpertiseScore(String userId, String topicId) {
        double[] stats = aggregateStatsRecursive(userId, topicId);
        double upvotes = stats[0];
        double answers = stats[1];

        if (answers == 0) return 0.0;
        return upvotes / (answers + SMOOTHING);
    }
}

class DuplicateQuestionDetector {
    private static final double SIMILARITY_THRESHOLD = 0.6;

    public static boolean checkDuplicate(Question q1, Question q2) {
        double JaccardSim = calculateJaccardSimilarity(q1.getTitle(), q2.getTitle());
        return JaccardSim >= SIMILARITY_THRESHOLD;
    }

    private static double calculateJaccardSimilarity(String s1, String s2) {
        Set<String> set1 = tokenize(s1.toLowerCase());
        Set<String> set2 = tokenize(s2.toLowerCase());

        if (set1.isEmpty() && set2.isEmpty()) return 1.0;
        if (set1.isEmpty() || set2.isEmpty()) return 0.0;

        Set<String> intersection = new HashSet<>(set1);
        intersection.retainAll(set2);

        Set<String> union = new HashSet<>(set1);
        union.addAll(set2);

        return (double) intersection.size() / union.size();
    }

    private static Set<String> tokenize(String str) {
        String cleaned = str.replaceAll("[^a-zA-Z0-9\\\\s]", "");
        String[] tokens = cleaned.split("\\\\s+");
        return Arrays.stream(tokens)
                     .filter(t -> !t.isEmpty())
                     .collect(Collectors.toSet());
    }
}

class FeedService {
    private final List<Question> questions = new CopyOnWriteArrayList<>();
    private final ExpertiseService expertiseService;

    public FeedService(ExpertiseService expertiseService) {
        this.expertiseService = expertiseService;
    }

    public void addQuestion(Question question) {
        questions.add(question);
    }

    // Personalized feed of unanswered questions sorted by expertise matching and urgency
    public List<Question> getPersonalizedFeed(String userId, List<String> interestedTopicIds) {
        long now = System.currentTimeMillis();

        return questions.stream()
            .filter(q -> q.getDuplicateOfId() == null) // Skip duplicates
            .filter(q -> !q.getAuthorId().equals(userId)) // Skip own questions
            .filter(q -> q.getAnswers().stream().noneMatch(a -> a.getAuthorId().equals(userId))) // Skip if already answered
            .filter(q -> q.getTopicIds().stream().anyMatch(interestedTopicIds::contains)) // Match topics
            .sorted((q1, q2) -> {
                double score1 = calculateFeedScore(userId, q1, now);
                double score2 = calculateFeedScore(userId, q2, now);
                return Double.compare(score2, score1); // Descending order
            })
            .collect(Collectors.toList());
    }

    private double calculateFeedScore(String userId, Question question, long now) {
        // Calculate max expertise score among question's topics
        double maxExpertise = 0.0;
        for (String topicId : question.getTopicIds()) {
            maxExpertise = Math.max(maxExpertise, expertiseService.getExpertiseScore(userId, topicId));
        }

        // Urgency factor derived from followers, views and time elapsed
        double timeDeltaHours = (now - question.getCreatedAt()) / (1000.0 * 3600.0);
        double urgency = (question.getFollowerCount() * 3.0 + question.getViews() * 0.2) / Math.pow(timeDeltaHours + 2.0, 1.2);

        // Blend expertise alignment with general urgency
        return (maxExpertise * 10.0) + urgency;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA QUORA LLD SIMULATION ===");
        TopicTaxonomy taxonomy = new TopicTaxonomy();
        taxonomy.addTopic(new Topic("science", "Science", null));
        taxonomy.addTopic(new Topic("physics", "Physics", "science"));

        ExpertiseService expertise = new ExpertiseService(taxonomy);
        FeedService feed = new FeedService(expertise);

        User author = new User("user1", "Alice");
        User expert = new User("user2", "Bob");

        Question q1 = new Question("q-101", "What is quantum entanglement?", "Can someone explain...", "user1", Arrays.asList("physics"));
        q1.incrementViews();
        q1.incrementFollowers();
        feed.addQuestion(q1);

        // Bob publishes a physics answer and gets upvotes
        Answer a1 = new Answer("a-201", "q-101", "user2", "Entanglement is...");
        a1.incrementUpvotes();
        a1.incrementUpvotes(); // 2 upvotes
        expertise.recordAnswerSubmission(a1, Arrays.asList("physics"));
        q1.addAnswer(a1);

        // Check Bob's expertise in Physics and Science
        System.out.println("Bob's Physics Expertise: " + expertise.getExpertiseScore("user2", "physics"));
        System.out.println("Bob's Science Expertise (recursive decay): " + expertise.getExpertiseScore("user2", "science"));

        // Check duplicate detection
        Question q2 = new Question("q-102", "What is quantum entanglement?", "Same topic...", "user3", Arrays.asList("physics"));
        System.out.println("Duplicate Question Detected? " + DuplicateQuestionDetector.checkDuplicate(q1, q2));

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum AnswerStatus {
  DRAFT = "DRAFT",
  PUBLISHED = "PUBLISHED",
  FLAGGED = "FLAGGED"
}

export class User {
  constructor(public userId: string, public name: string) {}
}

export class Topic {
  constructor(
    public topicId: string,
    public name: string,
    public parentTopicId?: string
  ) {}
}

export class Answer {
  public upvotes: number = 0;
  public downvotes: number = 0;
  public status: AnswerStatus = AnswerStatus.PUBLISHED;
  public createdAt: number = Date.now();

  constructor(
    public answerId: string,
    public questionId: string,
    public authorId: string,
    public content: string
  ) {}
}

export class Question {
  public views: number = 0;
  public followerCount: number = 1;
  public answers: Answer[] = [];
  public createdAt: number = Date.now();
  public duplicateOfId?: string;

  constructor(
    public questionId: string,
    public title: string,
    public body: string,
    public authorId: string,
    public topicIds: string[]
  ) {}
}

export class TopicTaxonomy {
  private topics = new Map<string, Topic>();
  private childTopics = new Map<string, string[]>();

  public addTopic(topic: Topic): void {
    this.topics.set(topic.topicId, topic);
    if (topic.parentTopicId) {
      const children = this.childTopics.get(topic.parentTopicId) || [];
      children.push(topic.topicId);
      this.childTopics.set(topic.parentTopicId, children);
    }
  }

  public getTopic(topicId: string): Topic | undefined {
    return this.topics.get(topicId);
  }

  public getChildren(topicId: string): string[] {
    return this.childTopics.get(topicId) || [];
  }
}

export class ExpertiseService {
  private userAnswersByTopic = new Map<string, Map<string, Answer[]>>();
  private readonly DECAY_FACTOR = 0.5;
  private readonly SMOOTHING = 2.0;

  constructor(private taxonomy: TopicTaxonomy) {}

  public recordAnswerSubmission(answer: Answer, topicIds: string[]): void {
    const authorId = answer.authorId;
    if (!this.userAnswersByTopic.has(authorId)) {
      this.userAnswersByTopic.set(authorId, new Map());
    }
    const topicMap = this.userAnswersByTopic.get(authorId)!;

    for (const topicId of topicIds) {
      if (!topicMap.has(topicId)) {
        topicMap.set(topicId, []);
      }
      topicMap.get(topicId)!.push(answer);
    }
  }

  private getDirectStats(userId: string, topicId: string): [number, number] {
    const topicMap = this.userAnswersByTopic.get(userId);
    if (!topicMap) return [0, 0];
    const answers = topicMap.get(topicId);
    if (!answers) return [0, 0];

    let totalUpvotes = 0;
    let answersCount = 0;
    for (const ans of answers) {
      if (ans.status === AnswerStatus.PUBLISHED) {
        totalUpvotes += ans.upvotes;
        answersCount++;
      }
    }
    return [totalUpvotes, answersCount];
  }

  private aggregateStatsRecursive(userId: string, topicId: string): [number, number] {
    const [directUpvotes, directAnswers] = this.getDirectStats(userId, topicId);
    let upvotes = directUpvotes;
    let answers = directAnswers;

    const children = this.taxonomy.getChildren(topicId);
    for (const childId of children) {
      const [childUpvotes, childAnswers] = this.aggregateStatsRecursive(userId, childId);
      upvotes += childUpvotes * this.DECAY_FACTOR;
      answers += childAnswers * this.DECAY_FACTOR;
    }

    return [upvotes, answers];
  }

  public getExpertiseScore(userId: string, topicId: string): number {
    const [upvotes, answers] = this.aggregateStatsRecursive(userId, topicId);
    if (answers === 0) return 0;
    return upvotes / (answers + this.SMOOTHING);
  }
}

export class DuplicateQuestionDetector {
  private static readonly SIMILARITY_THRESHOLD = 0.6;

  public static checkDuplicate(q1: Question, q2: Question): boolean {
    const JaccardSim = this.calculateJaccardSimilarity(q1.title, q2.title);
    return JaccardSim >= this.SIMILARITY_THRESHOLD;
  }

  private static calculateJaccardSimilarity(s1: string, s2: string): number {
    const set1 = this.tokenize(s1.toLowerCase());
    const set2 = this.tokenize(s2.toLowerCase());

    if (set1.size === 0 && set2.size === 0) return 1.0;
    if (set1.size === 0 || set2.size === 0) return 0.0;

    const intersection = new Set<string>();
    for (const item of set1) {
      if (set2.has(item)) {
        intersection.add(item);
      }
    }

    const union = new Set([...set1, ...set2]);
    return intersection.size / union.size;
  }

  private static tokenize(str: string): Set<string> {
    const cleaned = str.replace(/[^a-zA-Z0-9\\s]/g, "");
    const tokens = cleaned.split(/\\s+/).filter(t => t.length > 0);
    return new Set(tokens);
  }
}

export class FeedService {
  private questions: Question[] = [];

  constructor(private expertiseService: ExpertiseService) {}

  public addQuestion(question: Question): void {
    this.questions.push(question);
  }

  public getPersonalizedFeed(userId: string, interestedTopicIds: string[]): Question[] {
    const now = Date.now();
    return this.questions
      .filter(q => !q.duplicateOfId)
      .filter(q => q.authorId !== userId)
      .filter(q => q.answers.every(a => a.authorId !== userId))
      .filter(q => q.topicIds.some(t => interestedTopicIds.includes(t)))
      .map(q => ({
        question: q,
        score: this.calculateFeedScore(userId, q, now)
      }))
      .sort((a, b) => b.score - a.score)
      .map(item => item.question);
  }

  private calculateFeedScore(userId: string, question: Question, now: number): number {
    let maxExpertise = 0;
    for (const topicId of question.topicIds) {
      maxExpertise = Math.max(maxExpertise, this.expertiseService.getExpertiseScore(userId, topicId));
    }

    const timeDeltaHours = (now - question.createdAt) / (1000 * 3600);
    const urgency = (question.followerCount * 3.0 + question.views * 0.2) / Math.pow(timeDeltaHours + 2.0, 1.2);

    return (maxExpertise * 10.0) + urgency;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS QUORA LLD DEMO ===");
  const taxonomy = new TopicTaxonomy();
  taxonomy.addTopic(new Topic("science", "Science"));
  taxonomy.addTopic(new Topic("physics", "Physics", "science"));

  const expertise = new ExpertiseService(taxonomy);
  const feed = new FeedService(expertise);

  const q1 = new Question("q-101", "What is quantum entanglement?", "Can someone explain...", "user1", ["physics"]);
  q1.views++;
  q1.followerCount++;
  feed.addQuestion(q1);

  const a1 = new Answer("a-201", "q-101", "user2", "Entanglement is...");
  a1.upvotes += 2;
  expertise.recordAnswerSubmission(a1, ["physics"]);
  q1.answers.push(a1);

  console.log("Bob's Physics Expertise: " + expertise.getExpertiseScore("user2", "physics"));
  console.log("Bob's Science Expertise (recursive decay): " + expertise.getExpertiseScore("user2", "science"));

  const q2 = new Question("q-102", "What is quantum entanglement?", "Same topic...", "user3", ["physics"]);
  console.log("Duplicate Question Detected? " + DuplicateQuestionDetector.checkDuplicate(q1, q2));
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import re
import threading
from enum import Enum
from typing import List, Dict, Set, Optional, Tuple

class AnswerStatus(Enum):
    DRAFT = "DRAFT"
    PUBLISHED = "PUBLISHED"
    FLAGGED = "FLAGGED"

class User:
    def __init__(self, user_id: str, name: str):
        self.user_id = user_id
        self.name = name

class Topic:
    def __init__(self, topic_id: str, name: str, parent_topic_id: Optional[str] = None):
        self.topic_id = topic_id
        self.name = name
        self.parent_topic_id = parent_topic_id

class Answer:
    def __init__(self, answer_id: str, question_id: str, author_id: str, content: str):
        self._lock = threading.RLock()
        self.answer_id = answer_id
        self.question_id = question_id
        self.author_id = author_id
        self.content = content
        self.upvotes = 0
        self.downvotes = 0
        self.status = AnswerStatus.PUBLISHED
        self.created_at = int(time.time() * 1000)

    def increment_upvotes(self) -> None:
        with self._lock:
            self.upvotes += 1

    def increment_downvotes(self) -> None:
        with self._lock:
            self.downvotes += 1

    def set_status(self, status: AnswerStatus) -> None:
        with self._lock:
            self.status = status

class Question:
    def __init__(self, question_id: str, title: str, body: str, author_id: str, topic_ids: List[str]):
        self._lock = threading.RLock()
        self.question_id = question_id
        self.title = title
        self.body = body
        self.author_id = author_id
        self.topic_ids = list(topic_ids)
        self.views = 0
        self.follower_count = 1
        self.answers: List[Answer] = []
        self.created_at = int(time.time() * 1000)
        self.duplicate_of_id: Optional[str] = None

    def increment_views(self) -> None:
        with self._lock:
            self.views += 1

    def increment_followers(self) -> None:
        with self._lock:
            self.follower_count += 1

    def set_duplicate_of(self, primary_id: str) -> None:
        with self._lock:
            self.duplicate_of_id = primary_id

    def add_answer(self, answer: Answer) -> None:
        with self._lock:
            self.answers.append(answer)

class TopicTaxonomy:
    def __init__(self):
        self._lock = threading.RLock()
        self.topics: Dict[str, Topic] = {}
        self.child_topics: Dict[str, List[str]] = {}

    def add_topic(self, topic: Topic) -> None:
        with self._lock:
            self.topics[topic.topic_id] = topic
            if topic.parent_topic_id:
                if topic.parent_topic_id not in self.child_topics:
                    self.child_topics[topic.parent_topic_id] = []
                self.child_topics[topic.parent_topic_id].append(topic.topic_id)

    def get_topic(self, topic_id: str) -> Optional[Topic]:
        with self._lock:
            return self.topics.get(topic_id)

    def get_children(self, topic_id: str) -> List[str]:
        with self._lock:
            return list(self.child_topics.get(topic_id, []))

class ExpertiseService:
    def __init__(self, taxonomy: TopicTaxonomy):
        self.taxonomy = taxonomy
        self._lock = threading.RLock()
        self.user_answers_by_topic: Dict[str, Dict[str, List[Answer]]] = {}
        self.DECAY_FACTOR = 0.5
        self.SMOOTHING = 2.0

    def record_answer_submission(self, answer: Answer, topic_ids: List[str]) -> None:
        with self._lock:
            author_id = answer.author_id
            if author_id not in self.user_answers_by_topic:
                self.user_answers_by_topic[author_id] = {}
            topic_map = self.user_answers_by_topic[author_id]

            for topic_id in topic_ids:
                if topic_id not in topic_map:
                    topic_map[topic_id] = []
                topic_map[topic_id].append(answer)

    def _get_direct_stats(self, user_id: str, topic_id: str) -> Tuple[int, int]:
        with self._lock:
            topic_map = self.user_answers_by_topic.get(user_id)
            if not topic_map:
                return 0, 0
            answers = topic_map.get(topic_id)
            if not answers:
                return 0, 0

            total_upvotes = 0
            answers_count = 0
            for ans in answers:
                with ans._lock:
                    if ans.status == AnswerStatus.PUBLISHED:
                        total_upvotes += ans.upvotes
                        answers_count += 1
            return total_upvotes, answers_count

    def _aggregate_stats_recursive(self, user_id: str, topic_id: str) -> Tuple[float, float]:
        with self._lock:
            direct_upvotes, direct_answers = self._get_direct_stats(user_id, topic_id)
            upvotes = float(direct_upvotes)
            answers = float(direct_answers)

            children = self.taxonomy.get_children(topic_id)
            for child_id in children:
                child_upvotes, child_answers = self._aggregate_stats_recursive(user_id, child_id)
                upvotes += child_upvotes * self.DECAY_FACTOR
                answers += child_answers * self.DECAY_FACTOR

            return upvotes, answers

    def get_expertise_score(self, user_id: str, topic_id: str) -> float:
        with self._lock:
            upvotes, answers = self._aggregate_stats_recursive(user_id, topic_id)
            if answers == 0.0:
                return 0.0
            return upvotes / (answers + self.SMOOTHING)

class DuplicateQuestionDetector:
    SIMILARITY_THRESHOLD = 0.6

    @classmethod
    def check_duplicate(cls, q1: Question, q2: Question) -> bool:
        jaccard_sim = cls._calculate_jaccard_similarity(q1.title, q2.title)
        return jaccard_sim >= cls.SIMILARITY_THRESHOLD

    @classmethod
    def _calculate_jaccard_similarity(cls, s1: str, s2: str) -> float:
        set1 = cls._tokenize(s1.lower())
        set2 = cls._tokenize(s2.lower())

        if not set1 and not set2:
            return 1.0
        if not set1 or not set2:
            return 0.0

        intersection = set1.intersection(set2)
        union = set1.union(set2)
        return len(intersection) / len(union)

    @classmethod
    def _tokenize(cls, s: str) -> Set[str]:
        cleaned = re.sub(r'[^a-z0-9\\s]', '', s)
        tokens = cleaned.split()
        return set(t for t in tokens if t)

class FeedService:
    def __init__(self, expertise_service: ExpertiseService):
        self.expertise_service = expertise_service
        self._lock = threading.RLock()
        self.questions: List[Question] = []

    def add_question(self, question: Question) -> None:
        with self._lock:
            self.questions.append(question)

    def get_personalized_feed(self, user_id: str, interested_topic_ids: List[str]) -> List[Question]:
        with self._lock:
            now = int(time.time() * 1000)
            
            filtered = []
            for q in self.questions:
                with q._lock:
                    if q.duplicate_of_id:
                        continue
                    if q.author_id == user_id:
                        continue
                    if any(a.author_id == user_id for a in q.answers):
                        continue
                    if not any(t in interested_topic_ids for t in q.topic_ids):
                        continue
                    filtered.append(q)

            scored = []
            for q in filtered:
                score = self._calculate_feed_score(user_id, q, now)
                scored.append((q, score))

            scored.sort(key=lambda item: item[1], reverse=True)
            return [item[0] for item in scored]

    def _calculate_feed_score(self, user_id: str, question: Question, now: int) -> float:
        with self._lock:
            max_expertise = 0.0
            with question._lock:
                topic_ids = list(question.topic_ids)
            for topic_id in topic_ids:
                max_expertise = max(max_expertise, self.expertise_service.get_expertise_score(user_id, topic_id))

            with question._lock:
                follower_count = question.follower_count
                views = question.views
                created_at = question.created_at

            time_delta_hours = (now - created_at) / (1000.0 * 3600.0)
            urgency = (follower_count * 3.0 + views * 0.2) / ((time_delta_hours + 2.0) ** 1.2)

            return (max_expertise * 10.0) + urgency

if __name__ == "__main__":
    print("=== PYTHON QUORA LLD SIMULATION ===")
    taxonomy = TopicTaxonomy()
    taxonomy.add_topic(Topic("science", "Science"))
    taxonomy.add_topic(Topic("physics", "Physics", "science"))

    expertise = ExpertiseService(taxonomy)
    feed = FeedService(expertise)

    q1 = Question("q-101", "What is quantum entanglement?", "Can someone explain...", "user1", ["physics"])
    q1.increment_views()
    q1.increment_followers()
    feed.add_question(q1)

    a1 = Answer("a-201", "q-101", "user2", "Entanglement is...")
    a1.increment_upvotes()
    a1.increment_upvotes()
    expertise.record_answer_submission(a1, ["physics"])
    q1.add_answer(a1)

    print("Bob's Physics Expertise: " + str(expertise.get_expertise_score("user2", "physics")))
    print("Bob's Science Expertise (recursive decay): " + str(expertise.get_expertise_score("user2", "science")))

    q2 = Question("q-102", "What is quantum entanglement?", "Same topic...", "user3", ["physics"])
    print("Duplicate Question Detected? " + str(DuplicateQuestionDetector.check_duplicate(q1, q2)))
    print("=== END OF PYTHON SIMULATION ===")
`;

// Helper interfaces for Simulator React State
interface SimUser {
  id: string;
  name: string;
  interestedTopics: string[];
}

interface SimTopic {
  id: string;
  name: string;
  parentId?: string;
}

interface SimAnswer {
  id: string;
  questionId: string;
  authorId: string;
  content: string;
  upvotes: number;
  createdAt: number;
}

interface SimQuestion {
  id: string;
  title: string;
  body: string;
  authorId: string;
  topicIds: string[];
  views: number;
  followerCount: number;
  answers: SimAnswer[];
  createdAt: number; // offset hours
  duplicateOfId?: string;
}

export const content: ProblemContent = {
  slug: "83-quora-lld",
  quickCard: {
    kind: "lld",
    entities: [
      "TopicTaxonomy",
      "Topic",
      "Question",
      "Answer",
      "ExpertiseService",
      "FeedService",
      "DuplicateQuestionDetector",
    ],
    patterns: [
      { pattern: "Dependency Injection", where: "`ExpertiseService` receives its `TopicTaxonomy` and `FeedService` receives its `ExpertiseService` through constructors." },
      { pattern: "Single Responsibility", where: "Tokenizing, tree traversal, vote math and feed priority live in separate classes." },
    ],
    keyIdea: "Expertise flows up the topic tree. A parent adds each child's upvotes and answers times 0.5 per hop, then scores `upvotes / (answers + smoothing)` so one lucky answer cannot mint an expert. Feed rank is max expertise times 10 plus urgency.",
    hazard: "Concurrent answers and upvotes on one question. `Question.answers` is a `CopyOnWriteArrayList` so the already-answered filter never throws mid-write, and counters are `volatile` with `synchronized` increments so no upvote is lost.",
    extensions: [
      "Add a cosine similarity strategy over embeddings so duplicates are caught beyond word overlap.",
      "Pre-aggregate per-topic upvote stats so feed ranking skips the recursion for every question.",
      "Fold `Answer.downvotes` into the expertise numerator, since the field exists but is unused today.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "What happens if someone adds a topic whose parent chain loops back to itself?",
        answer: "TopicTaxonomy.addTopic checks nothing. It does not require the parent to exist and it does not look for cycles. Once a loop exists, ExpertiseService.aggregateStatsRecursive follows getChildren forever and the thread dies with a StackOverflowError on the first expertise request. Reject the add by walking up the parent chain before inserting, or pass a visited set through the recursion. Because Topic.parentTopicId is final, moving a topic means replacing it and fixing the childTopics lists in the same step.",
        level: "staff",
      },
      {
        question: "FeedService sorts with a comparator that calls calculateFeedScore. What is wrong with that?",
        answer: "The comparator recomputes both scores on every comparison, and each score walks the topic tree through ExpertiseService.getExpertiseScore for every topic on the question. That multiplies the work by n log n. Worse, votes and views keep changing, so a score can move during the sort. Java's sort can then throw a comparison contract error. Score each question once into a small holder, sort the holders, and then return the questions. The cost is one extra list.",
        level: "staff",
      },
      {
        question: "One user upvotes the same answer 100 times. What stops them?",
        answer: "Nothing. Answer.incrementUpvotes takes no voter id, so the synchronized increment just adds one. The method is thread safe but not fair, and the inflated count feeds straight into ExpertiseService. Store a map from user id to vote inside Answer or a VoteService, and use put or compute so the swap from none to up, or up to down, adjusts both counters in one atomic step. The cost is memory per vote, which is why large systems keep it in a store.",
        level: "senior",
      },
      {
        question: "Make downvotes reduce expertise. Where does the change go?",
        answer: "Only ExpertiseService.getDirectStats, because it sums Answer.getUpvotes for published answers. Answer already keeps a downvotes counter and getDownvotes, so use a net value such as upvotes minus downvotes, clamped at zero per answer so one pile on does not create a negative score. The recursion and the smoothing formula are untouched. The catch is that the quick card, the feed and the tests all assume upvotes only, so expected scores change.",
        level: "senior",
      },
      {
        question: "DuplicateQuestionDetector is static. How do you plug in a cosine similarity over embeddings, and who calls it?",
        answer: "Nothing in FeedService or Question calls checkDuplicate. A caller must compare pairs and then call Question.setDuplicateOf by hand, and a static class cannot be swapped. Turn it into an interface with a similarity method, inject it into a QuestionService that runs on post, and narrow candidates first with a token index so you do not compare against every question. The cost is a stale index and a duplicate being marked after answers already exist.",
        level: "senior",
      },
      {
        question: "How do you test the expertise decay and the smoothing, and the urgency term in the feed?",
        answer: "For expertise, build science, physics and quantum topics and give a user one answer with 4 upvotes in quantum, then assert physics gets half the weight and science a quarter, with smoothing 2 in the divisor. Compare one answer with 100 upvotes against ten answers with 5 upvotes each to show the quality over volume rule. The urgency term reads System.currentTimeMillis and Question.createdAt, so add a clock parameter or a createdAt constructor to test the time decay.",
        level: "senior",
      },
      {
        question: "Ten times more questions and users. What is slow, and what do you pre compute?",
        answer: "getPersonalizedFeed scans every question in the CopyOnWriteArrayList and, for each match, ExpertiseService rescans every answer a user wrote in every topic of that question. Keep a per user and per topic running upvote and answer total, updated when an answer is published or voted, and keep an index from topic to questions. The cost is that votes now write to several places and the totals can lag, so a feed may show slightly old expertise. Across many processes the counters need a shared store.",
        level: "staff",
      },
    ],
  },
  title: "Quora (LLD)",
  order: 83,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Requirements (In-Scope)</h3>
            <ul>
              <li><strong>Topic Taxonomy Hierarchy</strong>: A parent-child topic taxonomy where a user's expertise on subtopics recursively trickles up to parent topics.</li>
              <li><strong>Smoothing Expertise Scoring</strong>: Promotes answer quality over volume using the formula <code>upvotes / (answers + smoothing)</code>.</li>
              <li><strong>Urgent Personalized Feeds</strong>: Compiles and ranks questions the reader has not answered, blending the reader's best topic expertise with an urgency term built from followers, views and age.</li>
              <li><strong>Soliciting Target Experts</strong>: The interactive simulator ranks community writers by topic expertise to suggest who should answer a question. The code blueprint exposes the same score through <code>getExpertiseScore</code>.</li>
              <li><strong>Duplicate Detection</strong>: Compares two titles with Jaccard matching so a caller can flag one as a duplicate. The feed skips any question whose <code>duplicateOfId</code> is set.</li>
            </ul>
          </section>
          <section>
            <h3>System Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Rich Text Processing</strong>: Out-of-scope; we model content as sanitized raw string formats.</li>
              <li><strong>Real-time Live WebSocket Feeds</strong>: Replaced by stateful periodic pagination fetches to focus on LLD scoring calculations.</li>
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
          <p>Questions and answers hang off a topic taxonomy, while the expertise and feed services read that graph to score authors and rank questions, and a detector screens for duplicates. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Quora (LLD)  ·  UML Class Diagram
========================================================================================================================

                                  ┌───────────────────────────────────────────┐
                                  │               TopicTaxonomy               │
                                  ├───────────────────────────────────────────┤
                                  │ - topics: Map<String, Topic>              │
                                  │ - childTopics: Map<String, List<String>>  │
                                  ├───────────────────────────────────────────┤
                                  │ + addTopic(topic)                         │
                                  │ + getChildren(topicId)                    │
                                  └─────────────────────┬─────────────────────┘
                                                        │
                ┌──────────────────────────────────────┬┴────────────────────────────────────────┐
                │ tree of topics                       │ tagged by                               │ holds answers
                ▼                                      ▼                                         ▼
  ┌──────────────────────────┐      ┌────────────────────────────────────┐      ┌─────────────────────────────────┐
  │          Topic           │      │              Question              │      │             Answer              │
  ├──────────────────────────┤      ├────────────────────────────────────┤      ├─────────────────────────────────┤
  │ - topicId, name: String  │      │ - questionId, title, body: String  │      │ - answerId, questionId: String  │
  │ - parentTopicId: String  │      │ - topicIds: List<String>           │      │ - authorId, content: String     │
  └──────────────────────────┘      │ - answers: List<Answer>            │      │ - upvotes, downvotes: int       │
                                    │ - views, followerCount: int        │      │ - status: AnswerStatus          │
                                    │ - duplicateOfId: String            │      └─────────────────────────────────┘
                                    └────────────────────────────────────┘
                                                        services read the topic graph and Q&A
                                ┌───────────────────────┴────────────────────────────────────┬────────────────────────────────────────────────────┐
                                │                                                            │                                                    │
                                ▼                                                            ▼                                                    ▼
  ┌──────────────────────────────────────────────────────────┐     ┌──────────────────────────────────────────────────┐     ┌──────────────────────────────────────────┐
  │                     ExpertiseService                     │     │                   FeedService                    │     │                 «static»                 │
  ├──────────────────────────────────────────────────────────┤     ├──────────────────────────────────────────────────┤     │        DuplicateQuestionDetector         │
  │ - taxonomy: TopicTaxonomy                                │     │ - questions: List<Question>                      │     ├──────────────────────────────────────────┤
  │ - userAnswersByTopic: Map<..>                            │     │ - expertiseService: ExpertiseService             │     │ - SIMILARITY_THRESHOLD: double           │
  │ - DECAY_FACTOR, SMOOTHING: double                        │     ├──────────────────────────────────────────────────┤     ├──────────────────────────────────────────┤
  ├──────────────────────────────────────────────────────────┤     │ + getPersonalizedFeed(user, topics)              │     │ + checkDuplicate(q1, q2)  «AHA Jaccard»  │
  │ + getExpertiseScore(user, topic)  «AHA recursive decay»  │     │ - calculateFeedScore(..)  «expertise + urgency»  │     └──────────────────────────────────────────┘
  │ - aggregateStatsRecursive(..)                            │     └──────────────────────────────────────────────────┘
  └──────────────────────────────────────────────────────────┘

  AHA: expertise rolls UP the topic tree: direct upvotes + (child upvotes * DECAY per hop). Final score = upvotes /
  (answers + SMOOTHING) so one lucky answer cannot fake an expert. Duplicates caught by set Jaccard = |A∩B| / |A∪B|.
  Feed score = maxExpertise*10 + (followers*3 + views*0.2) / (hours+2)^1.2 ; fresh matching questions rise, stale ones sink.

  Legend:   ──▶ association    «static» stateless engine    recursion = parent aggregates children
`} />
          <ul>
            <li><strong>TopicTaxonomy</strong>: Holds the parent-child tree so expertise on a subtopic cascades up to its parents with a decay factor.</li>
            <li><strong>ExpertiseService</strong>: Aggregates direct and recursive upvote counts, dividing by answers plus a smoothing term to reward quality over volume.</li>
            <li><strong>FeedService and DuplicateQuestionDetector</strong>: Rank unanswered questions by expertise and urgency, and screen new titles with Jaccard similarity.</li>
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
            <li><strong>Dependency Injection</strong>: <code>ExpertiseService</code> takes its <code>TopicTaxonomy</code> and <code>FeedService</code> takes its <code>ExpertiseService</code> through constructors, so each can be tested with a stub.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates tokenization, topic tree storage, upvote calculations, and feed priority logic into separate classes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Recursive Expertise Rollup, Jaccard Dedup & Feed Ranking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three algorithms define the quality of the experience: how expertise flows through a topic tree, how near-duplicate questions are caught, and how the feed decides what to show first.</p>
          <h3>Recursive Expertise With Decayed Rollup</h3>
          <p>Expertise is not isolated to one tag. Answering well on a child topic should count toward the parent, but less than direct evidence. The service aggregates a user's upvotes and answer counts for a topic, then recursively pulls each child's stats in, multiplied by a decay factor per hop. The aha moment is the smoothing term in the final score: dividing upvotes by answers plus a small constant stops a single lucky answer from minting an instant expert, rewarding consistent quality over raw volume.</p>
          <h3>Jaccard Duplicate Detection</h3>
          <p>When a new question arrives, its title is tokenized into a set of words and compared against an existing title by Jaccard similarity, the size of the intersection over the size of the union. Working on sets makes the check order-independent and cheap, and a threshold of 0.6 decides whether the pair counts as duplicates. The detector only answers the yes or no question, so the caller decides whether to call <code>setDuplicateOf</code> on the newer question. This keeps the same question from fragmenting answers across near-identical posts.</p>
          <h3>Blended Feed Ranking</h3>
          <p>The feed first filters out duplicates, the user's own questions, anything they already answered, and questions outside their interested topics, then scores the rest. The score blends the user's maximum expertise across the question's topics with an urgency term built from followers and views divided by an age penalty. Fresh, well-followed questions that match the reader's strengths rise to the top, while stale ones sink as the time factor grows.</p>
          <ol>
            <li>Aggregate direct stats, then fold in child stats with per-hop decay.</li>
            <li>Smooth the ratio so volume alone cannot fake expertise.</li>
            <li>Screen new titles with set-based Jaccard similarity.</li>
            <li>Rank the feed by expertise match blended with time-decayed urgency.</li>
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
          <h3>Expertise Trickling & Personalized Feed Workflows</h3>
          <ol>
            <li><strong>Cascaded Score Calculations</strong>:
              <ol type="a">
                <li>A reader upvotes an answer in child topic <code>TypeScript</code>.</li>
                <li>The system adds to the author's direct upvote counts for <code>TypeScript</code>.</li>
                <li>When computing expertise for parent topic <code>Programming</code> or grandparent <code>Technology</code>, the system queries child statistics recursively, applying a 50% decay factor per hop: <code>childScore * 0.5</code>.</li>
              </ol>
            </li>
            <li><strong>Feed Ranking Score</strong>:
              <ol type="a">
                <li>Load all questions the user has not answered that match their interested topics and are not marked as duplicates.</li>
                <li>Calculate urgency weight with <code>{"(followers * 3.0 + views * 0.2) / (hoursElapsed + 2.0)^1.2"}</code>.</li>
                <li>Fetch maximum user expertise across all topics tagged on the question.</li>
                <li>Compute final rank: <code>(maxExpertise * 10) + urgency</code>.</li>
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
            Answers and votes arrive while feeds are being built, so each shared structure has a specific guard. The Java blueprint uses the strongest guards, the Python blueprint uses reentrant locks, and the TypeScript blueprint relies on the single-threaded event loop.
          </p>
          <ul>
            <li><strong>CopyOnWriteArrayList for Answers</strong>: Allows concurrent iteration of answers when checking if a user has answered a question, ensuring zero concurrent modification errors during writes.</li>
            <li><strong>Atomic Vote Increments</strong>: In Java the counters are <code>volatile</code> and the increment methods are <code>synchronized</code>, so no upvote is lost when users upvote the same answer together. In Python each <code>Answer</code> and <code>Question</code> has its own lock.</li>
            <li><strong>Concurrent Maps and Services</strong>: Java keeps topics and per-user answers in <code>ConcurrentHashMap</code> and <code>CopyOnWriteArrayList</code>, while the Python services hold a reentrant lock around reads and writes. Expertise is recomputed on every feed request, so there is no cache to invalidate.</li>
            <li><strong>Known Limitation</strong>: Scores read counters that can change mid-request, so a feed is a consistent snapshot of the structure but not of every vote count.</li>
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
          <p>Production reference implementations demonstrating topic hierarchy structures, trickled expertise scores, duplicate detection, and feed ranks in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>Quora blends a topic hierarchy, recursive expertise scoring, duplicate detection, and a ranked feed, so it connects to other content and ranking designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/82-tinder-advanced" className="content-internal-link">Tinder Advanced (Elo/Glicko)</Link> shares score-driven candidate ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/84-video-rec-engine" className="content-internal-link">Video Recommendation Engine</Link> shares personalized feed generation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/88-review-system" className="content-internal-link">Review System</Link> shares upvote aggregation and quality scoring.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps tree storage, expertise math, duplicate checks and feed ranking in separate classes.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Interactive Simulator Component
function Simulator() {
  const [users, setUsers] = useState<SimUser[]>([
    { id: "u1", name: "Alice (Typescript Expert)", interestedTopics: ["tech", "programming", "ts"] },
    { id: "u2", name: "Bob (Java Developer)", interestedTopics: ["tech", "programming", "java"] },
    { id: "u3", name: "Charlie (DevOps Engineer)", interestedTopics: ["tech", "devops", "k8s"] },
    { id: "u4", name: "Dave (Novice)", interestedTopics: ["tech"] },
  ]);

  const [topics, setTopics] = useState<SimTopic[]>([
    { id: "tech", name: "Technology" },
    { id: "programming", name: "Programming", parentId: "tech" },
    { id: "ts", name: "TypeScript", parentId: "programming" },
    { id: "java", name: "Java", parentId: "programming" },
    { id: "devops", name: "DevOps", parentId: "tech" },
    { id: "k8s", name: "Kubernetes", parentId: "devops" },
  ]);

  const [questions, setQuestions] = useState<SimQuestion[]>([
    {
      id: "q1",
      title: "How to handle memory leaks in TypeScript?",
      body: "I am seeing memory leak issues when using closures in Node.js TypeScript projects. What are the best practices?",
      authorId: "u2",
      topicIds: ["ts", "programming"],
      views: 120,
      followerCount: 8,
      createdAt: 5, // 5 hours ago
      answers: [
        {
          id: "a1",
          questionId: "q1",
          authorId: "u1",
          content: "Use weak references (WeakMap/WeakSet) and ensure that you clean up event listeners inside lifecycle hooks.",
          upvotes: 6,
          createdAt: Date.now(),
        }
      ]
    },
    {
      id: "q2",
      title: "What is Garbage Collection in Java?",
      body: "Can anyone explain how G1GC works compared to ZGC?",
      authorId: "u1",
      topicIds: ["java", "programming"],
      views: 80,
      followerCount: 4,
      createdAt: 2, // 2 hours ago
      answers: []
    },
    {
      id: "q3",
      title: "How to configure ingress in Kubernetes?",
      body: "I am struggling to set up Nginx ingress controller in my minikube cluster.",
      authorId: "u1",
      topicIds: ["k8s", "devops"],
      views: 45,
      followerCount: 2,
      createdAt: 1, // 1 hour ago
      answers: []
    }
  ]);

  // Form states
  const [selectedFeedUserId, setSelectedFeedUserId] = useState("u1");
  const [newQuestionTitle, setNewQuestionTitle] = useState("");
  const [newQuestionBody, setNewQuestionBody] = useState("");
  const [newQuestionAuthorId, setNewQuestionAuthorId] = useState("u2");
  const [newQuestionTopicIds, setNewQuestionTopicIds] = useState(["ts"]);

  const [newAnswerContent, setNewAnswerContent] = useState("");
  const [newAnswerAuthorId, setNewAnswerAuthorId] = useState("u1");
  const [answeringQuestionId, setAnsweringQuestionId] = useState("q2");

  const [newTopicName, setNewTopicName] = useState("");
  const [newTopicParentId, setNewTopicParentId] = useState("");

  const [simulatedTimeOffset, setSimulatedTimeOffset] = useState<number>(0);

  // Helper: Tokenize & Similarity Check (Jaccard)
  const JaccardScore = (title1: string, title2: string) => {
    const tokenize = (s: string) => {
      const cleaned = s.replace(/[^a-zA-Z0-9\s]/g, "").toLowerCase();
      return new Set(cleaned.split(/\s+/).filter(t => t.length > 0));
    };
    const s1 = tokenize(title1);
    const s2 = tokenize(title2);
    if (s1.size === 0 && s2.size === 0) return 1.0;
    if (s1.size === 0 || s2.size === 0) return 0.0;
    const intersection = new Set([...s1].filter(x => s2.has(x)));
    const union = new Set([...s1, ...s2]);
    return intersection.size / union.size;
  };

  // Find duplicates of new title dynamically
  const potentialDuplicates = useMemo(() => {
    if (!newQuestionTitle.trim()) return [];
    return questions
      .filter(q => !q.duplicateOfId)
      .map(q => ({
        question: q,
        score: JaccardScore(newQuestionTitle, q.title)
      }))
      .filter(item => item.score >= 0.3)
      .sort((a, b) => b.score - a.score);
  }, [newQuestionTitle, questions]);

  // Recursively calculate subtopic answers & upvotes for a user
  const getDirectStats = (userId: string, topicId: string): { upvotes: number; answers: number } => {
    let directUpvotes = 0;
    let directAnswers = 0;

    questions.forEach(q => {
      if (q.topicIds.includes(topicId)) {
        q.answers.forEach(ans => {
          if (ans.authorId === userId) {
            directUpvotes += ans.upvotes;
            directAnswers += 1;
          }
        });
      }
    });

    return { upvotes: directUpvotes, answers: directAnswers };
  };

  const getRecursiveStats = (userId: string, topicId: string): { upvotes: number; answers: number } => {
    const direct = getDirectStats(userId, topicId);
    let upvotes = direct.upvotes;
    let answers = direct.answers;

    // Get subtopics
    const children = topics.filter(t => t.parentId === topicId);
    children.forEach(child => {
      const childStats = getRecursiveStats(userId, child.id);
      upvotes += childStats.upvotes * 0.5; // decay 50%
      answers += childStats.answers * 0.5;
    });

    return { upvotes, answers };
  };

  // Calculate Expertise score
  const getExpertiseScore = (userId: string, topicId: string): number => {
    const { upvotes, answers } = getRecursiveStats(userId, topicId);
    if (answers === 0) return 0.0;
    const smoothing = 2.0;
    return upvotes / (answers + smoothing);
  };

  // Solicitation Expert suggestions for a question
  const getSuggestedExperts = (questionId: string) => {
    const question = questions.find(q => q.id === questionId);
    if (!question) return [];

    return users
      .filter(u => u.id !== question.authorId)
      .map(u => {
        let maxScore = 0;
        let bestTopic = "";
        question.topicIds.forEach(tid => {
          const score = getExpertiseScore(u.id, tid);
          if (score > maxScore) {
            maxScore = score;
            bestTopic = topics.find(t => t.id === tid)?.name || tid;
          }
        });
        return { user: u, score: maxScore, bestTopic };
      })
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);
  };

  // Personalized Feed Generator
  const personalizedFeed = useMemo(() => {
    const user = users.find(u => u.id === selectedFeedUserId);
    if (!user) return [];

    const nowOffset = simulatedTimeOffset;

    return questions
      .filter(q => !q.duplicateOfId)
      .filter(q => q.authorId !== selectedFeedUserId)
      .filter(q => q.answers.every(a => a.authorId !== selectedFeedUserId))
      .filter(q => q.topicIds.some(t => user.interestedTopics.includes(t)))
      .map(q => {
        // Calculate max expertise in the question's topics
        let maxExpertise = 0;
        q.topicIds.forEach(tid => {
          maxExpertise = Math.max(maxExpertise, getExpertiseScore(selectedFeedUserId, tid));
        });

        // Time calculations with simulated aging
        const hoursElapsed = Math.max(0.1, q.createdAt + nowOffset);
        const urgency = (q.followerCount * 3.0 + q.views * 0.2) / Math.pow(hoursElapsed + 2.0, 1.2);
        const score = (maxExpertise * 10.0) + urgency;

        return { question: q, score, urgency, maxExpertise };
      })
      .sort((a, b) => b.score - a.score);
  }, [questions, selectedFeedUserId, users, simulatedTimeOffset]);

  // Handlers
  const handleAddTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicName.trim()) return;
    const newId = newTopicName.toLowerCase().replace(/\s+/g, "-");
    if (topics.some(t => t.id === newId)) return;

    setTopics(prev => [
      ...prev,
      {
        id: newId,
        name: newTopicName,
        parentId: newTopicParentId ? newTopicParentId : undefined,
      }
    ]);
    setNewTopicName("");
  };

  const handlePostQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestionTitle.trim()) return;

    const newQ: SimQuestion = {
      id: "q-" + Date.now(),
      title: newQuestionTitle,
      body: newQuestionBody,
      authorId: newQuestionAuthorId,
      topicIds: newQuestionTopicIds,
      views: 0,
      followerCount: 1,
      answers: [],
      createdAt: 0, // current relative time
    };

    setQuestions(prev => [newQ, ...prev]);
    setNewQuestionTitle("");
    setNewQuestionBody("");
  };

  const handleMergeDuplicate = (targetQId: string, primaryQId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === targetQId ? { ...q, duplicateOfId: primaryQId } : q))
    );
  };

  const handleAddAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnswerContent.trim()) return;

    const newAns: SimAnswer = {
      id: "ans-" + Date.now(),
      questionId: answeringQuestionId,
      authorId: newAnswerAuthorId,
      content: newAnswerContent,
      upvotes: 0,
      createdAt: Date.now(),
    };

    setQuestions(prev =>
      prev.map(q => {
        if (q.id === answeringQuestionId) {
          return { ...q, answers: [...q.answers, newAns] };
        }
        return q;
      })
    );
    setNewAnswerContent("");
  };

  const handleUpvoteAnswer = (questionId: string, answerId: string) => {
    setQuestions(prev =>
      prev.map(q => {
        if (q.id === questionId) {
          return {
            ...q,
            answers: q.answers.map(ans =>
              ans.id === answerId ? { ...ans, upvotes: ans.upvotes + 1 } : ans
            )
          };
        }
        return q;
      })
    );
  };

  const handleFollowQuestion = (questionId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === questionId ? { ...q, followerCount: q.followerCount + 1 } : q))
    );
  };

  const handleViewQuestion = (questionId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === questionId ? { ...q, views: q.views + 10 } : q))
    );
  };

  return (
    <div className="simulator-box" style={{
      padding: "20px",
      background: "rgba(30, 30, 45, 0.6)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      fontFamily: "system-ui, sans-serif"
    }}>
      <h2 style={{ color: "#fff", marginBottom: "15px", display: "flex", alignItems: "center", gap: "10px" }}>
        <span>❖</span> Quora Engine Interactive Simulator
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Simulate real-time post creations, answers, recursive subtopic hierarchy updates, and Jaccard-based duplicates.
      </p>

      {/* Grid Panels */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "20px" }}>

        {/* Left Side: Creation Forms & Stats */}
        <div className="stack-md" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Topic Hierarchy Manager */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>1. Add Topic to Taxonomy</h4>
            <form onSubmit={handleAddTopic} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <input
                type="text"
                placeholder="Topic Name (e.g. Kotlin)"
                value={newTopicName}
                onChange={e => setNewTopicName(e.target.value)}
                style={{
                  flex: "1",
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              />
              <select
                value={newTopicParentId}
                onChange={e => setNewTopicParentId(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              >
                <option value="">No Parent</option>
                {topics.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button type="submit" className="button" style={{ padding: "6px 12px", background: "#38bdf8", color: "#000", border: "none", borderRadius: "6px", cursor: "pointer", fontWeight: "bold" }}>
                Add
              </button>
            </form>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "12px" }}>
              {topics.map(t => {
                const parent = topics.find(pt => pt.id === t.parentId);
                return (
                  <span key={t.id} style={{
                    fontSize: "0.75rem",
                    padding: "4px 8px",
                    background: "rgba(255,255,255,0.06)",
                    borderRadius: "4px",
                    color: "#cbd5e1"
                  }}>
                    {t.name} {parent ? `(parent: ${parent.name})` : ""}
                  </span>
                );
              })}
            </div>
          </div>

          {/* User Profile Expertise Scoring */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>2. Calculated Topic Expertise Scores</h4>
            <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "10px" }}>
              Scores cascade recursively up the hierarchy tree. Votes on subtopics boost parents by 50% decay factor.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {users.map(u => (
                <div key={u.id} style={{
                  padding: "8px 12px",
                  background: "rgba(0,0,0,0.2)",
                  borderRadius: "6px",
                  borderLeft: "3px solid #38bdf8"
                }}>
                  <div style={{ fontWeight: "bold", color: "#fff", fontSize: "0.85rem" }}>{u.name}</div>
                  <div style={{ display: "flex", gap: "10px", marginTop: "5px", flexWrap: "wrap" }}>
                    {topics.map(t => {
                      const score = getExpertiseScore(u.id, t.id);
                      if (score === 0) return null;
                      return (
                        <span key={t.id} style={{ fontSize: "0.7rem", color: "#a5f3fc" }}>
                          {t.name}: {score.toFixed(2)}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Question Creation & Duplicate Detector */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>3. Post a Question</h4>
            <form onSubmit={handlePostQuestion} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <select
                value={newQuestionAuthorId}
                onChange={e => setNewQuestionAuthorId(e.target.value)}
                style={{
                  padding: "6px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              >
                {users.map(u => (
                  <option key={u.id} value={u.id}>As {u.name}</option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Question Title (e.g. TypeScript Memory leaks)"
                value={newQuestionTitle}
                onChange={e => setNewQuestionTitle(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
                required
              />
              {/* Duplicate Warnings */}
              {potentialDuplicates.length > 0 && (
                <div style={{
                  padding: "8px 12px",
                  background: "rgba(239, 68, 68, 0.15)",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                  borderRadius: "6px",
                  fontSize: "0.8rem",
                  color: "#f87171"
                }}>
                  <strong>⚠️ Potential Duplicate Detected (Jaccard match):</strong>
                  {potentialDuplicates.map(item => (
                    <div key={item.question.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px" }}>
                      <span>“{item.question.title}” ({(item.score * 100).toFixed(0)}% match)</span>
                      <button
                        type="button"
                        onClick={() => handleMergeDuplicate(item.question.id, "primary-dup")}
                        style={{
                          fontSize: "0.7rem",
                          padding: "2px 6px",
                          background: "#ef4444",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer"
                        }}
                      >
                        Merge/Flag Duplicate
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                placeholder="Question Body/Context Details..."
                value={newQuestionBody}
                onChange={e => setNewQuestionBody(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff",
                  height: "60px",
                  resize: "none"
                }}
              />
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {topics.map(t => {
                  const selected = newQuestionTopicIds.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => {
                        if (selected) {
                          setNewQuestionTopicIds(prev => prev.filter(id => id !== t.id));
                        } else {
                          setNewQuestionTopicIds(prev => [...prev, t.id]);
                        }
                      }}
                      style={{
                        fontSize: "0.75rem",
                        padding: "4px 8px",
                        background: selected ? "#38bdf8" : "rgba(255,255,255,0.06)",
                        color: selected ? "#000" : "#cbd5e1",
                        border: "none",
                        borderRadius: "4px",
                        cursor: "pointer"
                      }}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
              <button type="submit" className="button" style={{
                padding: "8px",
                background: "#10b981",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontWeight: "bold"
              }}>
                Post Question
              </button>
            </form>
          </div>

        </div>

        {/* Right Side: Questions Browsing, Feeds & Solicitations */}
        <div className="stack-md" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Personalized Feed View */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h4 style={{ color: "#fff", margin: "0" }}>4. Personalized Questions Feed</h4>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Select Feed User:</span>
                <select
                  value={selectedFeedUserId}
                  onChange={e => setSelectedFeedUserId(e.target.value)}
                  style={{
                    padding: "4px 8px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "4px",
                    color: "#fff",
                    fontSize: "0.8rem"
                  }}
                >
                  {users.map(u => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Time Slider to show aging decay */}
            <div style={{ display: "flex", gap: "10px", alignItems: "center", background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", marginBottom: "12px" }}>
              <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Age Feed (+ {simulatedTimeOffset} hrs):</span>
              <input
                type="range"
                min="0"
                max="72"
                value={simulatedTimeOffset}
                onChange={e => setSimulatedTimeOffset(Number(e.target.value))}
                style={{ flex: "1", cursor: "pointer" }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {personalizedFeed.length === 0 ? (
                <div style={{ textAlign: "center", color: "#94a3b8", fontSize: "0.85rem", padding: "20px" }}>
                  No matches in the user’s interested topics, or all questions are already answered.
                </div>
              ) : (
                personalizedFeed.map(item => {
                  const author = users.find(u => u.id === item.question.authorId);
                  return (
                    <div key={item.question.id} style={{
                      padding: "12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "8px",
                      border: "1px solid rgba(255,255,255,0.05)"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                        <h5 style={{ color: "#fff", margin: "0 0 6px 0", fontSize: "0.9rem" }}>{item.question.title}</h5>
                        <span style={{
                          fontSize: "0.7rem",
                          background: "#38bdf8",
                          color: "#000",
                          padding: "2px 6px",
                          borderRadius: "4px",
                          fontWeight: "bold"
                        }}>
                          Rank: {item.score.toFixed(1)}
                        </span>
                      </div>
                      <p style={{ color: "#94a3b8", fontSize: "0.75rem", margin: "0 0 8px 0" }}>
                        {item.question.body}
                      </p>
                      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", fontSize: "0.7rem", color: "#64748b" }}>
                        <span>By {author ? author.name : "Unknown"}</span>
                        <span>• {item.question.views} views</span>
                        <span>• {item.question.followerCount} followers</span>
                        <span>• Topics: {item.question.topicIds.map(tid => topics.find(t => t.id === tid)?.name).join(", ")}</span>
                      </div>
                      <div style={{ display: "flex", gap: "10px", marginTop: "10px", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            onClick={() => handleViewQuestion(item.question.id)}
                            style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(255,255,255,0.08)", color: "#cbd5e1", border: "none", borderRadius: "4px", cursor: "pointer" }}
                          >
                            +10 Views
                          </button>
                          <button
                            onClick={() => handleFollowQuestion(item.question.id)}
                            style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(255,255,255,0.08)", color: "#cbd5e1", border: "none", borderRadius: "4px", cursor: "pointer" }}
                          >
                            +1 Follower
                          </button>
                        </div>
                        <button
                          onClick={() => {
                            setAnsweringQuestionId(item.question.id);
                            setNewAnswerContent("");
                          }}
                          style={{ fontSize: "0.7rem", padding: "3px 8px", background: "#10b981", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
                        >
                          Answer
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Expert Solicitation Engine */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>5. Solicit Experts for Question</h4>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
              {questions.map(q => (
                <button
                  key={q.id}
                  onClick={() => setAnsweringQuestionId(q.id)}
                  style={{
                    fontSize: "0.75rem",
                    padding: "4px 8px",
                    background: answeringQuestionId === q.id ? "#38bdf8" : "rgba(255,255,255,0.06)",
                    color: answeringQuestionId === q.id ? "#000" : "#cbd5e1",
                    border: "none",
                    borderRadius: "4px",
                    cursor: "pointer"
                  }}
                >
                  {q.title.substring(0, 20)}...
                </button>
              ))}
            </div>

            {answeringQuestionId && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "8px" }}>
                  Suggested Experts ranked by cumulative expertise for selected question:
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {getSuggestedExperts(answeringQuestionId).length === 0 ? (
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>No matching experts with a positive score.</div>
                  ) : (
                    getSuggestedExperts(answeringQuestionId).map(item => (
                      <div key={item.user.id} style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "6px 10px",
                        background: "rgba(0,0,0,0.15)",
                        borderRadius: "4px",
                        fontSize: "0.75rem",
                        color: "#fff"
                      }}>
                        <span>{item.user.name}</span>
                        <span style={{ color: "#38bdf8" }}>Score: {item.score.toFixed(2)} ({item.bestTopic})</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Submit Answer Form & Answers List */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>6. Answer Submissions Panel</h4>
            {answeringQuestionId ? (
              <div className="stack-sm">
                <div style={{ fontSize: "0.85rem", color: "#38bdf8", fontWeight: "bold" }}>
                  Answering: “{questions.find(q => q.id === answeringQuestionId)?.title}”
                </div>
                <form onSubmit={handleAddAnswer} style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <select
                      value={newAnswerAuthorId}
                      onChange={e => setNewAnswerAuthorId(e.target.value)}
                      style={{
                        padding: "6px",
                        background: "rgba(0,0,0,0.3)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: "6px",
                        color: "#fff",
                        fontSize: "0.8rem"
                      }}
                    >
                      {users.map(u => (
                        <option key={u.id} value={u.id}>Answer as {u.name}</option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    placeholder="Write answer content..."
                    value={newAnswerContent}
                    onChange={e => setNewAnswerContent(e.target.value)}
                    style={{
                      padding: "6px 12px",
                      background: "rgba(0,0,0,0.3)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "6px",
                      color: "#fff",
                      height: "50px",
                      resize: "none"
                    }}
                    required
                  />
                  <button type="submit" style={{
                    padding: "6px",
                    background: "#10b981",
                    color: "#fff",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontWeight: "bold"
                  }}>
                    Submit Answer
                  </button>
                </form>

                {/* List Answers */}
                <div style={{ marginTop: "12px" }}>
                  <div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "6px", fontWeight: "bold" }}>Published Answers:</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {(questions.find(q => q.id === answeringQuestionId)?.answers || []).length === 0 ? (
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>No answers yet. Be the first to answer!</div>
                    ) : (
                      (questions.find(q => q.id === answeringQuestionId)?.answers || []).map(ans => {
                        const author = users.find(u => u.id === ans.authorId);
                        return (
                          <div key={ans.id} style={{
                            padding: "8px 12px",
                            background: "rgba(0,0,0,0.25)",
                            borderRadius: "6px",
                            border: "1px solid rgba(255,255,255,0.05)"
                          }}>
                            <div style={{ fontSize: "0.8rem", color: "#fff" }}>{ans.content}</div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px", fontSize: "0.7rem", color: "#94a3b8" }}>
                              <span>By {author ? author.name : "Unknown"}</span>
                              <button
                                onClick={() => handleUpvoteAnswer(answeringQuestionId, ans.id)}
                                style={{
                                  fontSize: "0.75rem",
                                  padding: "2px 8px",
                                  background: "#e2e8f0",
                                  color: "#0f172a",
                                  border: "none",
                                  borderRadius: "4px",
                                  cursor: "pointer",
                                  fontWeight: "bold",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "4px"
                                }}
                              >
                                <span>▲ Upvote</span>
                                <span style={{ background: "#cbd5e1", padding: "1px 4px", borderRadius: "3px", fontSize: "0.65rem" }}>{ans.upvotes}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

              </div>
            ) : (
              <div style={{ fontSize: "0.8rem", color: "#64748b", textAlign: "center" }}>
                Select a question from the feed or expert panel to manage answers.
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}
