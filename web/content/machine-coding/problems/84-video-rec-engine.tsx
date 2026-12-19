"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Video Recommendation Engine (LLD)";
export const summary = "Design the LLD of a video recommendation engine covering feature extraction, candidate generation, two-stage ranking (retrieval then ranking), and real-time feedback incorporation.";
export const category = "ML";
export const difficulty = 4;
export const keyFocus = "Feature Serving, Ranking";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Collectors;

class VideoFeature {
    private final String videoId;
    private final String title;
    private final String category;
    private final String creatorId;
    private final double[] embedding;
    private int views;
    private int likes;
    private final long createdAt;

    public VideoFeature(String videoId, String title, String category, String creatorId, double[] embedding) {
        this.videoId = videoId;
        this.title = title;
        this.category = category;
        this.creatorId = creatorId;
        this.embedding = embedding;
        this.views = 1; // Avoid divide-by-zero
        this.likes = 0;
        this.createdAt = System.currentTimeMillis();
    }

    public String getVideoId() { return videoId; }
    public String getTitle() { return title; }
    public String getCategory() { return category; }
    public String getCreatorId() { return creatorId; }
    public double[] getEmbedding() { return embedding; }
    public int getViews() { return views; }
    public int getLikes() { return likes; }
    public long getCreatedAt() { return createdAt; }

    public synchronized void incrementViews() { this.views++; }
    public synchronized void incrementLikes() { this.likes++; }
    public synchronized double getEngagementRate() { return (double) likes / views; }
}

class UserFeature {
    private final String userId;
    private final List<String> watchHistory;
    private final Map<String, Integer> categoryPreferences;
    private volatile double[] embedding; // replaced wholesale, never mutated in place
    private volatile long lastUpdated;

    public UserFeature(String userId, double[] initialEmbedding) {
        this.userId = userId;
        this.watchHistory = new CopyOnWriteArrayList<>();
        this.categoryPreferences = new ConcurrentHashMap<>();
        this.embedding = Arrays.copyOf(initialEmbedding, initialEmbedding.length);
        this.lastUpdated = System.currentTimeMillis();
    }

    public String getUserId() { return userId; }
    public List<String> getWatchHistory() { return watchHistory; }
    public Map<String, Integer> getCategoryPreferences() { return categoryPreferences; }
    public double[] getEmbedding() { return embedding; }
    public long getLastUpdated() { return lastUpdated; }

    public void addWatchedVideo(String videoId, String category) {
        watchHistory.add(videoId);
        categoryPreferences.merge(category, 1, Integer::sum);
        lastUpdated = System.currentTimeMillis();
    }

    // Dynamic user embedding shift: build a new vector, then hot-swap the reference
    public synchronized void shiftEmbeddingTowards(double[] videoEmbedding, double learningRate) {
        double[] next = new double[embedding.length];
        for (int i = 0; i < next.length; i++) {
            next[i] = embedding[i] + learningRate * (videoEmbedding[i] - embedding[i]);
        }
        embedding = normalize(next);
        lastUpdated = System.currentTimeMillis();
    }

    private static double[] normalize(double[] vec) {
        double sumSq = 0.0;
        for (double val : vec) {
            sumSq += val * val;
        }
        double norm = Math.sqrt(sumSq);
        if (norm > 0) {
            for (int i = 0; i < vec.length; i++) {
                vec[i] /= norm;
            }
        }
        return vec;
    }
}

class EmbeddingMath {
    public static double cosineSimilarity(double[] vecA, double[] vecB) {
        if (vecA == null || vecB == null || vecA.length != vecB.length) return 0.0;
        double dotProduct = 0.0;
        double normA = 0.0;
        double normB = 0.0;
        for (int i = 0; i < vecA.length; i++) {
            dotProduct += vecA[i] * vecB[i];
            normA += vecA[i] * vecA[i];
            normB += vecB[i] * vecB[i];
        }
        if (normA == 0 || normB == 0) return 0.0;
        return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    }
}

// Stage 1: Retrieval (Candidate Generation Pool)
class CandidateGenerator {
    private final ConcurrentHashMap<String, VideoFeature> videoCatalog = new ConcurrentHashMap<>();

    public void addVideo(VideoFeature video) {
        videoCatalog.put(video.getVideoId(), video);
    }

    public List<VideoFeature> generateCandidates(UserFeature user, int limit) {
        // Collect subset using embedding similarity (ANN replacement) + fallback fresh videos
        List<VideoFeature> pool = new ArrayList<>(videoCatalog.values());
        
        // Filter out videos the user has already watched
        Set<String> watched = new HashSet<>(user.getWatchHistory());
        final double[] userVec = user.getEmbedding(); // one snapshot for the whole sort
        
        return pool.stream()
            .filter(v -> !watched.contains(v.getVideoId()))
            .sorted((v1, v2) -> {
                double sim1 = EmbeddingMath.cosineSimilarity(userVec, v1.getEmbedding());
                double sim2 = EmbeddingMath.cosineSimilarity(userVec, v2.getEmbedding());
                return Double.compare(sim2, sim1); // Highest similarity first
            })
            .limit(limit * 3) // Retrieve larger candidate pool for next ranking stage
            .collect(Collectors.toList());
    }
}

// Stage 2: Heavyweight Multi-Feature Ranking Model
class RankingModel {
    private final double wSimilarity = 0.6;
    private final double wEngagement = 0.3;
    private final double wFreshness = 0.1;

    public double calculateRankScore(UserFeature user, VideoFeature video) {
        // Feature 1: Semantic Embedding Match
        double similarity = EmbeddingMath.cosineSimilarity(user.getEmbedding(), video.getEmbedding());
        
        // Scale cosine sim from [-1, 1] to [0, 1]
        double normalizedSim = (similarity + 1.0) / 2.0;

        // Feature 2: Historical Engagement (Likes/Views)
        double engagement = video.getEngagementRate();

        // Feature 3: Freshness (Half-life decay score)
        double timeDeltaHrs = (System.currentTimeMillis() - video.getCreatedAt()) / (1000.0 * 3600.0);
        double freshness = 1.0 / (1.0 + (timeDeltaHrs / 24.0)); // decaying over hours

        return (wSimilarity * normalizedSim) + (wEngagement * engagement) + (wFreshness * freshness);
    }
}

// Stage 3: Post-Processing Diversity & Bubble Filter
class DiversityFilter {
    // Deduplicates recommendations matching creators or categories to bypass echo chambers
    public static List<VideoFeature> applyDiversity(
        List<VideoFeature> rankedCandidates, 
        Map<VideoFeature, Double> scores, 
        int categoryCap, 
        int creatorCap,
        int targetLimit
    ) {
        List<VideoFeature> diversified = new ArrayList<>();
        Map<String, Integer> categoryCounts = new HashMap<>();
        Map<String, Integer> creatorCounts = new HashMap<>();

        // Penalize repetitive items
        List<VideoFeature> candidates = new ArrayList<>(rankedCandidates);
        candidates.sort((v1, v2) -> {
            double s1 = scores.getOrDefault(v1, 0.0);
            double s2 = scores.getOrDefault(v2, 0.0);
            return Double.compare(s2, s1);
        });

        for (VideoFeature video : candidates) {
            if (diversified.size() >= targetLimit) break;

            String cat = video.getCategory();
            String creator = video.getCreatorId();

            int catCount = categoryCounts.getOrDefault(cat, 0);
            int creatorCount = creatorCounts.getOrDefault(creator, 0);

            // Skip or apply penalty if category or creator cap has been exceeded
            if (catCount < categoryCap && creatorCount < creatorCap) {
                diversified.add(video);
                categoryCounts.put(cat, catCount + 1);
                creatorCounts.put(creator, creatorCount + 1);
            }
        }

        // Backfill from the next best skipped videos when the caps leave the list short
        for (VideoFeature video : candidates) {
            if (diversified.size() >= targetLimit) break;
            if (!diversified.contains(video)) {
                diversified.add(video);
            }
        }
        return diversified;
    }
}

