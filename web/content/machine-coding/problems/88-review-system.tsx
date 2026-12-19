"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Review & Rating System";
export const summary = "Design a product review system supporting rating submission, verified-purchase tagging, spam filtering, weighted average computation, and helpful vote ranking.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Weighted Average, Spam Filter";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum ReviewStatus {
    ACTIVE,
    FLAGGED_SPAM,
    UNDER_REVIEW
}

class Review {
    private final String reviewId;
    private final String userId;
    private final String productId;
    private final int rating;
    private final String reviewText;
    private final boolean isVerified;
    private ReviewStatus status;
    private final long createdAt;
    private final AtomicInteger upvotes = new AtomicInteger(0);
    private final AtomicInteger downvotes = new AtomicInteger(0);

    public Review(String userId, String productId, int rating, String reviewText, boolean isVerified) {
        this.reviewId = UUID.randomUUID().toString();
        this.userId = userId;
        this.productId = productId;
        this.rating = rating;
        this.reviewText = reviewText;
        this.isVerified = isVerified;
        this.status = ReviewStatus.ACTIVE;
        this.createdAt = System.currentTimeMillis();
    }

    public String getReviewId() { return reviewId; }
    public String getUserId() { return userId; }
    public String getProductId() { return productId; }
    public int getRating() { return rating; }
    public String getReviewText() { return reviewText; }
    public boolean isVerified() { return isVerified; }
    public ReviewStatus getStatus() { return status; }
    public void setStatus(ReviewStatus status) { this.status = status; }
    public long getCreatedAt() { return createdAt; }

    public int getUpvotes() { return upvotes.get(); }
    public int getDownvotes() { return downvotes.get(); }

    public void upvote() { upvotes.incrementAndGet(); }
    public void downvote() { downvotes.incrementAndGet(); }

    public double getHelpfulScore() {
        int up = upvotes.get();
        int down = downvotes.get();
        if (up + down == 0) return 0.0;
        return (double) up / (up + down);
    }
}

interface SpamFilter {
    boolean isSpam(Review review);
}

class ContentDuplicationFilter implements SpamFilter {
    private final Map<String, List<String>> userReviewTexts = new ConcurrentHashMap<>();

    @Override
    public boolean isSpam(Review review) {
        List<String> existing = userReviewTexts.computeIfAbsent(review.getUserId(), u -> new ArrayList<>());
        synchronized (existing) {
            for (String text : existing) {
                if (calculateSimilarity(text, review.getReviewText()) > 0.8) {
                    return true;
                }
            }
            existing.add(review.getReviewText());
            return false;
        }
    }

    private double calculateSimilarity(String s1, String s2) {
        if (s1 == null || s2 == null) return 0.0;
        Set<String> words1 = new HashSet<>(Arrays.asList(s1.toLowerCase().split("\\\\s+")));
        Set<String> words2 = new HashSet<>(Arrays.asList(s2.toLowerCase().split("\\\\s+")));
        
        Set<String> intersection = new HashSet<>(words1);
        intersection.retainAll(words2);
        
        Set<String> union = new HashSet<>(words1);
        union.addAll(words2);
        
        if (union.isEmpty()) return 0.0;
        return (double) intersection.size() / union.size();
    }
}

class VelocityAbuseFilter implements SpamFilter {
    private final Map<String, Long> userLastSubmitTime = new ConcurrentHashMap<>();
    private static final long COOLDOWN_MS = 5000;

    @Override
    public boolean isSpam(Review review) {
        long now = System.currentTimeMillis();
        boolean[] tooFast = {false};
        userLastSubmitTime.compute(review.getUserId(), (user, lastSubmit) -> {
            if (lastSubmit != null && (now - lastSubmit) < COOLDOWN_MS) {
                tooFast[0] = true;
                return lastSubmit;
            }
            return now;
        });
        return tooFast[0];
    }
}

class RatingAggregation {
    private final double weightedAverage;
    private final double simpleAverage;
    private final int totalCount;

    public RatingAggregation(double weightedAverage, double simpleAverage, int totalCount) {
        this.weightedAverage = weightedAverage;
        this.simpleAverage = simpleAverage;
        this.totalCount = totalCount;
    }

    public double getWeightedAverage() { return weightedAverage; }
    public double getSimpleAverage() { return simpleAverage; }
    public int getTotalCount() { return totalCount; }
}

class RatingAggregator {
    public RatingAggregation aggregate(Collection<Review> reviews) {
        double sumVerified = 0;
        int countVerified = 0;
        double sumUnverified = 0;
        int countUnverified = 0;

        for (Review r : reviews) {
            if (r.getStatus() != ReviewStatus.ACTIVE) {
                continue;
            }
            if (r.isVerified()) {
                sumVerified += r.getRating();
                countVerified++;
            } else {
                sumUnverified += r.getRating();
                countUnverified++;
            }
        }

        int totalCount = countVerified + countUnverified;
        if (totalCount == 0) {
            return new RatingAggregation(0.0, 0.0, 0);
        }

        double weightedNum = (1.5 * sumVerified) + sumUnverified;
        double weightedDen = (1.5 * countVerified) + countUnverified;
        double weightedAverage = weightedNum / weightedDen;

        double simpleAverage = (sumVerified + sumUnverified) / totalCount;

        return new RatingAggregation(weightedAverage, simpleAverage, totalCount);
    }
}

class ReviewRanker {
    public List<Review> sort(List<Review> reviews) {
        List<Review> sorted = new ArrayList<>(reviews);
        sorted.sort((r1, r2) -> {
            if (r1.getStatus() != r2.getStatus()) {
                return r1.getStatus() == ReviewStatus.ACTIVE ? -1 : 1;
            }
            int compareVotes = Double.compare(r2.getHelpfulScore(), r1.getHelpfulScore());
            if (compareVotes != 0) {
                return compareVotes;
            }
            return Long.compare(r2.getCreatedAt(), r1.getCreatedAt());
        });
        return sorted;
    }
}

class ReviewManager {
    private final Map<String, List<Review>> productReviews = new ConcurrentHashMap<>();
    private final List<SpamFilter> spamFilters = new CopyOnWriteArrayList<>();
    private final RatingAggregator aggregator = new RatingAggregator();
    private final ReviewRanker ranker = new ReviewRanker();

    public void addSpamFilter(SpamFilter filter) {
        spamFilters.add(filter);
    }

    public boolean submitReview(Review review) {
        for (SpamFilter filter : spamFilters) {
            if (filter.isSpam(review)) {
                review.setStatus(ReviewStatus.FLAGGED_SPAM);
                System.out.println("🚨 SPAM ALERT: Review by " + review.getUserId() + " flagged as spam.");
                productReviews.computeIfAbsent(review.getProductId(), p -> new CopyOnWriteArrayList<>()).add(review);
                return false;
            }
        }
        productReviews.computeIfAbsent(review.getProductId(), p -> new CopyOnWriteArrayList<>()).add(review);
        System.out.println("✅ REVIEW ACCEPTED: Review by " + review.getUserId() + " successfully submitted.");
        return true;
    }