// Complete Orchestrator Recommendation Engine
class RecommendationService {
    private final CandidateGenerator candidateGenerator = new CandidateGenerator();
    private final RankingModel rankingModel = new RankingModel();
    private final ConcurrentHashMap<String, UserFeature> userFeatureStore = new ConcurrentHashMap<>();

    public void registerUser(String userId, double[] initialEmbedding) {
        userFeatureStore.put(userId, new UserFeature(userId, initialEmbedding));
    }

    public void addVideoToCatalog(VideoFeature video) {
        candidateGenerator.addVideo(video);
    }

    public UserFeature getUser(String userId) {
        return userFeatureStore.get(userId);
    }

    // Multi-stage pipeline: Retrieval -> Heavy Ranking -> Diversity Filter
    public List<VideoFeature> getRecommendations(String userId, int targetCount) {
        UserFeature user = userFeatureStore.get(userId);
        if (user == null) return Collections.emptyList();

        // 1. Candidate Retrieval (Retrieves 3x target count)
        List<VideoFeature> candidates = candidateGenerator.generateCandidates(user, targetCount);

        // 2. Heavyweight Scoring
        Map<VideoFeature, Double> scores = new HashMap<>();
        for (VideoFeature video : candidates) {
            scores.put(video, rankingModel.calculateRankScore(user, video));
        }

        // Sort by raw scores
        candidates.sort((v1, v2) -> Double.compare(scores.get(v2), scores.get(v1)));

        // 3. Diversity Filtering
        return DiversityFilter.applyDiversity(candidates, scores, 2, 2, targetCount);
    }

    // Dynamic Online Feedback Loop
    public void recordWatchEvent(String userId, VideoFeature video, double completionRatio, boolean liked) {
        UserFeature user = userFeatureStore.get(userId);
        if (user == null) return;

        // Increment engagement counters on video
        video.incrementViews();
        if (liked) {
            video.incrementLikes();
        }

        // Record history
        user.addWatchedVideo(video.getVideoId(), video.getCategory());

        // Shift user embedding vector slowly if they watched a major portion of the video (e.g. > 50%)
        if (completionRatio > 0.5) {
            double learningRate = 0.1 * completionRatio;
            user.shiftEmbeddingTowards(video.getEmbedding(), learningRate);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA VIDEO RECOMMENDATION ENGINE SIMULATION ===");
        RecommendationService service = new RecommendationService();

        // Register user who likes Tech (interest vector [0.1, 0.9])
        service.registerUser("user-101", new double[]{0.1, 0.9});

        // Add videos
        VideoFeature v1 = new VideoFeature("v1", "TypeScript advanced tricks", "Tech", "creator-a", new double[]{0.2, 0.9});
        VideoFeature v2 = new VideoFeature("v2", "Elden Ring Speedrun", "Gaming", "creator-b", new double[]{0.9, 0.1});
        service.addVideoToCatalog(v1);
        service.addVideoToCatalog(v2);

        // Get Initial Recommendations
        List<VideoFeature> recs1 = service.getRecommendations("user-101", 2);
        System.out.println("Initial recommendations for user-101:");
        for (VideoFeature v : recs1) {
            System.out.println(" - " + v.getTitle() + " (" + v.getCategory() + ")");
        }

        // Record high watch completion for Gaming video (v2) to shift interest
        System.out.println("\\nUser watches Elden Ring video fully...");
        service.recordWatchEvent("user-101", v2, 1.0, true);

        // Get Recommendations again
        List<VideoFeature> recs2 = service.getRecommendations("user-101", 2);
        System.out.println("Recommendations after watch event:");
        for (VideoFeature v : recs2) {
            System.out.println(" - " + v.getTitle() + " (" + v.getCategory() + ")");
        }

        // Caps of 1 would leave this one category, one creator pool short, so the filter backfills
        VideoFeature p1 = new VideoFeature("p1", "Kotlin basics", "Tech", "creator-z", new double[]{0.1, 0.9});
        VideoFeature p2 = new VideoFeature("p2", "Kotlin coroutines", "Tech", "creator-z", new double[]{0.1, 0.9});
        VideoFeature p3 = new VideoFeature("p3", "Kotlin flows", "Tech", "creator-z", new double[]{0.1, 0.9});
        Map<VideoFeature, Double> poolScores = new HashMap<>();
        poolScores.put(p1, 0.9);
        poolScores.put(p2, 0.8);
        poolScores.put(p3, 0.7);
        List<VideoFeature> filled = DiversityFilter.applyDiversity(Arrays.asList(p1, p2, p3), poolScores, 1, 1, 3);
        StringBuilder ids = new StringBuilder();
        for (VideoFeature v : filled) ids.append(v.getVideoId()).append(" ");
        System.out.println("Backfill with caps of 1 returned " + filled.size() + " videos: " + ids.toString().trim());

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export class VideoFeature {
  public views: number = 1;
  public likes: number = 0;
  public createdAt: number = Date.now();

  constructor(
    public videoId: string,
    public title: string,
    public category: string,
    public creatorId: string,
    public embedding: number[]
  ) {}

  public getEngagementRate(): number {
    return this.likes / this.views;
  }

  public incrementViews(): void {
    this.views++;
  }

  public incrementLikes(): void {
    this.likes++;
  }
}

export class UserFeature {
  public watchHistory: string[] = [];
  public categoryPreferences: Map<string, number> = new Map();
  public lastUpdated: number = Date.now();

  constructor(
    public userId: string,
    public embedding: number[]
  ) {}

  public addWatchedVideo(videoId: string, category: string): void {
    this.watchHistory.push(videoId);
    const prev = this.categoryPreferences.get(category) || 0;
    this.categoryPreferences.set(category, prev + 1);
    this.lastUpdated = Date.now();
  }

  public shiftEmbeddingTowards(videoEmbedding: number[], learningRate: number): void {
    const next = this.embedding.map((val, i) => val + learningRate * (videoEmbedding[i] - val));
    this.embedding = UserFeature.normalize(next);
    this.lastUpdated = Date.now();
  }

  private static normalize(vec: number[]): number[] {
    const norm = Math.sqrt(vec.reduce((sum, val) => sum + val * val, 0));
    return norm > 0 ? vec.map(val => val / norm) : vec;
  }
}

export class EmbeddingMath {
  public static cosineSimilarity(vecA: number[], vecB: number[]): number {
    if (!vecA || !vecB || vecA.length !== vecB.length) return 0.0;
    let dotProduct = 0.0;
    let normA = 0.0;
    let normB = 0.0;
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0.0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

export class CandidateGenerator {
  private videoCatalog = new Map<string, VideoFeature>();

  public addVideo(video: VideoFeature): void {
    this.videoCatalog.set(video.videoId, video);
  }

  public generateCandidates(user: UserFeature, limit: number): VideoFeature[] {
    const pool = Array.from(this.videoCatalog.values());
    const watched = new Set(user.watchHistory);

    return pool
      .filter(v => !watched.has(v.videoId))
      .sort((a, b) => {
        const simA = EmbeddingMath.cosineSimilarity(user.embedding, a.embedding);
        const simB = EmbeddingMath.cosineSimilarity(user.embedding, b.embedding);
        return simB - simA;
      })
      .slice(0, limit * 3);
  }
}

export class RankingModel {
  private readonly wSimilarity = 0.6;
  private readonly wEngagement = 0.3;
  private readonly wFreshness = 0.1;

  public calculateRankScore(user: UserFeature, video: VideoFeature): number {
    const similarity = EmbeddingMath.cosineSimilarity(user.embedding, video.embedding);
    const normalizedSim = (similarity + 1.0) / 2.0;

    const engagement = video.getEngagementRate();

    const timeDeltaHrs = (Date.now() - video.createdAt) / (1000.0 * 3600.0);
    const freshness = 1.0 / (1.0 + (timeDeltaHrs / 24.0));

    return (this.wSimilarity * normalizedSim) + (this.wEngagement * engagement) + (this.wFreshness * freshness);
  }
}

export class DiversityFilter {
  public static applyDiversity(
    rankedCandidates: VideoFeature[],
    scores: Map<VideoFeature, number>,
    categoryCap: number,
    creatorCap: number,
    targetLimit: number
  ): VideoFeature[] {
    const diversified: VideoFeature[] = [];
    const categoryCounts = new Map<string, number>();
    const creatorCounts = new Map<string, number>();

    const candidates = [...rankedCandidates];
    candidates.sort((a, b) => {
      const sA = scores.get(a) || 0;
      const sB = scores.get(b) || 0;
      return sB - sA;
    });

    for (const video of candidates) {
      if (diversified.length >= targetLimit) break;

      const cat = video.category;
      const creator = video.creatorId;

      const catCount = categoryCounts.get(cat) || 0;
      const creatorCount = creatorCounts.get(creator) || 0;

      if (catCount < categoryCap && creatorCount < creatorCap) {
        diversified.push(video);
        categoryCounts.set(cat, catCount + 1);
        creatorCounts.set(creator, creatorCount + 1);
      }
    }

    // Backfill from the next best skipped videos when the caps leave the list short
    for (const video of candidates) {
      if (diversified.length >= targetLimit) break;
      if (!diversified.includes(video)) {
        diversified.push(video);
      }
    }

    return diversified;
  }
}

export class RecommendationService {
  private candidateGenerator = new CandidateGenerator();
  private rankingModel = new RankingModel();
  private userFeatureStore = new Map<string, UserFeature>();

  public registerUser(userId: string, initialEmbedding: number[]): void {
    this.userFeatureStore.set(userId, new UserFeature(userId, initialEmbedding));
  }

  public addVideoToCatalog(video: VideoFeature): void {
    this.candidateGenerator.addVideo(video);
  }

  public getRecommendations(userId: string, targetCount: number): VideoFeature[] {
    const user = this.userFeatureStore.get(userId);
    if (!user) return [];

    const candidates = this.candidateGenerator.generateCandidates(user, targetCount);

    const scores = new Map<VideoFeature, number>();
    for (const v of candidates) {
      scores.set(v, this.rankingModel.calculateRankScore(user, v));
    }

    candidates.sort((a, b) => (scores.get(b) || 0) - (scores.get(a) || 0));

    return DiversityFilter.applyDiversity(candidates, scores, 2, 2, targetCount);
  }

  public recordWatchEvent(userId: string, video: VideoFeature, completionRatio: number, liked: boolean): void {
    const user = this.userFeatureStore.get(userId);
    if (!user) return;

    video.incrementViews();
    if (liked) {
      video.incrementLikes();
    }

    user.addWatchedVideo(video.videoId, video.category);

    if (completionRatio > 0.5) {
      const learningRate = 0.1 * completionRatio;
      user.shiftEmbeddingTowards(video.embedding, learningRate);
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS VIDEO RECOMMENDATION ENGINE DEMO ===");
  const service = new RecommendationService();

  service.registerUser("user-101", [0.1, 0.9]);

  const v1 = new VideoFeature("v1", "TypeScript advanced tricks", "Tech", "creator-a", [0.2, 0.9]);
  const v2 = new VideoFeature("v2", "Elden Ring Speedrun", "Gaming", "creator-b", [0.9, 0.1]);
  service.addVideoToCatalog(v1);
  service.addVideoToCatalog(v2);

  const recs1 = service.getRecommendations("user-101", 2);
  console.log("Initial recommendations for user-101:");
  recs1.forEach(v => console.log(" - " + v.title + " (" + v.category + ")"));

  console.log("\\nUser watches Elden Ring video fully...");
  service.recordWatchEvent("user-101", v2, 1.0, true);

  const recs2 = service.getRecommendations("user-101", 2);
  console.log("Recommendations after watch event:");
  recs2.forEach(v => console.log(" - " + v.title + " (" + v.category + ")"));

  // Caps of 1 would leave this one category, one creator pool short, so the filter backfills
  const p1 = new VideoFeature("p1", "Kotlin basics", "Tech", "creator-z", [0.1, 0.9]);
  const p2 = new VideoFeature("p2", "Kotlin coroutines", "Tech", "creator-z", [0.1, 0.9]);
  const p3 = new VideoFeature("p3", "Kotlin flows", "Tech", "creator-z", [0.1, 0.9]);
  const poolScores = new Map<VideoFeature, number>([[p1, 0.9], [p2, 0.8], [p3, 0.7]]);
  const filled = DiversityFilter.applyDiversity([p1, p2, p3], poolScores, 1, 1, 3);
  console.log("Backfill with caps of 1 returned " + filled.length + " videos: " + filled.map(v => v.videoId).join(" "));

  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
import threading
from typing import List, Dict, Set, Optional

class VideoFeature:
    def __init__(self, video_id: str, title: str, category: str, creator_id: str, embedding: List[float]):
        self._lock = threading.RLock()
        self.video_id = video_id
        self.title = title
        self.category = category
        self.creator_id = creator_id
        self.embedding = list(embedding)
        self.views = 1
        self.likes = 0
        self.created_at = int(time.time() * 1000)

    def get_engagement_rate(self) -> float:
        with self._lock:
            return self.likes / self.views

    def increment_views(self) -> None:
        with self._lock:
            self.views += 1

    def increment_likes(self) -> None:
        with self._lock:
            self.likes += 1

class UserFeature:
    def __init__(self, user_id: str, initial_embedding: List[float]):
        self._lock = threading.RLock()
        self.user_id = user_id
        self.watch_history: List[str] = []
        self.category_preferences: Dict[str, int] = {}
        self.embedding = list(initial_embedding)
        self.last_updated = int(time.time() * 1000)

    def add_watched_video(self, video_id: str, category: str) -> None:
        with self._lock:
            self.watch_history.append(video_id)
            self.category_preferences[category] = self.category_preferences.get(category, 0) + 1
            self.last_updated = int(time.time() * 1000)

    def shift_embedding_towards(self, video_embedding: List[float], learning_rate: float) -> None:
        with self._lock:
            nxt = [e + learning_rate * (v - e) for e, v in zip(self.embedding, video_embedding)]
            self.embedding = self._normalize(nxt)
            self.last_updated = int(time.time() * 1000)

    @staticmethod
    def _normalize(vec: List[float]) -> List[float]:
        norm = math.sqrt(sum(val * val for val in vec))
        return [val / norm for val in vec] if norm > 0 else vec

class EmbeddingMath:
    @staticmethod
    def cosine_similarity(vec_a: List[float], vec_b: List[float]) -> float:
        if not vec_a or not vec_b or len(vec_a) != len(vec_b):
            return 0.0
        dot_product = sum(a * b for a, b in zip(vec_a, vec_b))
        norm_a = sum(a * a for a in vec_a)
        norm_b = sum(b * b for b in vec_b)
        if norm_a == 0 or norm_b == 0:
            return 0.0
        return dot_product / (math.sqrt(norm_a) * math.sqrt(norm_b))

class CandidateGenerator:
    def __init__(self):
        self._lock = threading.RLock()
        self.video_catalog: Dict[str, VideoFeature] = {}

    def add_video(self, video: VideoFeature) -> None:
        with self._lock:
            self.video_catalog[video.video_id] = video

    def generate_candidates(self, user: UserFeature, limit: int) -> List[VideoFeature]:
        with self._lock:
            pool = list(self.video_catalog.values())
        
        with user._lock:
            watched = set(user.watch_history)
            user_embedding = list(user.embedding)

        unwatched = [v for v in pool if v.video_id not in watched]
        unwatched.sort(
            key=lambda v: EmbeddingMath.cosine_similarity(user_embedding, v.embedding),
            reverse=True
        )
        return unwatched[:limit * 3]

class RankingModel:
    def __init__(self):
        self.w_similarity = 0.6
        self.w_engagement = 0.3
        self.w_freshness = 0.1

    def calculate_rank_score(self, user: UserFeature, video: VideoFeature) -> float:
        with user._lock:
            user_embedding = list(user.embedding)
        with video._lock:
            video_embedding = list(video.embedding)
            video_created_at = video.created_at

        similarity = EmbeddingMath.cosine_similarity(user_embedding, video_embedding)
        normalized_sim = (similarity + 1.0) / 2.0

        engagement = video.get_engagement_rate()

        time_delta_hrs = (int(time.time() * 1000) - video_created_at) / (1000.0 * 3600.0)
        freshness = 1.0 / (1.0 + (time_delta_hrs / 24.0))

        return (self.w_similarity * normalized_sim) + (self.w_engagement * engagement) + (self.w_freshness * freshness)

class DiversityFilter:
    @staticmethod
    def apply_diversity(
        ranked_candidates: List[VideoFeature],
        scores: Dict[VideoFeature, float],
        category_cap: int,
        creator_cap: int,
        target_limit: int
    ) -> List[VideoFeature]:
        diversified = []
        category_counts = {}
        creator_counts = {}

        candidates = list(ranked_candidates)
        candidates.sort(key=lambda v: scores.get(v, 0.0), reverse=True)

        for video in candidates:
            if len(diversified) >= target_limit:
                break
            cat = video.category
            creator = video.creator_id

            cat_count = category_counts.get(cat, 0)
            creator_count = creator_counts.get(creator, 0)

            if cat_count < category_cap and creator_count < creator_cap:
                diversified.append(video)
                category_counts[cat] = cat_count + 1
                creator_counts[creator] = creator_count + 1

        # Backfill from the next best skipped videos when the caps leave the list short
        for video in candidates:
            if len(diversified) >= target_limit:
                break
            if video not in diversified:
                diversified.append(video)

        return diversified

class RecommendationService:
    def __init__(self):
        self._lock = threading.RLock()
        self.candidate_generator = CandidateGenerator()
        self.ranking_model = RankingModel()
        self.user_feature_store: Dict[str, UserFeature] = {}

    def register_user(self, user_id: str, initial_embedding: List[float]) -> None:
        with self._lock:
            self.user_feature_store[user_id] = UserFeature(user_id, initial_embedding)

    def add_video_to_catalog(self, video: VideoFeature) -> None:
        self.candidate_generator.add_video(video)

    def get_user(self, user_id: str) -> Optional[UserFeature]:
        with self._lock:
            return self.user_feature_store.get(user_id)

    def get_recommendations(self, user_id: str, target_count: int) -> List[VideoFeature]:
        with self._lock:
            user = self.user_feature_store.get(user_id)
        if not user:
            return []

        # 1. Candidate Retrieval (Retrieves 3x target count)
        candidates = self.candidate_generator.generate_candidates(user, target_count)

        # 2. Heavyweight Scoring
        scores = {}
        for video in candidates:
            scores[video] = self.ranking_model.calculate_rank_score(user, video)

        # Sort by raw scores
        candidates.sort(key=lambda v: scores.get(v, 0.0), reverse=True)

        # 3. Diversity Filtering
        return DiversityFilter.apply_diversity(candidates, scores, 2, 2, target_count)

    def record_watch_event(self, user_id: str, video: VideoFeature, completion_ratio: float, liked: bool) -> None:
        with self._lock:
            user = self.user_feature_store.get(user_id)
        if not user:
            return

        # Increment engagement counters on video
        video.increment_views()
        if liked:
            video.increment_likes()

        # Record history
        user.add_watched_video(video.video_id, video.category)

        # Shift user embedding vector slowly if they watched a major portion of the video (e.g. > 50%)
        if completion_ratio > 0.5:
            learning_rate = 0.1 * completion_ratio
            user.shift_embedding_towards(video.embedding, learning_rate)

# ─── PYTHON RUNNER / TEST DRIVER ─────────────────────────────────────────────
if __name__ == "__main__":
    print("=== PYTHON VIDEO RECOMMENDATION ENGINE SIMULATION ===")
    service = RecommendationService()

    # Register user who likes Tech (interest vector [0.1, 0.9])
    service.register_user("user-101", [0.1, 0.9])

    # Add videos
    v1 = VideoFeature("v1", "TypeScript advanced tricks", "Tech", "creator-a", [0.2, 0.9])
    v2 = VideoFeature("v2", "Elden Ring Speedrun", "Gaming", "creator-b", [0.9, 0.1])
    service.add_video_to_catalog(v1)
    service.add_video_to_catalog(v2)

    # Get Initial Recommendations
    recs1 = service.get_recommendations("user-101", 2)
    print("Initial recommendations for user-101:")
    for v in recs1:
        print(" - " + v.title + " (" + v.category + ")")

    # Record high watch completion for Gaming video (v2) to shift interest
    print()
    print("User watches Elden Ring video fully...")
    service.record_watch_event("user-101", v2, 1.0, True)

    # Get Recommendations again
    recs2 = service.get_recommendations("user-101", 2)
    print("Recommendations after watch event:")
    for v in recs2:
        print(" - " + v.title + " (" + v.category + ")")

    # Caps of 1 would leave this one category, one creator pool short, so the filter backfills
    p1 = VideoFeature("p1", "Kotlin basics", "Tech", "creator-z", [0.1, 0.9])
    p2 = VideoFeature("p2", "Kotlin coroutines", "Tech", "creator-z", [0.1, 0.9])
    p3 = VideoFeature("p3", "Kotlin flows", "Tech", "creator-z", [0.1, 0.9])
    pool_scores = {p1: 0.9, p2: 0.8, p3: 0.7}
    filled = DiversityFilter.apply_diversity([p1, p2, p3], pool_scores, 1, 1, 3)
    print("Backfill with caps of 1 returned " + str(len(filled)) + " videos: " + " ".join(v.video_id for v in filled))

    print("=== END OF PYTHON SIMULATION ===")
`;

// Helper interfaces for Recommender state
interface SimVideo {
  id: string;
  title: string;
  category: string;
  creatorId: string;
  embedding: [number, number]; // 2D vector for visual coordinates
  views: number;
  likes: number;
  hoursAgo: number;
}

interface SimUser {
  id: string;
  name: string;
  embedding: [number, number]; // 2D vector for visual coords
  watchHistory: string[];
  preferredCategories: Record<string, number>;
}

export const content: ProblemContent = {
  slug: "84-video-rec-engine",
  quickCard: {
    kind: "lld",
    entities: [
      "VideoFeature",
      "UserFeature",
      "EmbeddingMath",
      "CandidateGenerator",
      "RankingModel",
      "DiversityFilter",
      "RecommendationService",
    ],
    patterns: [
      { pattern: "Facade", where: "`RecommendationService` hides retrieval, ranking and diversity behind `getRecommendations` and `recordWatchEvent`." },
      { pattern: "Pipeline", where: "Retrieval, ranking and diversity run as fixed stages in `getRecommendations`, each feeding the next." },
      { pattern: "Copy-on-Write", where: "`UserFeature.shiftEmbeddingTowards` builds a new vector and swaps the reference." },
    ],
    keyIdea: "A funnel keeps latency flat. Cheap retrieval drops watched videos and keeps 3 times the target by cosine similarity. Heavy ranking runs only on that pool, blending 0.6 similarity, 0.3 engagement and 0.1 freshness before the diversity caps.",
    hazard: "A user vector shifting while a request reads it. Each shift builds a new vector and swaps the reference, so readers never see a half-shifted vector. The shift itself is synchronized, and each shift renormalizes to unit length.",
    extensions: [
      "Add a trending generator beside the cosine one and merge both pools before ranking.",
      "Replace the full cosine sort in `CandidateGenerator` with an approximate nearest neighbor index.",
      "Handle new users by seeding `UserFeature` with a category average and falling back to fresh videos.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A watch event shifts the user vector while getRecommendations is halfway through. Is the ranking consistent?",
        answer: "Not fully. UserFeature.shiftEmbeddingTowards swaps a whole new array, so no reader sees a torn vector. CandidateGenerator also takes one snapshot for its sort. But RankingModel.calculateRankScore calls user.getEmbedding on every video, so a shift in the middle gives early candidates scores from the old vector and later ones from the new vector, all in one sort. I would read the vector once in RecommendationService and pass it into the scoring call. It costs a signature change, and it makes a request reproducible against one vector.",
        level: "staff",
      },
      {
        question: "The catalog grows to ten million videos. What breaks in CandidateGenerator.generateCandidates?",
        answer: "It copies every VideoFeature into a list and sorts all of them, and the comparator calls EmbeddingMath.cosineSimilarity twice per comparison, so the work is N log N cosines for every request. It also builds a HashSet of the whole watch history each time. First fix is to score each video once and keep a bounded heap of size three times the target. The real fix is an approximate nearest neighbor index behind the same method. The cost is lower recall and an index that must absorb addVideo calls.",
        level: "staff",
      },
      {
        question: "A user whose pool is all one category asks for ten videos. What do they get?",
        answer: "Ten, if the pool holds ten. DiversityFilter.applyDiversity takes both categoryCap and creatorCap as parameters, and after the capped pass it backfills the remaining slots from the skipped videos in score order. The cost is that backfilled items break the caps, so a feed can still look repetitive. The retrieval pool is also only three times the target, so a thin pool still returns fewer, and fetching more candidates from other categories would be the next step.",
        level: "senior",
      },
      {
        question: "How do you test ranking and the online shift deterministically?",
        answer: "Freshness reads System.currentTimeMillis in RankingModel and VideoFeature stamps its own createdAt, so I would inject a clock or pass createdAt in. Use small fixed vectors like the demo and assert the order of two videos. Then call recordWatchEvent several times on the Gaming video with completion 1.0 and assert the order flips after a known number of events. After every shift assert the user vector has length one. Also check that a completion of 0.5 or less adds history and counters but does not shift the vector.",
        level: "senior",
      },
      {
        question: "Product wants a trending generator next to the cosine one. Which class changes?",
        answer: "CandidateGenerator is a concrete class, so I would extract a small interface with a generate method and keep the cosine version as one implementation. RecommendationService calls each generator, merges the lists by videoId so a video found twice is scored once, and passes the merged pool to RankingModel. The watched filter must apply to every source, so it moves into the service or a shared step. The cost is a larger pool, which means more ranking work. Also the three times limit now needs a budget per source.",
        level: "senior",
      },
      {
        question: "The service runs on many nodes behind a load balancer. Where does the feedback loop go wrong?",
        answer: "Each node holds its own userFeatureStore and VideoFeature counters, so a watch event on node A is invisible to node B and two nodes keep diverging vectors. The shift is not commutative, since each step depends on the current vector, so order matters. I would route a user to one owner by userId, or keep the vector in a feature store with a version check. Retried events must be deduplicated by an event id, because recordWatchEvent would otherwise add views and shift again. Video counters become sharded counters merged by a rollup.",
        level: "staff",
      },
      {
        question: "A brand new video gets one like and suddenly outranks established ones. Why, and what do you change?",
        answer: "VideoFeature starts with views at one and getEngagementRate is likes divided by views. After a single watch with a like the rate is 0.5, and RankingModel gives engagement a weight of 0.3, so a tiny sample beats a proven video with a steady five percent. I would smooth the rate by adding prior counts to both sides, so little data stays near the average. Alternatively scale the engagement term by confidence. The cost is two tuning constants. Only recordWatchEvent updates the counters, so impressions are not counted either.",
        level: "senior",
      },
    ],
  },
  title: "Video Recommendation Engine (LLD)",
  order: 84,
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
              <li><strong>Multi-Stage Recommendation Pipeline</strong>: Implements cheap candidate retrieval followed by heavier ranking scoring.</li>
              <li><strong>Embedding-Based Cosine Match</strong>: Performs spatial vector similarity scores between user interest profiles and video vector models.</li>
              <li><strong>Bubble & Diversity Filters</strong>: Caps recommendations per creator or category to prevent users falling into monotonous feedback loops.</li>
              <li><strong>Live Feedback Loop</strong>: Each watch event updates video counters and moves the user&apos;s preference embedding closer to videos watched past 50 percent.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Deep Learning Training Architectures</strong>: Focuses on serving pre-computed models and performing real-time vector arithmetic.</li>
              <li><strong>Heavy Video Transcoding / CDN</strong>: Storage layers handle them, and recommendation logic operates strictly over metadata features.</li>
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
          <p>The recommendation service drives a three-stage pipeline: a candidate generator retrieves by embedding similarity, a ranking model rescores the pool, and a diversity filter trims the final list. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Video Recommendation Engine (LLD)  ·  UML Class Diagram
============================================================================================================================

                                                                                      ┌──────────────────────────────────────────────────────────────────┐
                                                                                      │                      RecommendationService                       │
                                                                                      ├──────────────────────────────────────────────────────────────────┤
                                                                                      │ - candidateGenerator: CandidateGenerator                         │
                                                                                      │ - rankingModel: RankingModel                                     │
                                                                                      │ - userFeatureStore: Map<String, UserFeature>                     │
                                                                                      ├──────────────────────────────────────────────────────────────────┤
                                                                                      │ + getRecommendations(userId, targetCount)  «AHA 2-stage funnel»  │
                                                                                      │ + recordWatchEvent(userId, video, ratio, liked)  «online shift»  │
                                                                                      └─────────────────────────────────┬────────────────────────────────┘
                                                                                                                        │
                               ┌────────────────────────────────────────────────────────────┬───────────────────────────┴────────────────────────────────────┬───────────────────────────────────────────────────┐
                               │ retrieve                                                   │ rank                                                           │ diversify                                         │ vector math
                               ▼                                                            ▼                                                                ▼                                                   ▼
  ┌────────────────────────────────────────────────────────┐    ┌──────────────────────────────────────────────────────┐    ┌─────────────────────────────────────────────────────────────────┐    ┌───────────────────────────┐
  │                   CandidateGenerator                   │    │                     RankingModel                     │    │                            «static»                             │    │         «static»          │
  ├────────────────────────────────────────────────────────┤    ├──────────────────────────────────────────────────────┤    │                         DiversityFilter                         │    │       EmbeddingMath       │
  │ - videoCatalog: Map<String, VideoFeature>              │    │ - wSimilarity, wEngagement: double                   │    │ + applyDiversity(ranked, scores, catCap, creatorCap, limit)   │    │ + cosineSimilarity(a, b)  │
  ├────────────────────────────────────────────────────────┤    │ - wFreshness: double                                 │    └─────────────────────────────────────────────────────────────────┘    └───────────────────────────┘
  │ + generateCandidates(user, limit)  «cosine retrieval»  │    ├──────────────────────────────────────────────────────┤    └─────────────────────────────────────────────────────────────────┘    └───────────────────────────┘
  └────────────────────────────────────────────────────────┘    │ + calculateRankScore(user, video)  «weighted blend»  │
                                                                └──────────────────────────────────────────────────────┘
                                                                                                                        scores features · updates user vector
                                                                                            ┌───────────────────────────┴────────────────────────────┐
                                                                                            │                                                        │
                                                                                            ▼                                                        ▼
                                                                        ┌───────────────────────────────────────┐        ┌───────────────────────────────────────────────────────┐
                                                                        │             VideoFeature              │        │                      UserFeature                      │
                                                                        ├───────────────────────────────────────┤        ├───────────────────────────────────────────────────────┤
                                                                        │ - videoId, title, category: String    │        │ - userId: String                                      │
                                                                        │ - creatorId: String                   │        │ - watchHistory: List<String>                          │
                                                                        │ - embedding: double[]                 │        │ - embedding: double[]                                 │
                                                                        │ - views, likes: int  createdAt: long  │        │ - categoryPreferences: Map<..>                        │
                                                                        ├───────────────────────────────────────┤        ├───────────────────────────────────────────────────────┤
                                                                        │ + getEngagementRate()                 │        │ + shiftEmbeddingTowards(vec, lr)  «AHA online learn»  │
                                                                        └───────────────────────────────────────┘        └───────────────────────────────────────────────────────┘

  AHA: a FUNNEL keeps latency flat. Stage 1 retrieval is CHEAP (filter watched, sort by cosine sim) and keeps ~3x the target.
  Stage 2 ranking is HEAVY but runs only on the small pool: score = 0.6*sim + 0.3*engagement + 0.1*freshness (all in [0,1]).
  Online loop: finishing a video shifts user vector a learning-rate step toward it (then renormalize). Diversity caps per cat/creator.

  Legend:   ──▶ uses    «static» stateless math/filter    embedding = unit vector    funnel = retrieval -> rank -> diversify
`} />
          <ul>
            <li><strong>VideoFeature and UserFeature</strong>: Hold embedding vectors plus engagement counters, where the user vector shifts toward videos they finish and is renormalized to unit length after each shift.</li>
            <li><strong>RankingModel</strong>: Blends semantic similarity, engagement rate, and freshness decay into one weighted score.</li>
            <li><strong>CandidateGenerator and DiversityFilter</strong>: Retrieve a wide pool cheaply, then cap per-category and per-creator output to break echo chambers.</li>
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
            <li><strong>Facade</strong>: <code>RecommendationService</code> is the single entry point that hides the candidate generator, ranking model, diversity filter and user store from callers.</li>
            <li><strong>Pipeline</strong>: Retrieval, ranking and diversity are fixed sequential stages inside <code>getRecommendations</code>, each consuming the output of the previous one. They are plain collaborators and not interchangeable handlers.</li>
            <li><strong>Copy-on-Write</strong>: <code>UserFeature</code> never mutates its embedding in place. A shift builds a new vector, normalizes it and swaps the reference, so concurrent readers always see a complete vector.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Two-Stage Retrieval, Weighted Ranking & Online Vector Shift",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A recommendation engine cannot score a million videos per request, so it splits the work into a cheap retrieval stage and an expensive ranking stage, then keeps learning from what the user actually watches.</p>
          <h3>Why Two Stages</h3>
          <p>Retrieval casts a wide net cheaply: it filters out already-watched videos and ranks the rest by cosine similarity between the user embedding and each video embedding, keeping a pool several times larger than the final target. Ranking then applies a heavier, multi-feature model to just that small pool. The aha moment is this funnel. Sorting by the light cosine score and running the heavy model on only a small pool keeps latency flat even as the catalog grows.</p>
          <h3>Weighted Multi-Feature Score</h3>
          <p>The ranking model combines three signals into one number: semantic similarity rescaled to a zero-to-one range, historical engagement as likes over views, and a freshness term that decays with age. Fixed weights let the blend be tuned without touching the pipeline, and because every feature lands in the same range, no single signal silently dominates.</p>
          <h3>Online Embedding Shift And Diversity</h3>
          <p>Feedback closes the loop. When a user finishes a large fraction of a video, their embedding moves a learning-rate step toward that video's vector and is renormalized to unit length, so tomorrow's retrieval leans toward what they enjoyed today. A final diversity pass caps how many results share a category or creator, deliberately sacrificing a little raw score to avoid a monotonous echo chamber.</p>
          <ol>
            <li>Retrieve a wide candidate pool by cosine similarity, minus watched items.</li>
            <li>Rescore the pool with a weighted similarity, engagement, and freshness model.</li>
            <li>Cap per-category and per-creator counts for diversity.</li>
            <li>Shift and renormalize the user embedding on high-completion watches.</li>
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
          <h3>Multi-Stage Serving Pipeline & Spatial Shifting</h3>
          <ol>
            <li><strong>Two-Stage Recommender</strong>:
              <ol type="a">
                <li>Retrieve three times the target count of unwatched videos, ordered by cosine similarity to the user&apos;s embedding.</li>
                <li>Score candidate lists using the combined ranking model (60% embedding cosine, 30% engagement rate, 10% freshness).</li>
                <li>Apply diversity caps by walking the ranked list and skipping any video whose category or creator already has its capped number of picks (2 each in the service). If the list is still short, backfill from the skipped videos in score order.</li>
              </ol>
            </li>
            <li><strong>Real-time Vector Shifting</strong>:
              <ol type="a">
                <li>The user watches a video past the threshold: <code>completionRatio &gt; 0.5</code>.</li>
                <li>Shift user profile vectors: <code>U = U + (0.1 * ratio) * (V - U)</code>.</li>
                <li>Normalize the user vector back to unit length.</li>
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
            Recommendation reads and watch events can arrive concurrently for the same user, so the user vector and the video counters are the shared state to protect.
          </p>
          <ul>
            <li><strong>Copy-on-Write User Vector</strong>: In Java the user embedding is a volatile reference. <code>shiftEmbeddingTowards</code> is synchronized, builds a fresh array and swaps it in, so retrieval and ranking never see a half-shifted vector. Retrieval takes one snapshot of the reference for its whole sort so the comparator stays consistent.</li>
            <li><strong>Concurrent Stores</strong>: The video catalog and user store are <code>ConcurrentHashMap</code> instances and the watch history is a <code>CopyOnWriteArrayList</code>. Video view and like counters use synchronized methods.</li>
            <li><strong>Python and TypeScript</strong>: Python guards each object with an <code>RLock</code> and swaps the vector reference the same way. TypeScript runs on one event loop thread, so building a new vector and assigning it is already atomic.</li>
            <li><strong>Known Limitation</strong>: The pipeline runs on the calling thread. There is no parallel scoring, and a watch event can land between the retrieval and ranking stages of a request, which only means one slightly stale score.</li>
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
          <p>Production reference implementations demonstrating vector distance solvers, multi-stage pipelines, and real-time online updates in Java, TypeScript, and Python.</p>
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
          <p>This engine is a multi-stage retrieval-and-ranking pipeline with online feedback, so it connects to other ranking and feed designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/82-tinder-advanced" className="content-internal-link">Tinder Advanced (Elo/Glicko)</Link> shares score-driven candidate ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/83-quora-lld" className="content-internal-link">Quora (LLD)</Link> shares a personalized, scored content feed.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/89-price-compare" className="content-internal-link">Price Comparison</Link> shares ranked retrieval over a catalog.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> hides retrieval, ranking and diversity behind one recommendation service.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps vector math, retrieval, scoring and diversity in separate classes.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Simulator Component
function Simulator() {
  const [user, setUser] = useState<SimUser>({
    id: "u1",
    name: "Alex",
    embedding: [0.3, 0.8], // 2D vector
    watchHistory: [],
    preferredCategories: { "Gaming": 1, "Tech": 1 }
  });

  const [videos, setVideos] = useState<SimVideo[]>([
    { id: "v1", title: "TypeScript Advanced Performance Tricks", category: "Tech", creatorId: "c1", embedding: [0.2, 0.9], views: 1200, likes: 300, hoursAgo: 2 },
    { id: "v2", title: "React Suspense Deep Dive", category: "Tech", creatorId: "c1", embedding: [0.1, 0.95], views: 800, likes: 150, hoursAgo: 5 },
    { id: "v3", title: "Elden Ring Speedrun in 20 Mins", category: "Gaming", creatorId: "c2", embedding: [0.8, 0.2], views: 5000, likes: 2000, hoursAgo: 1 },
    { id: "v4", title: "GTA 6 Map Leak & Analysis", category: "Gaming", creatorId: "c3", embedding: [0.9, 0.1], views: 15000, likes: 4500, hoursAgo: 8 },
    { id: "v5", title: "Healthy Meal Prep For Lazy Programmers", category: "Life", creatorId: "c4", embedding: [-0.4, 0.5], views: 3000, likes: 800, hoursAgo: 12 },
    { id: "v6", title: "How to Make Perfect Espresso at Home", category: "Life", creatorId: "c4", embedding: [-0.3, 0.4], views: 1500, likes: 400, hoursAgo: 24 },
    { id: "v7", title: "Kubernetes Kubecon Highlights", category: "Tech", creatorId: "c5", embedding: [0.3, 0.75], views: 600, likes: 90, hoursAgo: 3 }
  ]);

  const [newVideoTitle, setNewVideoTitle] = useState("");
  const [newVideoCategory, setNewVideoCategory] = useState("Tech");
  const [newVideoCreator, setNewVideoCreator] = useState("c1");
  const [newVideoEmbedX, setNewVideoEmbedX] = useState(0.5);
  const [newVideoEmbedY, setNewVideoEmbedY] = useState(0.5);

  const [completionSlider, setCompletionSlider] = useState(100); // %
  const [isLikedCheck, setIsLikedCheck] = useState(true);

  // Math helper
  const cosineSimilarity2D = (v1: [number, number], v2: [number, number]): number => {
    const dot = v1[0] * v2[0] + v1[1] * v2[1];
    const mag1 = Math.sqrt(v1[0] * v1[0] + v1[1] * v1[1]);
    const mag2 = Math.sqrt(v2[0] * v2[0] + v2[1] * v2[1]);
    if (mag1 === 0 || mag2 === 0) return 0;
    return dot / (mag1 * mag2);
  };

  // Pipeline execution
  // Stage 1: Retrieval pool (filter out watched, sort by cosine sim)
  const retrievalPool = useMemo(() => {
    const watched = new Set(user.watchHistory);
    return videos
      .filter(v => !watched.has(v.id))
      .map(v => {
        const sim = cosineSimilarity2D(user.embedding, v.embedding);
        return { video: v, sim };
      })
      .sort((a, b) => b.sim - a.sim);
  }, [videos, user]);

  // Stage 2: Heavyweight Ranking
  const rankedPool = useMemo(() => {
    return retrievalPool.map(item => {
      const v = item.video;
      const normalizedSim = (item.sim + 1.0) / 2.0; // scale to [0,1]
      const engagement = v.likes / (v.views || 1.0);
      const freshness = 1.0 / (1.0 + (v.hoursAgo / 24.0));

      const totalScore = (normalizedSim * 0.6) + (engagement * 0.3) + (freshness * 0.1);

      return {
        video: v,
        simScore: item.sim,
        engagementScore: engagement,
        freshnessScore: freshness,
        totalScore
      };
    }).sort((a, b) => b.totalScore - a.totalScore);
  }, [retrievalPool]);

  // Stage 3: Diversity filtering
  const finalRecommendations = useMemo(() => {
    const diversified: typeof rankedPool = [];
    const categoryCounts: Record<string, number> = {};
    const creatorCounts: Record<string, number> = {};

    rankedPool.forEach(item => {
      const cat = item.video.category;
      const creator = item.video.creatorId;

      const catCount = categoryCounts[cat] || 0;
      const creatorCount = creatorCounts[creator] || 0;

      // Allow maximum 2 per category & 1 per creator in the recommendations for high diversity
      if (catCount < 2 && creatorCount < 1) {
        diversified.push(item);
        categoryCounts[cat] = catCount + 1;
        creatorCounts[creator] = creatorCount + 1;
      }
    });

    return diversified;
  }, [rankedPool]);

  // Handle Watch Telemetry Submission (Dynamic online shift)
  const handleWatchVideo = (video: SimVideo) => {
    const completionRatio = completionSlider / 100.0;

    // 1. Shift user embedding vector slowly if retention is high (> 50%)
    let newEmbedX = user.embedding[0];
    let newEmbedY = user.embedding[1];

    if (completionRatio > 0.5) {
      const learningRate = 0.15 * completionRatio;
      newEmbedX = user.embedding[0] + learningRate * (video.embedding[0] - user.embedding[0]);
      newEmbedY = user.embedding[1] + learningRate * (video.embedding[1] - user.embedding[1]);

      // Normalize
      const length = Math.sqrt(newEmbedX * newEmbedX + newEmbedY * newEmbedY);
      if (length > 0) {
        newEmbedX /= length;
        newEmbedY /= length;
      }
    }

    // Update video metrics
    setVideos(prev =>
      prev.map(v => {
        if (v.id === video.id) {
          return {
            ...v,
            views: v.views + 1,
            likes: isLikedCheck ? v.likes + 1 : v.likes
          };
        }
        return v;
      })
    );

    // Update User Profile
    setUser(prev => {
      const hist = [...prev.watchHistory, video.id];
      const cats = { ...prev.preferredCategories };
      cats[video.category] = (cats[video.category] || 0) + 1;
      return {
        ...prev,
        watchHistory: hist,
        preferredCategories: cats,
        embedding: [newEmbedX, newEmbedY]
      };
    });
  };

  const handleResetHistory = () => {
    setUser({
      id: "u1",
      name: "Alex",
      embedding: [0.3, 0.8],
      watchHistory: [],
      preferredCategories: { "Gaming": 1, "Tech": 1 }
    });
  };

  const handleAddVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVideoTitle.trim()) return;

    // Normalize embedding vector
    let x = newVideoEmbedX;
    let y = newVideoEmbedY;
    const length = Math.sqrt(x * x + y * y);
    if (length > 0) {
      x /= length;
      y /= length;
    }

    const newV: SimVideo = {
      id: "v-" + Date.now(),
      title: newVideoTitle,
      category: newVideoCategory,
      creatorId: newVideoCreator,
      embedding: [x, y],
      views: 100,
      likes: 10,
      hoursAgo: 0
    };

    setVideos(prev => [newV, ...prev]);
    setNewVideoTitle("");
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
        <span>❖</span> Multi-Stage Video Recommendation Engine
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Explore spatial embeddings, candidate generation stages, multi-feature ranking, and real-time online learning vectors.
      </p>

      {/* Main Grid split */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "20px" }}>

        {/* Left column: User Info, Plot, Add Video */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* User Profile Coordinates */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h4 style={{ color: "#fff", margin: "0" }}>1. User Embedding Coordinates</h4>
              <button
                onClick={handleResetHistory}
                style={{
                  fontSize: "0.75rem",
                  padding: "3px 8px",
                  background: "rgba(239, 68, 68, 0.2)",
                  color: "#f87171",
                  border: "1px solid rgba(239, 68, 68, 0.4)",
                  borderRadius: "4px",
                  cursor: "pointer"
                }}
              >
                Reset User
              </button>
            </div>
            <div style={{ display: "flex", gap: "15px", alignItems: "center" }}>
              <div style={{
                flex: "1",
                padding: "10px",
                background: "rgba(0,0,0,0.3)",
                borderRadius: "8px",
                fontSize: "0.8rem",
                color: "#cbd5e1"
              }}>
                <div><strong>User:</strong> {user.name}</div>
                <div style={{ marginTop: "4px" }}>
                  <strong>Embedding:</strong> [{user.embedding[0].toFixed(2)}, {user.embedding[1].toFixed(2)}]
                </div>
                <div style={{ marginTop: "4px" }}>
                  <strong>Watch History Count:</strong> {user.watchHistory.length} videos
                </div>
              </div>

              {/* 2D Embedding visualization space */}
              <div style={{
                width: "100px",
                height: "100px",
                border: "1px dashed rgba(255,255,255,0.2)",
                borderRadius: "50%",
                position: "relative",
                background: "rgba(0,0,0,0.4)"
              }}>
                <div style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  fontSize: "0.6rem",
                  color: "rgba(255,255,255,0.2)"
                }}>
                  (0, 0)
                </div>
                {/* User point */}
                <div style={{
                  position: "absolute",
                  left: (user.embedding[0] + 1) * 50 + "%",
                  top: (1 - user.embedding[1]) * 50 + "%",
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  background: "#f43f5e",
                  transform: "translate(-50%, -50%)",
                  boxShadow: "0 0 8px #f43f5e"
                }} title="User Embedding" />
              </div>
            </div>
          </div>

          {/* Watch Options (Interactive Feedback modifiers) */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>2. Real-Time Telemetry Sandbox</h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#cbd5e1" }}>
                <span>Watch Completion Retention:</span>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{completionSlider}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={completionSlider}
                onChange={e => setCompletionSlider(Number(e.target.value))}
                style={{ cursor: "pointer" }}
              />
              <label style={{ display: "flex", alignItems: "center", gap: "8px", color: "#cbd5e1", fontSize: "0.8rem", cursor: "pointer", marginTop: "5px" }}>
                <input
                  type="checkbox"
                  checked={isLikedCheck}
                  onChange={e => setIsLikedCheck(e.target.checked)}
                />
                Like video on completion (upvotes catalog quality)
              </label>
            </div>
          </div>

          {/* Add Video to Catalog */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>3. Register New Video</h4>
            <form onSubmit={handleAddVideo} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input
                type="text"
                placeholder="Video Title"
                value={newVideoTitle}
                onChange={e => setNewVideoTitle(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
                required
              />
              <div style={{ display: "flex", gap: "10px" }}>
                <select
                  value={newVideoCategory}
                  onChange={e => setNewVideoCategory(e.target.value)}
                  style={{
                    flex: "1",
                    padding: "6px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value="Tech">Tech</option>
                  <option value="Gaming">Gaming</option>
                  <option value="Life">Life</option>
                </select>
                <select
                  value={newVideoCreator}
                  onChange={e => setNewVideoCreator(e.target.value)}
                  style={{
                    flex: "1",
                    padding: "6px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value="c1">Creator 1</option>
                  <option value="c2">Creator 2</option>
                  <option value="c4">Creator 4</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Set Spatial Coordinates (X / Y):</span>
                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>X:</span>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.1"
                    value={newVideoEmbedX}
                    onChange={e => setNewVideoEmbedX(Number(e.target.value))}
                    style={{ flex: "1" }}
                  />
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Y:</span>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.1"
                    value={newVideoEmbedY}
                    onChange={e => setNewVideoEmbedY(Number(e.target.value))}
                    style={{ flex: "1" }}
                  />
                </div>
              </div>
              <button type="submit" style={{
                padding: "8px",
                background: "#10b981",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontWeight: "bold"
              }}>
                Add to Catalog
              </button>
            </form>
          </div>

        </div>

        {/* Right column: Pipelines Stages */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Recommendation Stages Visualization */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>4. Recommendations Serving Pipeline</h4>

            {/* Stage 1: Retrieval Pool */}
            <details open style={{ marginBottom: "10px", cursor: "pointer" }}>
              <summary style={{ color: "#8ab4f8", fontSize: "0.85rem", fontWeight: "bold" }}>
                Stage 1: Retrieval Pool ({retrievalPool.length} unwatched candidates)
              </summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px", background: "rgba(0,0,0,0.15)", padding: "8px", borderRadius: "6px" }}>
                {retrievalPool.slice(0, 4).map(item => (
                  <div key={item.video.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#cbd5e1" }}>
                    <span>{item.video.title.substring(0, 30)}...</span>
                    <span style={{ color: "#a5f3fc" }}>Cosine Sim: {item.sim.toFixed(2)}</span>
                  </div>
                ))}
                {retrievalPool.length > 4 && (
                  <div style={{ fontSize: "0.7rem", color: "#64748b", fontStyle: "italic" }}>
                    + {retrievalPool.length - 4} more candidates retrieved...
                  </div>
                )}
              </div>
            </details>

            {/* Stage 2: Heavyweight Ranking Model */}
            <details open style={{ marginBottom: "10px", cursor: "pointer" }}>
              <summary style={{ color: "#e9d5ff", fontSize: "0.85rem", fontWeight: "bold" }}>
                Stage 2: Heavyweight Scoring (Similarity 60%, Engagement 30%, Freshness 10%)
              </summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px", background: "rgba(0,0,0,0.15)", padding: "8px", borderRadius: "6px" }}>
                {rankedPool.slice(0, 3).map(item => (
                  <div key={item.video.id} style={{ fontSize: "0.75rem", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "4px" }}>
                    <div style={{ color: "#fff", display: "flex", justifyContent: "space-between" }}>
                      <span>{item.video.title.substring(0, 30)}...</span>
                      <span style={{ color: "#f472b6" }}>Score: {item.totalScore.toFixed(2)}</span>
                    </div>
                    <div style={{ color: "#94a3b8", fontSize: "0.65rem", display: "flex", gap: "10px", marginTop: "2px" }}>
                      <span>Sim factor: {((item.simScore + 1) / 2 * 0.6).toFixed(2)}</span>
                      <span>Engage: {(item.engagementScore * 0.3).toFixed(2)}</span>
                      <span>Fresh: {(item.freshnessScore * 0.1).toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </details>

            {/* Stage 3: Diversification filter outputs */}
            <div>
              <div style={{ color: "#86efac", fontSize: "0.85rem", fontWeight: "bold", marginBottom: "8px" }}>
                Stage 3: Diversified Recommendations (Max 2/Category, Max 1/Creator)
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {finalRecommendations.length === 0 ? (
                  <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.8rem", padding: "10px" }}>
                    No candidates passed the diversity filters! Try resetting user history.
                  </div>
                ) : (
                  finalRecommendations.map(item => (
                    <div key={item.video.id} style={{
                      padding: "10px",
                      background: "rgba(0,0,0,0.2)",
                      border: "1px solid rgba(255,255,255,0.05)",
                      borderRadius: "6px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <div>
                        <h5 style={{ color: "#fff", margin: "0 0 4px 0", fontSize: "0.8rem" }}>{item.video.title}</h5>
                        <div style={{ display: "flex", gap: "8px", fontSize: "0.7rem", color: "#94a3b8" }}>
                          <span style={{ background: "rgba(255,255,255,0.06)", padding: "1px 4px", borderRadius: "3px" }}>
                            {item.video.category}
                          </span>
                          <span>Views: {item.video.views}</span>
                          <span>Likes: {item.video.likes}</span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleWatchVideo(item.video)}
                        style={{
                          padding: "5px 10px",
                          background: "#10b981",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer",
                          fontSize: "0.75rem",
                          fontWeight: "bold"
                        }}
                      >
                        Watch Video
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>

        </div>

      </div>

    </div>
  );
}