    public RatingAggregation getProductRating(String productId) {
        List<Review> reviews = productReviews.getOrDefault(productId, Collections.emptyList());
        return aggregator.aggregate(reviews);
    }

    public List<Review> getSortedReviews(String productId) {
        List<Review> reviews = productReviews.getOrDefault(productId, Collections.emptyList());
        return ranker.sort(reviews);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA REVIEW & RATING SYSTEM SIMULATION ===");
        ReviewManager manager = new ReviewManager();
        manager.addSpamFilter(new ContentDuplicationFilter());
        manager.addSpamFilter(new VelocityAbuseFilter());

        String productId = "PROD-100";

        Review r1 = new Review("alice_dev", productId, 5, "Absolutely outstanding quality. Easily worth the price.", true);
        Review r2 = new Review("dan_commerce", productId, 4, "Very solid construction. A bit tight on the ears but overall great aviators.", true);
        Review r3 = new Review("unverified_guy", productId, 2, "Decent glasses but delivery took too long.", false);

        manager.submitReview(r1);
        manager.submitReview(r2);
        manager.submitReview(r3);

        r1.upvote(); r1.upvote(); r1.upvote(); r1.downvote();
        r2.upvote(); r2.upvote();

        RatingAggregation aggBefore = manager.getProductRating(productId);
        System.out.println("\\nInitial Aggregated Rating:");
        System.out.println(" - Total Active Reviews: " + aggBefore.getTotalCount());
        System.out.printf(" - Simple Average Rating: %.2f\\n", aggBefore.getSimpleAverage());
        System.out.printf(" - Weighted Average Rating: %.2f (Verified purchases given 1.5x weight)\\n", aggBefore.getWeightedAverage());

        System.out.println("\\nSubmitting spam review with same content from same user...");
        Review rSpamDupe = new Review("alice_dev", productId, 5, "Absolutely outstanding quality. Easily worth the price.", true);
        manager.submitReview(rSpamDupe);

        System.out.println("\\nSubmitting rapid consecutive reviews (velocity check)...");
        Review rVelocity1 = new Review("fast_typer", productId, 5, "Great product!", false);
        Review rVelocity2 = new Review("fast_typer", productId, 5, "Loved the packaging too!", false);
        manager.submitReview(rVelocity1);
        manager.submitReview(rVelocity2);

        System.out.println("\\nSorted Active Reviews by Helpfulness & Date:");
        List<Review> sorted = manager.getSortedReviews(productId);
        for (Review r : sorted) {
            if (r.getStatus() == ReviewStatus.ACTIVE) {
                System.out.printf(" - User: %s | Rating: %d | Helpful Ratio: %.2f | Verified: %s | Text: \\\"%s\\\"\\n",
                    r.getUserId(), r.getRating(), r.getHelpfulScore(), r.isVerified(), r.getReviewText());
            }
        }

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum ReviewStatus {
  ACTIVE = "ACTIVE",
  FLAGGED_SPAM = "FLAGGED_SPAM",
  UNDER_REVIEW = "UNDER_REVIEW"
}

export class Review {
  public reviewId: string;
  public status: ReviewStatus = ReviewStatus.ACTIVE;
  public createdAt: number = Date.now();
  public upvotes: number = 0;
  public downvotes: number = 0;

  constructor(
    public userId: string,
    public productId: string,
    public rating: number,
    public reviewText: string,
    public isVerified: boolean
  ) {
    this.reviewId = Math.random().toString(36).substring(2, 9);
  }

  public getHelpfulScore(): number {
    const total = this.upvotes + this.downvotes;
    return total === 0 ? 0 : this.upvotes / total;
  }
}

export interface SpamFilter {
  isSpam(review: Review): boolean;
}

export class ContentDuplicationFilter implements SpamFilter {
  private userReviewTexts = new Map<string, string[]>();

  public isSpam(review: Review): boolean {
    if (!this.userReviewTexts.has(review.userId)) {
      this.userReviewTexts.set(review.userId, []);
    }
    const existing = this.userReviewTexts.get(review.userId)!;
    for (const text of existing) {
      if (this.calculateSimilarity(text, review.reviewText) > 0.8) {
        return true;
      }
    }
    existing.push(review.reviewText);
    return false;
  }

  private calculateSimilarity(s1: string, s2: string): number {
    const words1 = new Set(s1.toLowerCase().split(/\\s+/));
    const words2 = new Set(s2.toLowerCase().split(/\\s+/));
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    return union.size === 0 ? 0 : intersection.size / union.size;
  }
}

export class VelocityAbuseFilter implements SpamFilter {
  private userLastSubmitTime = new Map<string, number>();
  private readonly cooldownMs = 5000;

  public isSpam(review: Review): boolean {
    const now = Date.now();
    const lastSubmit = this.userLastSubmitTime.get(review.userId);
    if (lastSubmit && (now - lastSubmit) < this.cooldownMs) {
      return true;
    }
    this.userLastSubmitTime.set(review.userId, now);
    return false;
  }
}

export interface RatingAggregation {
  weightedAverage: number;
  simpleAverage: number;
  totalCount: number;
}

export class RatingAggregator {
  public aggregate(reviews: Review[]): RatingAggregation {
    let sumVerified = 0;
    let countVerified = 0;
    let sumUnverified = 0;
    let countUnverified = 0;

    reviews.forEach(r => {
      if (r.status !== ReviewStatus.ACTIVE) {
        return;
      }
      if (r.isVerified) {
        sumVerified += r.rating;
        countVerified++;
      } else {
        sumUnverified += r.rating;
        countUnverified++;
      }
    });

    const totalCount = countVerified + countUnverified;
    if (totalCount === 0) {
      return { weightedAverage: 0, simpleAverage: 0, totalCount: 0 };
    }

    const weightedNum = (1.5 * sumVerified) + sumUnverified;
    const weightedDen = (1.5 * countVerified) + countUnverified;
    const weightedAverage = weightedNum / weightedDen;

    const simpleAverage = (sumVerified + sumUnverified) / totalCount;

    return { weightedAverage, simpleAverage, totalCount };
  }
}

export class ReviewRanker {
  public sort(reviews: Review[]): Review[] {
    return [...reviews].sort((r1, r2) => {
      if (r1.status !== r2.status) {
        return r1.status === ReviewStatus.ACTIVE ? -1 : 1;
      }
      const scoreCompare = r2.getHelpfulScore() - r1.getHelpfulScore();
      if (scoreCompare !== 0) {
        return scoreCompare;
      }
      return r2.createdAt - r1.createdAt;
    });
  }
}

export class ReviewManager {
  private productReviews = new Map<string, Review[]>();
  private spamFilters: SpamFilter[] = [];
  private aggregator = new RatingAggregator();
  private ranker = new ReviewRanker();

  public addSpamFilter(filter: SpamFilter): void {
    this.spamFilters.push(filter);
  }

  public submitReview(review: Review): boolean {
    for (const filter of this.spamFilters) {
      if (filter.isSpam(review)) {
        review.status = ReviewStatus.FLAGGED_SPAM;
        console.log("🚨 SPAM ALERT: Review by " + review.userId + " flagged as spam.");
        if (!this.productReviews.has(review.productId)) {
          this.productReviews.set(review.productId, []);
        }
        this.productReviews.get(review.productId)!.push(review);
        return false;
      }
    }
    if (!this.productReviews.has(review.productId)) {
      this.productReviews.set(review.productId, []);
    }
    this.productReviews.get(review.productId)!.push(review);
    console.log("✅ REVIEW ACCEPTED: Review by " + review.userId + " successfully submitted.");
    return true;
  }

  public getProductRating(productId: string): RatingAggregation {
    const reviews = this.productReviews.get(productId) ?? [];
    return this.aggregator.aggregate(reviews);
  }

  public getSortedReviews(productId: string): Review[] {
    const reviews = this.productReviews.get(productId) ?? [];
    return this.ranker.sort(reviews);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS REVIEW & RATING SYSTEM DEMO ===");
  const manager = new ReviewManager();
  manager.addSpamFilter(new ContentDuplicationFilter());
  manager.addSpamFilter(new VelocityAbuseFilter());

  const productId = "PROD-100";

  const r1 = new Review("alice_dev", productId, 5, "Absolutely outstanding quality. Easily worth the price.", true);
  const r2 = new Review("dan_commerce", productId, 4, "Very solid construction. A bit tight on the ears but overall great aviators.", true);
  const r3 = new Review("unverified_guy", productId, 2, "Decent glasses but delivery took too long.", false);

  manager.submitReview(r1);
  manager.submitReview(r2);
  manager.submitReview(r3);

  r1.upvotes = 3;
  r1.downvotes = 1;
  r2.upvotes = 2;
  r2.downvotes = 0;

  const aggBefore = manager.getProductRating(productId);
  console.log("\\nInitial Aggregated Rating:");
  console.log(" - Total Active Reviews: " + aggBefore.totalCount);
  console.log(" - Simple Average Rating: " + aggBefore.simpleAverage.toFixed(2));
  console.log(" - Weighted Average Rating: " + aggBefore.weightedAverage.toFixed(2) + " (Verified purchases given 1.5x weight)");

  console.log("\\nSubmitting spam review with same content from same user...");
  const rSpamDupe = new Review("alice_dev", productId, 5, "Absolutely outstanding quality. Easily worth the price.", true);
  manager.submitReview(rSpamDupe);

  console.log("\\nSubmitting rapid consecutive reviews (velocity check)...");
  const rVelocity1 = new Review("fast_typer", productId, 5, "Great product!", false);
  const rVelocity2 = new Review("fast_typer", productId, 5, "Loved the packaging too!", false);
  manager.submitReview(rVelocity1);
  manager.submitReview(rVelocity2);

  console.log("\\nSorted Active Reviews by Helpfulness & Date:");
  const sorted = manager.getSortedReviews(productId);
  sorted.forEach(r => {
    if (r.status === ReviewStatus.ACTIVE) {
      console.log(" - User: " + r.userId + " | Rating: " + r.rating + " | Helpful Ratio: " + r.getHelpfulScore().toFixed(2) + " | Verified: " + r.isVerified + " | Text: \\\"" + r.reviewText + "\\\"");
    }
  });

  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import re
import threading
from enum import Enum
from typing import Dict, List, Set, Tuple
from abc import ABC, abstractmethod

class ReviewStatus(Enum):
    ACTIVE = "ACTIVE"
    FLAGGED_SPAM = "FLAGGED_SPAM"
    UNDER_REVIEW = "UNDER_REVIEW"


class Review:
    def __init__(self, user_id: str, product_id: str, rating: int, text: str, is_verified: bool):
        self._lock = threading.RLock()
        self.review_id = str(int(time.time() * 1000))
        self.user_id = user_id
        self.product_id = product_id
        self.rating = rating
        self.review_text = text
        self.is_verified = is_verified
        self._status = ReviewStatus.ACTIVE
        self.created_at = int(time.time() * 1000)
        self._upvotes = 0
        self._downvotes = 0

    @property
    def status(self) -> ReviewStatus:
        with self._lock:
            return self._status

    @status.setter
    def status(self, val: ReviewStatus):
        with self._lock:
            self._status = val

    @property
    def upvotes(self) -> int:
        with self._lock:
            return self._upvotes

    @upvotes.setter
    def upvotes(self, val: int):
        with self._lock:
            self._upvotes = val

    @property
    def downvotes(self) -> int:
        with self._lock:
            return self._downvotes

    @downvotes.setter
    def downvotes(self, val: int):
        with self._lock:
            self._downvotes = val

    def upvote(self) -> None:
        with self._lock:
            self._upvotes += 1

    def downvote(self) -> None:
        with self._lock:
            self._downvotes += 1

    def get_helpful_score(self) -> float:
        with self._lock:
            total = self._upvotes + self._downvotes
            return 0.0 if total == 0 else self._upvotes / total


class SpamFilter(ABC):
    @abstractmethod
    def is_spam(self, review: Review) -> bool:
        pass


class ContentDuplicationFilter(SpamFilter):
    def __init__(self):
        self._lock = threading.RLock()
        self.user_review_texts: Dict[str, List[str]] = {}

    def is_spam(self, review: Review) -> bool:
        with self._lock:
            user_id = review.user_id
            if user_id not in self.user_review_texts:
                self.user_review_texts[user_id] = []
            
            existing = self.user_review_texts[user_id]
            for text in existing:
                if self._calculate_similarity(text, review.review_text) > 0.8:
                    return True
            existing.append(review.review_text)
            return False

    def _calculate_similarity(self, s1: str, s2: str) -> float:
        words1 = set(re.findall(r'\\w+', s1.lower()))
        words2 = set(re.findall(r'\\w+', s2.lower()))
        intersection = words1.intersection(words2)
        union = words1.union(words2)
        return 0.0 if not union else len(intersection) / len(union)


class VelocityAbuseFilter(SpamFilter):
    def __init__(self):
        self._lock = threading.RLock()
        self.user_last_submit_time: Dict[str, float] = {}
        self.cooldown_ms = 5000

    def is_spam(self, review: Review) -> bool:
        with self._lock:
            now = int(time.time() * 1000)
            last_submit = self.user_last_submit_time.get(review.user_id)
            if last_submit is not None and (now - last_submit) < self.cooldown_ms:
                return True
            self.user_last_submit_time[review.user_id] = now
            return False


class RatingAggregation:
    def __init__(self, weighted_average: float, simple_average: float, total_count: int):
        self.weighted_average = weighted_average
        self.simple_average = simple_average
        self.total_count = total_count


class RatingAggregator:
    def aggregate(self, reviews: List[Review]) -> RatingAggregation:
        sum_verified = 0.0
        count_verified = 0
        sum_unverified = 0.0
        count_unverified = 0

        for r in reviews:
            if r.status != ReviewStatus.ACTIVE:
                continue
            if r.is_verified:
                sum_verified += r.rating
                count_verified += 1
            else:
                sum_unverified += r.rating
                count_unverified += 1

        total_count = count_verified + count_unverified
        if total_count == 0:
            return RatingAggregation(0.0, 0.0, 0)

        weighted_num = (1.5 * sum_verified) + sum_unverified
        weighted_den = (1.5 * count_verified) + count_unverified
        weighted_average = weighted_num / weighted_den

        simple_average = (sum_verified + sum_unverified) / total_count

        return RatingAggregation(weighted_average, simple_average, total_count)


class ReviewRanker:
    def sort(self, reviews: List[Review]) -> List[Review]:
        def key_func(r: Review):
            status_order = 0 if r.status == ReviewStatus.ACTIVE else 1
            return (status_order, -r.get_helpful_score(), -r.created_at)
        
        return sorted(reviews, key=key_func)


class ReviewManager:
    def __init__(self):
        self._lock = threading.RLock()
        self.product_reviews: Dict[str, List[Review]] = {}
        self.spam_filters: List[SpamFilter] = []
        self.aggregator = RatingAggregator()
        self.ranker = ReviewRanker()

    def add_spam_filter(self, spam_filter: SpamFilter) -> None:
        with self._lock:
            self.spam_filters.append(spam_filter)

    def submit_review(self, review: Review) -> bool:
        with self._lock:
            for spam_filter in self.spam_filters:
                if spam_filter.is_spam(review):
                    review.status = ReviewStatus.FLAGGED_SPAM
                    print("🚨 SPAM ALERT: Review by " + review.user_id + " flagged as spam.")
                    if review.product_id not in self.product_reviews:
                        self.product_reviews[review.product_id] = []
                    self.product_reviews[review.product_id].append(review)
                    return False
            
            if review.product_id not in self.product_reviews:
                self.product_reviews[review.product_id] = []
            self.product_reviews[review.product_id].append(review)
            print("✅ REVIEW ACCEPTED: Review by " + review.user_id + " successfully submitted.")
            return True

    def get_product_rating(self, product_id: str) -> RatingAggregation:
        with self._lock:
            reviews = list(self.product_reviews.get(product_id, []))
        return self.aggregator.aggregate(reviews)

    def get_sorted_reviews(self, product_id: str) -> List[Review]:
        with self._lock:
            reviews = list(self.product_reviews.get(product_id, []))
        return self.ranker.sort(reviews)


if __name__ == "__main__":
    print("=== PYTHON REVIEW & RATING SYSTEM SIMULATION ===")
    manager = ReviewManager()
    manager.add_spam_filter(ContentDuplicationFilter())
    manager.add_spam_filter(VelocityAbuseFilter())

    product_id = "PROD-100"

    r1 = Review("alice_dev", product_id, 5, "Absolutely outstanding quality. Easily worth the price.", True)
    r2 = Review("dan_commerce", product_id, 4, "Very solid construction. A bit tight on the ears but overall great aviators.", True)
    r3 = Review("unverified_guy", product_id, 2, "Decent glasses but delivery took too long.", False)

    manager.submit_review(r1)
    manager.submit_review(r2)
    manager.submit_review(r3)

    # Votes
    r1.upvotes = 3
    r1.downvotes = 1
    r2.upvotes = 2
    r2.downvotes = 0

    agg_before = manager.get_product_rating(product_id)
    print("\\nInitial Aggregated Rating:")
    print(" - Total Active Reviews: " + str(agg_before.total_count))
    print(" - Simple Average Rating: " + f"{agg_before.simple_average:.2f}")
    print(" - Weighted Average Rating: " + f"{agg_before.weighted_average:.2f}" + " (Verified purchases given 1.5x weight)")

    print("\\nSubmitting spam review with same content from same user...")
    r_spam_dupe = Review("alice_dev", product_id, 5, "Absolutely outstanding quality. Easily worth the price.", True)
    manager.submit_review(r_spam_dupe)

    print("\\nSubmitting rapid consecutive reviews (velocity check)...")
    r_velocity1 = Review("fast_typer", product_id, 5, "Great product!", False)
    r_velocity2 = Review("fast_typer", product_id, 5, "Loved the packaging too!", False)
    manager.submit_review(r_velocity1)
    manager.submit_review(r_velocity2)

    print("\\nSorted Active Reviews by Helpfulness & Date:")
    sorted_reviews = manager.get_sorted_reviews(product_id)
    for r in sorted_reviews:
        if r.status == ReviewStatus.ACTIVE:
            print(" - User: " + r.user_id + " | Rating: " + str(r.rating) + " | Helpful Ratio: " + f"{r.get_helpful_score():.2f}" + " | Verified: " + str(r.is_verified) + " | Text: \\\"" + r.review_text + "\\\"")

    print("=== END OF PYTHON SIMULATION ===")
`;


export const content: ProblemContent = {
  slug: "88-review-system",
  quickCard: {
    kind: "lld",
    entities: [
      "ReviewManager",
      "Review",
      "ReviewStatus",
      "SpamFilter",
      "ContentDuplicationFilter",
      "VelocityAbuseFilter",
      "RatingAggregator",
      "ReviewRanker",
    ],
    patterns: [
      { pattern: "Chain of Responsibility", where: "`ReviewManager.submitReview()` runs ordered `SpamFilter`s and the first one to flag a review stops the chain." },
      { pattern: "Strategy", where: "`SpamFilter` hides interchangeable rules (`ContentDuplicationFilter`, `VelocityAbuseFilter`) from `ReviewManager`." },
    ],
    keyIdea: "Three small independent rules. Spam checks short-circuit in a chain. The headline score is `(1.5*sumVerified + sumUnverified) / (1.5*cntVerified + cntUnverified)`. Ranking sorts by upvotes over total votes, then recency.",
    hazard: "Lost helpful votes and concurrent submissions from one user both passing a filter. Votes are `AtomicInteger`, each filter guards its per-user state, and only `ACTIVE` reviews count so spam cannot skew the average.",
    extensions: [
      "Add a profanity or bot `SpamFilter` by appending it to the list, with no edit to existing filters.",
      "Rank by a Wilson lower bound so one vote out of one does not outrank 90 out of 100.",
      "Update the stored aggregate incrementally on each accepted review instead of rescanning the list.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a profanity filter and a bot filter. Where do they go, and does the order matter?",
        answer: "Each one implements SpamFilter and is registered with ReviewManager.addSpamFilter, so submitReview does not change. The order does matter. The filters run in insertion order inside a CopyOnWriteArrayList, and the first hit stops the chain. ContentDuplicationFilter remembers text as a side effect, so cheap stateless filters such as profanity should be added before it. Otherwise a review that a later filter rejects still pollutes the stored history.",
        level: "senior",
      },
      {
        question: "One user double-clicks submit and two identical reviews arrive on two threads. Can both pass?",
        answer: "No, for the two shipped filters. ContentDuplicationFilter takes a synchronized block on that user's text list, so the second thread compares against the first text and gets flagged. VelocityAbuseFilter does its check and its timestamp write inside a single ConcurrentHashMap compute call, so only one thread wins inside the 5 second window. The gap is the Review status field. It is a plain field, so a reader on another thread may briefly see a stale status.",
        level: "senior",
      },
      {
        question: "Why does an honest retry get flagged as a duplicate after the velocity cooldown?",
        answer: "ContentDuplicationFilter.isSpam adds the review text to the user's list the moment it passes, and it runs before VelocityAbuseFilter. If velocity then rejects the review, the text is already stored. When the user retries after 5 seconds, the duplication filter flags the same text. The fix is to split each filter into a pure check and a record step, and have ReviewManager call record only after every filter passes. The cost is a wider SpamFilter interface and a second pass over the chain.",
        level: "staff",
      },
      {
        question: "How do you test the 5 second cooldown without sleeping?",
        answer: "As written, VelocityAbuseFilter calls System.currentTimeMillis directly, so a test cannot control time. Add a constructor that takes a LongSupplier clock and default it to the system clock. The test then submits at time 0, submits again at 4999 and expects spam, and submits at 5000 and expects acceptance, because the check is strictly less than the cooldown. Review.createdAt has the same hard-wired clock, so ranking tie-break tests need the same seam.",
        level: "senior",
      },
      {
        question: "One vote out of one outranks 90 out of 100. How do you fix ranking, and what else can go wrong in the sort?",
        answer: "Review.getHelpfulScore returns upvotes over total, so a single upvote scores 1.0 and beats 0.9. Swap the score for a Wilson lower bound inside the same method, and ReviewRanker needs no change. A second risk is that the comparator reads two AtomicIntegers per call while votes keep arriving. A score that changes mid-sort can make Java throw a comparison contract error. Snapshot every score into a map before sorting, at the cost of one extra pass.",
        level: "staff",
      },
      {
        question: "getProductRating rescans every review. How do you make it incremental, and what breaks?",
        answer: "Keep four per-product running totals for verified sum, verified count, unverified sum and unverified count, and update them when submitReview accepts a review. The catch is that status changes later, for example a moderator moving a review to UNDER_REVIEW through the public Review.setStatus. Totals would drift. Route every status change through ReviewManager so it can adjust the totals, and guard the four numbers with one lock so a reader never sees half an update.",
        level: "staff",
      },
      {
        question: "What happens when the service runs on many nodes behind a load balancer?",
        answer: "Both filters keep their state in a per-process map, so a user can hit node A then node B and skip the cooldown or the duplicate check. Move the velocity state to a shared store with an atomic set if absent and a 5 second expiry. Store a hash or sketch of each text instead of the full list in ContentDuplicationFilter, since the lists grow without bound. The cost is a network call on every submit and a decision about failing open when the store is down.",
        level: "staff",
      },
    ],
  },
  title: "Review & Rating System",
  order: 88,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications (In-Scope)</h3>
            <ul>
              <li><strong>Rating Submissions</strong>: Processes 1-5 star ratings paired with descriptive comments.</li>
              <li><strong>Verified Purchase Badges</strong>: Interfaces with delivery registries to lock a green verified stamp on valid reviews.</li>
              <li><strong>Abusive Spam Blockades</strong>: Evaluates velocity checks and text similarities to suppress duplicate reviewer patterns.</li>
              <li><strong>Calculated Weighted Star Ratings</strong>: Weights verified customer ratings at 1.5x relative to unverified users.</li>
            </ul>
          </section>
          <section>
            <h3>Out-of-Scope Boundaries</h3>
            <ul>
              <li><strong>Full-Text Semantic Translation</strong>: Multi-lingual translator pipelines are decoupled.</li>
              <li><strong>Direct User Social Follows</strong>: Does not record social graphs between different reviewers.</li>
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
          <p>The review manager runs each submission through a chain of spam filters, stores it, then delegates to an aggregator and a ranker, with two concrete filters implementing the shared interface. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Review & Rating System  ·  UML Class Diagram
==========================================================================================================================

                                                                ┌───────────────────────────────────────────────┐
                                                                │                 ReviewManager                 │
                                                                ├───────────────────────────────────────────────┤
                                                                │ - productReviews: Map<String, List<Review>>   │
                                                                │ - spamFilters: List<SpamFilter>               │
                                                                │ - aggregator: RatingAggregator                │
                                                                │ - ranker: ReviewRanker                        │
                                                                ├───────────────────────────────────────────────┤
                                                                │ + submitReview(review)  «AHA filter chain»    │
                                                                │ + getProductRating(id)  getSortedReviews(id)  │
                                                                └───────────────────────┬───────────────────────┘
                                                                                        │
                          ┌─────────────────────────────────────┬───────────────────────┴─────────────┬────────────────────────────────────────────────┐
                          │ stores                              │ filters via                         │ averages                                       │ ranks
                          ▼                                     ▼                                     ▼                                                ▼
  ┌──────────────────────────────────────────────┐    ┌───────────────────┐    ┌────────────────────────────────────────────┐    ┌───────────────────────────────────────────┐
  │                    Review                    │    │    «interface»    │    │              RatingAggregator              │    │               ReviewRanker                │
  ├──────────────────────────────────────────────┤    │    SpamFilter     │    ├────────────────────────────────────────────┤    ├───────────────────────────────────────────┤
  │ - reviewId, userId, productId: String        │    ├───────────────────┤    │ + aggregate(reviews)  «AHA verified 1.5x»  │    │ + sort(reviews)  «helpful, then recency»  │
  │ - rating: int  reviewText: String            │    │ + isSpam(review)  │    └────────────────────────────────────────────┘    └───────────────────────────────────────────┘
  │ - isVerified: boolean  status: ReviewStatus  │    └─────────△─────────┘
  │ - upvotes, downvotes: AtomicInteger          │              ┊
  ├──────────────────────────────────────────────┤              ┊
  │ + getHelpfulScore()  «up/(up+down)»          │              ┊
  └──────────────────────────────────────────────┘              ┊
                                                     implements ┊
                                      ┌─────────────────────────┴─────────────────────────┐
                                      ┊                                                   ┊
              ┌───────────────────────┴───────────────────────┐     ┌─────────────────────┴────────────────────┐
              │           ContentDuplicationFilter            │     │           VelocityAbuseFilter            │
              ├───────────────────────────────────────────────┤     ├──────────────────────────────────────────┤
              │ - userReviewTexts: Map<String, List<String>>  │     │ - userLastSubmitTime: Map<String, Long>  │
              ├───────────────────────────────────────────────┤     │ - COOLDOWN_MS: long                      │
              │ + isSpam(r)  «Jaccard > 0.8»                  │     ├──────────────────────────────────────────┤
              └───────────────────────────────────────────────┘     │ + isSpam(r)  «cooldown»                  │
                                                                    └──────────────────────────────────────────┘

  AHA: submitReview() runs an ORDERED filter chain and the FIRST filter to flag short-circuits (Jaccard text overlap > 0.8
  OR velocity cooldown). Weighted avg = (1.5*sumVerified + sumUnverified) / (1.5*cntVerified + cntUnverified) so verified buyers
  pull the score, and it degrades to simple average when none are verified. Ranking: helpful fraction, tie-break by recency, spam sinks.

  Legend:   ──▶ association    △ implements    «interface» SpamFilter    helpful = upvotes / (upvotes + downvotes)
`} />
          <ul>
            <li><strong>Review</strong>: The core entity with star rating, verified flag, status, and atomic helpful-vote counters.</li>
            <li><strong>SpamFilter</strong>: An interface implemented by the content-duplication and velocity-abuse filters so new checks plug in without edits.</li>
            <li><strong>RatingAggregator and ReviewRanker</strong>: Compute the verified-weighted average and order reviews by helpfulness then recency.</li>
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
            <li><strong>Chain of Responsibility Pattern</strong>: <code>ReviewManager.submitReview()</code> pipes each review through the ordered list of spam filters and stops at the first one that flags it. A new check such as a profanity filter is appended to the list.</li>
            <li><strong>Strategy Pattern</strong>: <code>SpamFilter</code> is a one-method interface, so <code>ContentDuplicationFilter</code> and <code>VelocityAbuseFilter</code> are interchangeable rules behind it. Ranking and aggregation live in the concrete <code>ReviewRanker</code> and <code>RatingAggregator</code> classes and are not pluggable.</li>
            <li><strong>Single Responsibility Principle</strong>: Filtering, aggregation, and ranking each have their own small class, and <code>ReviewManager</code> only coordinates them.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Filter Chain, Verified-Weighted Average & Helpfulness Rank",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A trustworthy review system solves three problems: keeping junk out, computing an average that reflects credibility, and surfacing the reviews that actually help buyers.</p>
          <h3>Spam As A Short-Circuiting Filter Chain</h3>
          <p>Each submission runs through an ordered list of independent filters, and the first one to flag it stops the pipeline. One filter checks velocity, rejecting a user who posts faster than a cooldown. The other checks content duplication using Jaccard word overlap against that user's past reviews. The aha moment is that each filter is a tiny, single-purpose rule, so adding a new defense such as a profanity or bot check is appending to a list, never editing existing logic.</p>
          <h3>Verified-Weighted Average</h3>
          <p>A plain mean treats a drive-by rating the same as a confirmed buyer, which is easy to game. Instead the aggregator weights verified-purchase ratings higher, computing a weighted sum over a weighted count. This pulls the headline score toward people who actually bought the product while still letting unverified voices count partially, and it degrades gracefully to a simple average when every reviewer is unverified.</p>
          <h3>Helpfulness Ranking With Tie-Breaks</h3>
          <p>Reviews are ordered by a helpful score, the fraction of votes that were positive, which rewards usefulness rather than raw vote volume. Ties fall back to recency so fresh reviews are not buried, and flagged content sinks below active content regardless of score. The result is a stable, multi-key ordering that keeps the most helpful recent reviews on top.</p>
          <ol>
            <li>Run the submission through filters, stopping at the first flag.</li>
            <li>Split ratings by verified status and weight verified higher.</li>
            <li>Fall back to a simple average when no verified reviews exist.</li>
            <li>Rank by helpful fraction, breaking ties by recency and status.</li>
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
          <h3>Weighted Star Calculation and Review Submission Workflow</h3>
          <ol>
            <li><strong>Accept the Verified Flag</strong>: The caller passes <code>isVerified</code> in when it builds the <code>Review</code>. The blueprint does not look up order receipts itself.</li>
            <li><strong>Execute Spam Checks</strong>: Filters run in the order they were added and the first hit stops the chain.
              <ol type="a">
                <li>Compute word overlap against this user's earlier reviews. If the Jaccard overlap is above 80%, flag the review as <code>FLAGGED_SPAM</code>.</li>
                <li>Compare against this user's last submit time. Block if it was less than 5 seconds ago.</li>
              </ol>
            </li>
            <li><strong>Calculate Weighted Aggregate Rating</strong>:
              <ol type="a">
                <li>Scan the product's <code>ACTIVE</code> reviews. Sum ratings separately for verified and unverified reviews.</li>
                <li>Execute calculation: <code>(1.5 * SumVerified + SumUnverified) / (1.5 * CountVerified + CountUnverified)</code>.</li>
                <li>Return the simple and weighted averages with the count. Nothing is cached, so each call rescans the list.</li>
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
            The blueprints protect the shared state that simultaneous reviews and votes touch, and they leave caching and background workers as scaling ideas.
          </p>
          <ul>
            <li><strong>Java</strong>: Vote counters are <code>AtomicInteger</code>, the product map is a <code>ConcurrentHashMap</code> of <code>CopyOnWriteArrayList</code>, and <code>VelocityAbuseFilter</code> checks and updates the last submit time inside one <code>compute</code> call. <code>ContentDuplicationFilter</code> locks each user's text list while it compares and appends, so two identical reviews sent together cannot both pass.</li>
            <li><strong>Python</strong>: Each class guards its state with an <code>RLock</code>, and <code>ReviewManager</code> holds its lock for the whole submission.</li>
            <li><strong>TypeScript</strong>: Single-threaded, so each filter call runs to completion without interleaving.</li>
            <li><strong>At scale</strong>: Move vote tallies to a write-behind cache and recompute aggregates on a worker rather than on each read. The blueprints do neither.</li>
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
          <p>Production reference implementations demonstrating duplicate checkers, verified tags, and aggregate calculations in Java, TypeScript, and Python.</p>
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
          <p>A review system chains spam filters, computes weighted aggregates, and ranks by helpfulness, so it connects to other scoring and content designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/83-quora-lld" className="content-internal-link">Quora (LLD)</Link> shares upvote aggregation and quality-weighted scoring.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/89-price-compare" className="content-internal-link">Price Comparison</Link> shares catalog ranking and aggregation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/84-video-rec-engine" className="content-internal-link">Video Recommendation Engine</Link> shares ranked retrieval with quality signals.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> pipes a review through successive spam filters.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes each spam rule an interchangeable <code>SpamFilter</code>.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimReview {
  reviewId: string;
  userId: string;
  rating: number;
  reviewText: string;
  isVerified: boolean;
  status: "ACTIVE" | "FLAGGED_SPAM";
  upvotes: number;
  downvotes: number;
  timestamp: string;
}

function Simulator() {
  const [reviews, setReviews] = useState<SimReview[]>([
    {
      reviewId: "R1",
      userId: "alice_dev",
      rating: 5,
      reviewText: "Absolutely outstanding quality. Easily worth the price. The lens tint is beautiful and keeps out glare during long flights.",
      isVerified: true,
      status: "ACTIVE",
      upvotes: 8,
      downvotes: 1,
      timestamp: "10 mins ago"
    },
    {
      reviewId: "R2",
      userId: "bot_spammer_99",
      rating: 1,
      reviewText: "bad product bad bad bad. fake fake fake fake!!!",
      isVerified: false,
      status: "ACTIVE",
      upvotes: 0,
      downvotes: 4,
      timestamp: "5 mins ago"
    },
    {
      reviewId: "R3",
      userId: "dan_commerce",
      rating: 4,
      reviewText: "Very solid construction. A bit tight on the ears but overall great aviators.",
      isVerified: true,
      status: "ACTIVE",
      upvotes: 3,
      downvotes: 0,
      timestamp: "2 mins ago"
    }
  ]);

  const [inputUser, setInputUser] = useState("");
  const [inputRating, setInputRating] = useState(5);
  const [inputText, setInputText] = useState("");
  const [inputVerified, setInputVerified] = useState(true);
  const [showSpam, setShowSpam] = useState(true);
  const [spamAlert, setSpamAlert] = useState<string | null>(null);

  // Time stamp helpers for spam velocity simulation
  const [lastSubmitTime, setLastSubmitTime] = useState(0);

  const activeReviews = reviews.filter(r => r.status === "ACTIVE");

  // Calculate Simple and Weighted aggregates
  const calculateAggregates = () => {
    let sumVerified = 0;
    let countVerified = 0;
    let sumUnverified = 0;
    let countUnverified = 0;

    activeReviews.forEach(r => {
      if (r.isVerified) {
        sumVerified += r.rating;
        countVerified++;
      } else {
        sumUnverified += r.rating;
        countUnverified++;
      }
    });

    const totalCount = countVerified + countUnverified;
    if (totalCount === 0) return { weighted: 0, simple: 0, count: 0 };

    const weightedAvg = ((1.5 * sumVerified) + sumUnverified) / ((1.5 * countVerified) + countUnverified);
    const simpleAvg = (sumVerified + sumUnverified) / totalCount;

    return {
      weighted: Number(weightedAvg.toFixed(2)),
      simple: Number(simpleAvg.toFixed(2)),
      count: totalCount
    };
  };

  const aggregates = calculateAggregates();

  const handleVote = (id: string, direction: "UP" | "DOWN") => {
    setReviews(prev =>
      prev.map(r => {
        if (r.reviewId === id) {
          return {
            ...r,
            upvotes: direction === "UP" ? r.upvotes + 1 : r.upvotes,
            downvotes: direction === "DOWN" ? r.downvotes + 1 : r.downvotes
          };
        }
        return r;
      })
    );
  };

  const checkTextOverlap = (text: string) => {
    const cleanText = text.toLowerCase().trim();
    return reviews.some(
      r => r.userId === inputUser && r.reviewText.toLowerCase().trim() === cleanText
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSpamAlert(null);

    if (!inputUser || !inputText) {
      setSpamAlert("⚠️ Please supply both a Username and Review Text.");
      return;
    }

    const now = Date.now();
    // 1. Velocity abuse filter simulation (5 seconds cooldown)
    if (now - lastSubmitTime < 5000) {
      setSpamAlert("🚨 VelocityAbuseFilter: Review submission rate exceeded! Cooldown active.");

      const newReview: SimReview = {
        reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
        userId: inputUser,
        rating: inputRating,
        reviewText: inputText,
        isVerified: inputVerified,
        status: "FLAGGED_SPAM",
        upvotes: 0,
        downvotes: 0,
        timestamp: "Just now"
      };
      setReviews(prev => [newReview, ...prev]);
      return;
    }

    // 2. Content duplication check
    if (checkTextOverlap(inputText)) {
      setSpamAlert("🚨 ContentDuplicationFilter: Duplicative review text detected for this user!");

      const newReview: SimReview = {
        reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
        userId: inputUser,
        rating: inputRating,
        reviewText: inputText,
        isVerified: inputVerified,
        status: "FLAGGED_SPAM",
        upvotes: 0,
        downvotes: 0,
        timestamp: "Just now"
      };
      setReviews(prev => [newReview, ...prev]);
      return;
    }

    // Passed spam checks
    setLastSubmitTime(now);
    const newReview: SimReview = {
      reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
      userId: inputUser,
      rating: inputRating,
      reviewText: inputText,
      isVerified: inputVerified,
      status: "ACTIVE",
      upvotes: 0,
      downvotes: 0,
      timestamp: "Just now"
    };

    setReviews(prev => [newReview, ...prev]);
    setInputText("");
  };

  const handleReset = () => {
    setReviews([
      {
        reviewId: "R1",
        userId: "alice_dev",
        rating: 5,
        reviewText: "Absolutely outstanding quality. Easily worth the price. The lens tint is beautiful and keeps out glare during long flights.",
        isVerified: true,
        status: "ACTIVE",
        upvotes: 8,
        downvotes: 1,
        timestamp: "10 mins ago"
      },
      {
        reviewId: "R2",
        userId: "bot_spammer_99",
        rating: 1,
        reviewText: "bad product bad bad bad. fake fake fake fake!!!",
        isVerified: false,
        status: "ACTIVE",
        upvotes: 0,
        downvotes: 4,
        timestamp: "5 mins ago"
      },
      {
        reviewId: "R3",
        userId: "dan_commerce",
        rating: 4,
        reviewText: "Very solid construction. A bit tight on the ears but overall great aviators.",
        isVerified: true,
        status: "ACTIVE",
        upvotes: 3,
        downvotes: 0,
        timestamp: "2 mins ago"
      }
    ]);
    setInputUser("");
    setInputText("");
    setSpamAlert(null);
  };

  // Sort reviews: active, helpful score, recency
  const sortedReviews = [...reviews].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "ACTIVE" ? -1 : 1;
    }
    const scoreA = a.upvotes + a.downvotes === 0 ? 0 : a.upvotes / (a.upvotes + a.downvotes);
    const scoreB = b.upvotes + b.downvotes === 0 ? 0 : b.upvotes / (b.upvotes + b.downvotes);
    return scoreB - scoreA;
  });

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif"
    }}>

      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Product Review and Spam Shield Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Weighted star calculators, velocity limit triggers, duplicate text checkers, and helpfulness voting arrays.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 14px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Reviews</button>
      </div>

      {/* Spam alert */}
      {spamAlert && (
        <div style={{
          background: "rgba(239, 68, 68, 0.15)",
          border: "1px solid rgba(239, 68, 68, 0.3)",
          color: "#fca5a5",
          padding: "12px 16px",
          borderRadius: "8px",
          fontSize: "0.9rem",
          fontWeight: "bold",
          marginBottom: "20px"
        }}>
          {spamAlert}
        </div>
      )}

      {/* Breakout metrics panel */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1.2fr 1fr",
        gap: "24px",
        marginBottom: "24px"
      }}>

        {/* Rating Breakdown */}
        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "12px",
          padding: "20px",
          display: "flex",
          justifyContent: "space-around",
          alignItems: "center"
        }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Weighted Aggregate Rating</div>
            <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#38bdf8", margin: "6px 0" }}>{aggregates.weighted} <span style={{ fontSize: "1.2rem", color: "#eab308" }}>★</span></div>
            <span style={{ fontSize: "0.7rem", color: "#64748b" }}>(1.5x weight to Verified Buyers)</span>
          </div>

          <div style={{ width: "1px", height: "80px", background: "rgba(255,255,255,0.1)" }}></div>

          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Traditional Simple Average</div>
            <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#94a3b8", margin: "6px 0" }}>{aggregates.simple} <span style={{ fontSize: "1.2rem", color: "#64748b" }}>★</span></div>
            <span style={{ fontSize: "0.7rem", color: "#64748b" }}>(Standard average rating)</span>
          </div>
        </div>

        {/* Product Card Spotlight */}
        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "12px",
          padding: "20px",
          display: "flex",
          gap: "16px",
          alignItems: "center"
        }}>
          <div style={{
            width: "70px", height: "70px", borderRadius: "10px", background: "linear-gradient(135deg, #3b82f6, #8b5cf6)",
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: "2rem"
          }}>🕶️</div>
          <div>
            <h4 style={{ margin: 0, fontSize: "1rem", color: "#fff" }}>SpaceX Aviator Shades</h4>
            <p style={{ margin: "4px 0 0 0", fontSize: "0.8rem", color: "#64748b" }}>Specs: Anti-glare coating, carbon frame.</p>
            <span style={{ fontSize: "0.75rem", color: "#10b981", fontWeight: "bold" }}>In Stock | Delivered orders active for purchase check</span>
          </div>
        </div>

      </div>

      {/* Main content grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Left Side: Reviews List */}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: 0 }}>💬 Customer Reviews ({aggregates.count})</h3>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Show Flagged Spam</span>
              <input type="checkbox" checked={showSpam} onChange={() => setShowSpam(!showSpam)} style={{ accentColor: "#38bdf8", cursor: "pointer" }} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {sortedReviews.map(r => {
              if (r.status === "FLAGGED_SPAM" && !showSpam) return null;
              const isSpam = r.status === "FLAGGED_SPAM";

              return (
                <div key={r.reviewId} style={{
                  background: isSpam ? "rgba(239, 68, 68, 0.05)" : "rgba(255,255,255,0.02)",
                  border: isSpam ? "1px solid rgba(239, 68, 68, 0.2)" : "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "12px",
                  padding: "16px",
                  opacity: isSpam ? 0.65 : 1,
                  transition: "all 0.3s"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.9rem" }}>{r.userId}</span>
                        {r.isVerified && (
                          <span style={{
                            background: "rgba(16, 185, 129, 0.12)", color: "#34d399", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>✓ Verified Purchase</span>
                        )}
                        {isSpam && (
                          <span style={{
                            background: "rgba(239, 68, 68, 0.12)", color: "#ef4444", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>🚨 FLAGGED SPAM</span>
                        )}
                      </div>
                      <div style={{ marginTop: "4px", color: "#fbbf24", fontSize: "0.8rem" }}>
                        {"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}
                      </div>
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>{r.timestamp}</span>
                  </div>

                  <p style={{ margin: "8px 0", fontSize: "0.85rem", color: "#d1d5db" }}>{r.reviewText}</p>

                  <div style={{ display: "flex", gap: "10px", alignItems: "center", marginTop: "12px" }}>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Was this helpful?</span>
                    <button onClick={() => handleVote(r.reviewId, "UP")} style={{
                      background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem", cursor: "pointer"
                    }}>👍 {r.upvotes}</button>
                    <button onClick={() => handleVote(r.reviewId, "DOWN")} style={{
                      background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem", cursor: "pointer"
                    }}>👎 {r.downvotes}</button>
                  </div>

                </div>
              );
            })}
          </div>
        </div>

        {/* Right Side: Form Submission */}
        <div>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", marginBottom: "12px" }}>✍️ Submit a Review</h3>

          <form onSubmit={handleSubmit} style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "16px"
          }}>
            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Username</label>
              <input type="text" placeholder="e.g. pilot_dan" value={inputUser} onChange={(e) => setInputUser(e.target.value)} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
              }} />
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Rating (Stars)</label>
              <select value={inputRating} onChange={(e) => setInputRating(Number(e.target.value))} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
              }}>
                <option value="5">★★★★★ (5 Stars)</option>
                <option value="4">★★★★☆ (4 Stars)</option>
                <option value="3">★★★☆☆ (3 Stars)</option>
                <option value="2">★★☆☆☆ (2 Stars)</option>
                <option value="1">★☆☆☆☆ (1 Star)</option>
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <input type="checkbox" checked={inputVerified} onChange={() => setInputVerified(!inputVerified)} style={{ width: "16px", height: "16px", accentColor: "#38bdf8", cursor: "pointer" }} />
              <div>
                <span style={{ fontSize: "0.8rem", fontWeight: "bold", display: "block" }}>Verified Purchase</span>
                <span style={{ fontSize: "0.65rem", color: "#64748b" }}>Confirms delivery registry matching.</span>
              </div>
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Review Comments</label>
              <textarea placeholder="Write review here..." rows={4} value={inputText} onChange={(e) => setInputText(e.target.value)} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none", resize: "none"
              }} />
            </div>

            <button type="submit" style={{
              background: "#0284c7", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", transition: "background 0.2s"
            }}>🚀 Submit Review</button>

          </form>
        </div>

      </div>

    </div>
  );
}
