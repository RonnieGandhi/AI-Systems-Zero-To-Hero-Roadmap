import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Tinder Advanced (Elo/Glicko)";
export const summary = "Design the advanced ranking and score update system for a dating app, computing attractiveness scores using Elo or Glicko, personalizing candidate ordering, and managing score decay for inactive users.";
export const category = "Social";
export const difficulty = 4;
export const keyFocus = "Elo/Glicko Scoring";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum SwipeResult {
    LIKE, PASS
}

class UserScore {
    private final String userId;
    private volatile double eloRating;
    private volatile double glickoRating;
    private volatile double ratingDeviation; // RD (uncertainty)
    private volatile long lastActiveAt;

    public UserScore(String userId, double initialRating, double initialRD) {
        this.userId = userId;
        this.eloRating = initialRating;
        this.glickoRating = initialRating;
        this.ratingDeviation = initialRD;
        this.lastActiveAt = System.currentTimeMillis();
    }

    public String getUserId() { return userId; }
    public double getEloRating() { return eloRating; }
    public void setEloRating(double eloRating) { this.eloRating = eloRating; }
    public double getGlickoRating() { return glickoRating; }
    public void setGlickoRating(double glickoRating) { this.glickoRating = glickoRating; }
    public double getRatingDeviation() { return ratingDeviation; }
    public void setRatingDeviation(double ratingDeviation) { this.ratingDeviation = ratingDeviation; }
    public long getLastActiveAt() { return lastActiveAt; }
    public void setLastActiveAt(long lastActiveAt) { this.lastActiveAt = lastActiveAt; }
}

class EloUpdater {
    private static final double DEFAULT_K = 32.0;
    private static final double NEW_USER_K = 64.0;

    public static void updateRatings(UserScore swiper, UserScore swipee, SwipeResult result) {
        double ratingA = swiper.getEloRating();
        double ratingB = swipee.getEloRating();

        // 1. Calculate expected probability of Swiper liking Swipee
        double expectedA = 1.0 / (1.0 + Math.pow(10.0, (ratingB - ratingA) / 400.0));
        double expectedB = 1.0 - expectedA;

        // Swiper gets rating bump if they choose to LIKE (1.0) vs PASS (0.0)
        double outcomeA = (result == SwipeResult.LIKE) ? 1.0 : 0.0;
        // A received like counts as a win for the swipee and a received pass as a loss, so being liked never lowers Elo
        double outcomeB = (result == SwipeResult.LIKE) ? 1.0 : 0.0;

        // High K-factor applied for cold-start new users
        double kSwiper = (swiper.getRatingDeviation() > 150.0) ? NEW_USER_K : DEFAULT_K;
        double kSwipee = (swipee.getRatingDeviation() > 150.0) ? NEW_USER_K : DEFAULT_K;

        swiper.setEloRating(ratingA + kSwiper * (outcomeA - expectedA));
        swipee.setEloRating(ratingB + kSwipee * (outcomeB - expectedB));
        
        swiper.setLastActiveAt(System.currentTimeMillis());
        swipee.setLastActiveAt(System.currentTimeMillis());
    }
}

class GlickoUpdater {
    private static final double Q = Math.log(10.0) / 400.0;
    private static final double PI_SQR = Math.PI * Math.PI;

    private static double g(double rd) {
        return 1.0 / Math.sqrt(1.0 + 3.0 * Q * Q * rd * rd / PI_SQR);
    }

    private static double expectedScore(double r, double rOpponent, double gRD_Opponent) {
        return 1.0 / (1.0 + Math.pow(10.0, -gRD_Opponent * (r - rOpponent) / 400.0));
    }

    // Dynamic Glicko-1 Batch Rating Update
    public static void updateGlicko(UserScore user, List<UserScore> opponents, List<SwipeResult> outcomes) {
        double r = user.getGlickoRating();
        double rd = user.getRatingDeviation();
        int matches = opponents.size();

        if (matches == 0) return;

        double dSqrSum = 0.0;
        double ratingDeltaSum = 0.0;

        for (int i = 0; i < matches; i++) {
            UserScore opp = opponents.get(i);
            double rOpp = opp.getGlickoRating();
            double rdOpp = opp.getRatingDeviation();

            double gRD = g(rdOpp);
            double expected = expectedScore(r, rOpp, gRD);
            double outcomeVal = (outcomes.get(i) == SwipeResult.LIKE) ? 1.0 : 0.0;

            dSqrSum += gRD * gRD * expected * (1.0 - expected);
            ratingDeltaSum += gRD * (outcomeVal - expected);
        }

        double dSqr = 1.0 / (Q * Q * dSqrSum);
        double newRD = Math.sqrt(1.0 / ((1.0 / (rd * rd)) + (1.0 / dSqr)));
        double newR = r + (Q / ((1.0 / (rd * rd)) + (1.0 / dSqr))) * ratingDeltaSum;

        user.setGlickoRating(newR);
        user.setRatingDeviation(newRD);
        user.setLastActiveAt(System.currentTimeMillis());
    }
}

class ScoreDecay {
    private static final double DECAY_CONSTANT_C = 1.5; // Controls uncertainty widening speed
    private static final double MAX_RD = 350.0; // Ceiling boundary

    // Increment RD (uncertainty) based on inactivity days
    public static void decayRatingDeviation(UserScore user) {
        long now = System.currentTimeMillis();
        long inactiveDurationMs = now - user.getLastActiveAt();
        double daysInactive = inactiveDurationMs / (24.0 * 3600.0 * 1000.0);

        if (daysInactive >= 7.0) { // Widen uncertainty after 7 days
            double currentRD = user.getRatingDeviation();
            double newRD = Math.sqrt(currentRD * currentRD + DECAY_CONSTANT_C * DECAY_CONSTANT_C * daysInactive);
            user.setRatingDeviation(Math.min(newRD, MAX_RD));
            user.setLastActiveAt(now); // Checkpoint so repeat calls do not widen the same idle span twice
        }
    }
}

class CandidateSorter {
    // Blends Elo compatibility, proximity weights, and cold-start exploration RD boosts
    public static List<UserScore> rankCandidates(UserScore swiper, List<UserScore> candidates) {
        List<UserScore> ranked = new ArrayList<>(candidates);
        ranked.sort((c1, c2) -> {
            double score1 = calculateRankScore(swiper, c1);
            double score2 = calculateRankScore(swiper, c2);
            return Double.compare(score2, score1); // Descending order
        });
        return ranked;
    }

    private static double calculateRankScore(UserScore swiper, UserScore candidate) {
        double eloDiff = Math.abs(swiper.getEloRating() - candidate.getEloRating());
        
        // Base compatibility decreases as ELO difference increases
        double compatibility = Math.max(0.0, 1000.0 - eloDiff);

        // Cold-Start exploration boost: High RD candidates get ranked higher to gather data
        double explorationBoost = candidate.getRatingDeviation() * 0.5;

        return compatibility + explorationBoost;
    }
}

class TinderRankingService {
    private final ConcurrentHashMap<String, UserScore> userScores = new ConcurrentHashMap<>();

    public void registerUser(String userId) {
        // Cold-start settings: Standard Elo 1500, High RD 350 (Maximum uncertainty)
        userScores.put(userId, new UserScore(userId, 1500.0, 350.0));
    }

    public synchronized void recordSwipe(String swiperId, String swipeeId, SwipeResult result) {
        UserScore swiper = userScores.get(swiperId);
        UserScore swipee = userScores.get(swipeeId);
        if (swiper == null || swipee == null) return;

        // Apply decay checks for inactivity
        ScoreDecay.decayRatingDeviation(swiper);
        ScoreDecay.decayRatingDeviation(swipee);

        // Perform ELO updates
        EloUpdater.updateRatings(swiper, swipee, result);
    }

    public synchronized List<UserScore> getRecommendations(String swiperId, List<String> candidateIds) {
        UserScore swiper = userScores.get(swiperId);
        if (swiper == null) return Collections.emptyList();

        List<UserScore> candidates = new ArrayList<>();
        for (String id : candidateIds) {
            UserScore score = userScores.get(id);
            if (score != null) {
                ScoreDecay.decayRatingDeviation(score); // Decay check before ranking
                candidates.add(score);
            }
        }

        return CandidateSorter.rankCandidates(swiper, candidates);
    }

    public UserScore getUserScore(String userId) {
        return userScores.get(userId);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA TINDER ADVANCED SIMULATION ===");
        TinderRankingService service = new TinderRankingService();

        service.registerUser("alice");
        service.registerUser("bob");
        service.registerUser("charlie");

        System.out.println("Alice initial Elo: " + service.getUserScore("alice").getEloRating());

        // Alice swipes LIKE on Bob
        service.recordSwipe("alice", "bob", SwipeResult.LIKE);

        System.out.println("Alice Elo after swipe: " + service.getUserScore("alice").getEloRating());
        System.out.println("Bob Elo after swipe: " + service.getUserScore("bob").getEloRating());
        System.out.println("Liked swipee not penalised: " + (service.getUserScore("bob").getEloRating() >= 1500.0));

        List<UserScore> recs = service.getRecommendations("alice", Arrays.asList("bob", "charlie"));
        System.out.println("Recommendations for Alice:");
        for (UserScore u : recs) {
            System.out.println(" - User: " + u.getUserId() + " | Elo: " + u.getEloRating());
        }

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum SwipeResult {
  LIKE = "LIKE",
  PASS = "PASS"
}

export class UserScore {
  public lastActiveAt: number;

  constructor(
    public userId: string,
    public eloRating: number,
    public glickoRating: number,
    public ratingDeviation: number // RD
  ) {
    this.lastActiveAt = Date.now();
  }
}

export class EloUpdater {
  private static readonly DEFAULT_K = 32;
  private static readonly NEW_USER_K = 64;

  public static updateRatings(swiper: UserScore, swipee: UserScore, result: SwipeResult): void {
    const ratingA = swiper.eloRating;
    const ratingB = swipee.eloRating;

    const expectedA = 1.0 / (1.0 + Math.pow(10.0, (ratingB - ratingA) / 400.0));
    const outcomeA = result === SwipeResult.LIKE ? 1.0 : 0.0;

    const kSwiper = swiper.ratingDeviation > 150.0 ? this.NEW_USER_K : this.DEFAULT_K;
    const kSwipee = swipee.ratingDeviation > 150.0 ? this.NEW_USER_K : this.DEFAULT_K;

    swiper.eloRating = ratingA + kSwiper * (outcomeA - expectedA);
    // A received like counts as a win for the swipee and a received pass as a loss, so being liked never lowers Elo
    const expectedB = 1.0 - expectedA;
    const outcomeB = result === SwipeResult.LIKE ? 1.0 : 0.0;
    swipee.eloRating = ratingB + kSwipee * (outcomeB - expectedB);

    swiper.lastActiveAt = Date.now();
    swipee.lastActiveAt = Date.now();
  }
}

export class GlickoUpdater {
  private static readonly Q = Math.log(10) / 400;
  private static readonly PI_SQR = Math.PI * Math.PI;

  private static g(rd: number): number {
    return 1.0 / Math.sqrt(1.0 + 3.0 * this.Q * this.Q * rd * rd / this.PI_SQR);
  }

  private static expectedScore(r: number, rOpponent: number, gRD_Opponent: number): number {
    return 1.0 / (1.0 + Math.pow(10.0, -gRD_Opponent * (r - rOpponent) / 400.0));
  }

  public static updateGlicko(user: UserScore, opponents: UserScore[], outcomes: SwipeResult[]): void {
    const r = user.glickoRating;
    const rd = user.ratingDeviation;
    const matches = opponents.length;

    if (matches === 0) return;

    let dSqrSum = 0;
    let ratingDeltaSum = 0;

    for (let i = 0; i < matches; i++) {
      const opp = opponents[i];
      const rOpp = opp.glickoRating;
      const rdOpp = opp.ratingDeviation;

      const gRD = this.g(rdOpp);
      const expected = this.expectedScore(r, rOpp, gRD);
      const outcomeVal = outcomes[i] === SwipeResult.LIKE ? 1.0 : 0.0;

      dSqrSum += gRD * gRD * expected * (1.0 - expected);
      ratingDeltaSum += gRD * (outcomeVal - expected);
    }

    const dSqr = 1.0 / (this.Q * this.Q * dSqrSum);
    const newRD = Math.sqrt(1.0 / ((1.0 / (rd * rd)) + (1.0 / dSqr)));
    const newR = r + (this.Q / ((1.0 / (rd * rd)) + (1.0 / dSqr))) * ratingDeltaSum;

    user.glickoRating = newR;
    user.ratingDeviation = newRD;
    user.lastActiveAt = Date.now();
  }
}

export class ScoreDecay {
  private static readonly DECAY_CONSTANT_C = 1.5;
  private static readonly MAX_RD = 350;

  public static decayRatingDeviation(user: UserScore): void {
    const now = Date.now();
    const inactiveDurationMs = now - user.lastActiveAt;
    const daysInactive = inactiveDurationMs / (24 * 3600 * 1000);

    if (daysInactive >= 7.0) {
      const currentRD = user.ratingDeviation;
      const newRD = Math.sqrt(currentRD * currentRD + this.DECAY_CONSTANT_C * this.DECAY_CONSTANT_C * daysInactive);
      user.ratingDeviation = Math.min(newRD, this.MAX_RD);
      user.lastActiveAt = now; // Checkpoint so repeat calls do not widen the same idle span twice
    }
  }
}

export class CandidateSorter {
  public static rankCandidates(swiper: UserScore, candidates: UserScore[]): UserScore[] {
    const ranked = [...candidates];
    ranked.sort((a, b) => {
      const score1 = this.calculateRankScore(swiper, a);
      const score2 = this.calculateRankScore(swiper, b);
      return score2 - score1;
    });
    return ranked;
  }

  private static calculateRankScore(swiper: UserScore, candidate: UserScore): number {
    const eloDiff = Math.abs(swiper.eloRating - candidate.eloRating);
    const compatibility = Math.max(0.0, 1000.0 - eloDiff);
    const explorationBoost = candidate.ratingDeviation * 0.5;
    return compatibility + explorationBoost;
  }
}

export class TinderRankingService {
  private userScores = new Map<string, UserScore>();

  public registerUser(userId: string): void {
    this.userScores.set(userId, new UserScore(userId, 1500, 1500, 350));
  }

  public recordSwipe(swiperId: string, swipeeId: string, result: SwipeResult): void {
    const swiper = this.userScores.get(swiperId);
    const swipee = this.userScores.get(swipeeId);
    if (!swiper || !swipee) return;

    ScoreDecay.decayRatingDeviation(swiper);
    ScoreDecay.decayRatingDeviation(swipee);

    EloUpdater.updateRatings(swiper, swipee, result);
  }

  public getRecommendations(swiperId: string, candidateIds: string[]): UserScore[] {
    const swiper = this.userScores.get(swiperId);
    if (!swiper) return [];

    const candidates: UserScore[] = [];
    for (const id of candidateIds) {
      const score = this.userScores.get(id);
      if (score) {
        ScoreDecay.decayRatingDeviation(score);
        candidates.push(score);
      }
    }

    return CandidateSorter.rankCandidates(swiper, candidates);
  }

  public getUserScore(userId: string): UserScore | undefined {
    return this.userScores.get(userId);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS TINDER ADVANCED DEMO ===");
  const service = new TinderRankingService();

  service.registerUser("alice");
  service.registerUser("bob");
  service.registerUser("charlie");

  console.log("Alice initial Elo: " + service.getUserScore("alice")?.eloRating);

  // Alice swipes LIKE on Bob
  service.recordSwipe("alice", "bob", SwipeResult.LIKE);

  console.log("Alice Elo after swipe: " + service.getUserScore("alice")?.eloRating);
  console.log("Bob Elo after swipe: " + service.getUserScore("bob")?.eloRating);
  console.log("Liked swipee not penalised: " + ((service.getUserScore("bob")?.eloRating ?? 0) >= 1500));

  const recs = service.getRecommendations("alice", ["bob", "charlie"]);
  console.log("Recommendations for Alice:");
  for (const u of recs) {
    console.log(" - User: " + u.userId + " | Elo: " + u.eloRating);
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
from enum import Enum
from typing import List, Dict, Set, Optional

class SwipeResult(Enum):
    LIKE = "LIKE"
    PASS = "PASS"

import threading

class UserScore:
    def __init__(self, user_id: str, initial_rating: float, initial_rd: float):
        self.user_id = user_id
        self.elo_rating = initial_rating
        self.glicko_rating = initial_rating
        self.rating_deviation = initial_rd
        self.last_active_at = int(time.time() * 1000)
        self.lock = threading.RLock()

class EloUpdater:
    DEFAULT_K = 32.0
    NEW_USER_K = 64.0

    @classmethod
    def update_ratings(cls, swiper: UserScore, swipee: UserScore, result: SwipeResult) -> None:
        rating_a = swiper.elo_rating
        rating_b = swipee.elo_rating

        expected_a = 1.0 / (1.0 + math.pow(10.0, (rating_b - rating_a) / 400.0))
        outcome_a = 1.0 if result == SwipeResult.LIKE else 0.0

        k_swiper = cls.NEW_USER_K if swiper.rating_deviation > 150.0 else cls.DEFAULT_K
        k_swipee = cls.NEW_USER_K if swipee.rating_deviation > 150.0 else cls.DEFAULT_K

        swiper.elo_rating = rating_a + k_swiper * (outcome_a - expected_a)
        # A received like counts as a win for the swipee and a received pass as a loss, so being liked never lowers Elo
        expected_b = 1.0 - expected_a
        outcome_b = 1.0 if result == SwipeResult.LIKE else 0.0
        swipee.elo_rating = rating_b + k_swipee * (outcome_b - expected_b)

        swiper.last_active_at = int(time.time() * 1000)
        swipee.last_active_at = int(time.time() * 1000)

class GlickoUpdater:
    Q = math.log(10.0) / 400.0
    PI_SQR = math.pi * math.pi

    @classmethod
    def _g(cls, rd: float) -> float:
        return 1.0 / math.sqrt(1.0 + 3.0 * cls.Q * cls.Q * rd * rd / cls.PI_SQR)

    @classmethod
    def _expected_score(cls, r: float, r_opp: float, g_rd_opp: float) -> float:
        return 1.0 / (1.0 + math.pow(10.0, -g_rd_opp * (r - r_opp) / 400.0))

    @classmethod
    def update_glicko(cls, user: UserScore, opponents: List[UserScore], outcomes: List[SwipeResult]) -> None:
        r = user.glicko_rating
        rd = user.rating_deviation
        matches = len(opponents)

        if matches == 0:
            return

        d_sqr_sum = 0.0
        rating_delta_sum = 0.0

        for i in range(matches):
            opp = opponents[i]
            r_opp = opp.glicko_rating
            rd_opp = opp.rating_deviation

            g_rd = cls._g(rd_opp)
            expected = cls._expected_score(r, r_opp, g_rd)
            outcome_val = 1.0 if outcomes[i] == SwipeResult.LIKE else 0.0

            d_sqr_sum += g_rd * g_rd * expected * (1.0 - expected)
            rating_delta_sum += g_rd * (outcome_val - expected)

        d_sqr = 1.0 / (cls.Q * cls.Q * d_sqr_sum)
        new_rd = math.sqrt(1.0 / ((1.0 / (rd * rd)) + (1.0 / d_sqr)))
        new_r = r + (cls.Q / ((1.0 / (rd * rd)) + (1.0 / d_sqr))) * rating_delta_sum

        user.glicko_rating = new_r
        user.rating_deviation = new_rd
        user.last_active_at = int(time.time() * 1000)

class ScoreDecay:
    DECAY_CONSTANT_C = 1.5
    MAX_RD = 350.0

    @classmethod
    def decay_rating_deviation(cls, user: UserScore) -> None:
        now = int(time.time() * 1000)
        inactive_duration = now - user.last_active_at
        days_inactive = inactive_duration / (24.0 * 3600.0 * 1000.0)

        if days_inactive >= 7.0:
            current_rd = user.rating_deviation
            new_rd = math.sqrt(current_rd * current_rd + cls.DECAY_CONSTANT_C * cls.DECAY_CONSTANT_C * days_inactive)
            user.rating_deviation = min(new_rd, cls.MAX_RD)
            user.last_active_at = now  # Checkpoint so repeat calls do not widen the same idle span twice

class CandidateSorter:
    @classmethod
    def rank_candidates(cls, swiper: UserScore, candidates: List[UserScore]) -> List[UserScore]:
        ranked = list(candidates)
        ranked.sort(key=lambda c: cls._calculate_rank_score(swiper, c), reverse=True)
        return ranked

    @classmethod
    def _calculate_rank_score(cls, swiper: UserScore, candidate: UserScore) -> float:
        elo_diff = abs(swiper.elo_rating - candidate.elo_rating)
        compatibility = max(0.0, 1000.0 - elo_diff)
        exploration_boost = candidate.rating_deviation * 0.5
        return compatibility + exploration_boost

class TinderRankingService:
    def __init__(self):
        self.user_scores: Dict[str, UserScore] = {}
        self.lock = threading.RLock()

    def register_user(self, user_id: str) -> None:
        with self.lock:
            self.user_scores[user_id] = UserScore(user_id, 1500.0, 350.0)

    def record_swipe(self, swiper_id: str, swipee_id: str, result: SwipeResult) -> None:
        with self.lock:
            swiper = self.user_scores.get(swiper_id)
            swipee = self.user_scores.get(swipee_id)
            if not swiper or not swipee:
                return

            first, second = (swiper, swipee) if swiper_id < swipee_id else (swipee, swiper)
            with first.lock:
                with second.lock:
                    ScoreDecay.decay_rating_deviation(swiper)
                    ScoreDecay.decay_rating_deviation(swipee)
                    EloUpdater.update_ratings(swiper, swipee, result)

    def get_recommendations(self, swiper_id: str, candidate_ids: List[str]) -> List[UserScore]:
        with self.lock:
            swiper = self.user_scores.get(swiper_id)
            if not swiper:
                return []

            candidates = []
            with swiper.lock:
                for cid in candidate_ids:
                    score = self.user_scores.get(cid)
                    if score:
                        with score.lock:
                            ScoreDecay.decay_rating_deviation(score)
                            candidates.append(score)

                return CandidateSorter.rank_candidates(swiper, candidates)

if __name__ == "__main__":
    print("=== PYTHON TINDER ADVANCED SIMULATION ===")
    service = TinderRankingService()

    service.register_user("alice")
    service.register_user("bob")
    service.register_user("charlie")

    print("Alice initial Elo: " + str(service.user_scores["alice"].elo_rating))

    # Alice swipes LIKE on Bob
    service.record_swipe("alice", "bob", SwipeResult.LIKE)

    print("Alice Elo after swipe: " + str(service.user_scores["alice"].elo_rating))
    print("Bob Elo after swipe: " + str(service.user_scores["bob"].elo_rating))
    print("Liked swipee not penalised: " + str(service.user_scores["bob"].elo_rating >= 1500.0).lower())

    recs = service.get_recommendations("alice", ["bob", "charlie"])
    print("Recommendations for Alice:")
    for u in recs:
        print(" - User: " + u.user_id + " | Elo: " + str(u.elo_rating))
    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "82-tinder-advanced",
  variantOf: { slug: "45-tinder-swipe-engine", baseTitle: "Tinder Swipe Engine", relation: "extension", same: "Each swipe is scored like a match with the Elo expected-outcome formula, where a like counts as 1 and a pass as 0, and ratings drive candidate ordering.", changes: ["Both the swiper and swipee are rated, with Glicko deviation and a K of 64 for new profiles, instead of the swiper alone at a fixed K of 32.", "`ScoreDecay` widens rating deviation after 7 idle days, which the base has no equivalent for.", "Ranking blends Elo compatibility with an exploration boost for uncertain profiles, instead of sorting by Elo gap then distance.", "Matching, geo filtering and the daily swipe cap are dropped so the focus stays on scoring and ranking."] },
  quickCard: {
    kind: "lld",
    entities: [
      "SwipeResult",
      "UserScore",
      "EloUpdater",
      "GlickoUpdater",
      "ScoreDecay",
      "CandidateSorter",
      "TinderRankingService",
    ],
    patterns: [
      { pattern: "Facade", where: "`TinderRankingService` is the single entry point and hides the Elo, decay and sorting helpers behind `recordSwipe` and `getRecommendations`." },
      { pattern: "Single Responsibility", where: "Swipe intake, Elo math, Glicko math, decay timing and ranking never share a class." },
    ],
    keyIdea: "Treat each swipe as a match. `expected = 1 / (1 + 10^((Rb-Ra)/400))` and a rating moves by K times (outcome minus expected), so expected results barely register and upsets swing hard. Rating deviation picks a larger K for new profiles and adds a ranking boost for uncertain ones.",
    hazard: "Simultaneous swipes on one profile plus stale uncertainty. `ScoreDecay` runs before every update so K reflects current deviation, and Java's `recordSwipe` is `synchronized` so rating updates cannot interleave.",
    extensions: [
      "Add a Glicko-2 updater with a volatility term beside `GlickoUpdater`.",
      "Deduplicate repeated swipes between the same pair so spam cannot swing ratings.",
      "Blend distance or recency into `calculateRankScore` as extra weighted terms.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Bob gets liked by Alice. Why does Bob's Elo rise, and what does that cost the rating system?",
        answer: "EloUpdater.updateRatings now gives the swipee its own outcome, one for a received LIKE and zero for a received PASS, so being liked never lowers Bob. With two fresh profiles both end at 1532 after a like and both at 1468 after a pass. The cost is that updates are no longer zero sum, so a pool of mutual likers inflates together and ratings drift upward over time. I would periodically recentre the pool, or damp the swiper side so only the swipee score carries the signal.",
        level: "staff",
      },
      {
        question: "Does a profile ever leave the cold start state in the swipe path?",
        answer: "No. recordSwipe starts every user at a rating deviation of 350 and EloUpdater picks K of 64 whenever deviation is above 150. Only GlickoUpdater.updateGlicko narrows the deviation, and TinderRankingService never calls it. So K stays 64 for everyone and CandidateSorter adds the same exploration boost to everyone, which makes the boost useless. I would buffer each user's recent opponents and outcomes and run updateGlicko from a periodic job, or call it with one opponent per swipe. The cost is a second rating that must stay consistent with Elo.",
        level: "senior",
      },
      {
        question: "How do you test the K factor and the decay without waiting a week?",
        answer: "Elo needs no clock. Register two users, call recordSwipe with LIKE, and assert 1532 for both, then repeat on fresh users with PASS and assert 1468 for both. For ScoreDecay, UserScore has public setters, so set ratingDeviation to 100 and lastActiveAt to ten days ago, call decayRatingDeviation, and assert about 100.1. The default 350 cannot widen because it is already the cap. Then call it again and assert no further change, since the checkpoint moved lastActiveAt. Injecting a clock into ScoreDecay would make this cleaner.",
        level: "senior",
      },
      {
        question: "getRecommendations looks like a read. Does it change anything?",
        answer: "Yes. For every candidate it calls ScoreDecay.decayRatingDeviation, which may widen the deviation and then sets lastActiveAt to now. A profile that never swiped but shows up in someone's candidate list gets its idle timer reset, so it looks active. The method is also synchronized on the whole service, so every recommendation request blocks every swipe. I would compute the decayed deviation on the fly without writing it back, and let only recordSwipe update lastActiveAt. The cost is a little math on each read.",
        level: "senior",
      },
      {
        question: "Millions of swipes per minute arrive across many nodes. How do you keep ratings correct?",
        answer: "One synchronized recordSwipe on one service cannot scale, and a swipe touches two profiles, so plain sharding by user splits it across nodes. Within a node, lock per profile and always take the two locks ordered by userId, as the Python blueprint does. Across nodes, make each user's rating owned by one node and send the swipee's half of the update as an event to that owner. The swipee side then lags a little, which Elo tolerates. Replays must be deduplicated by swipe id, otherwise a retry moves both ratings again.",
        level: "staff",
      },
      {
        question: "We want to try Glicko 2 against the current Elo. Why not just add a Strategy interface over EloUpdater?",
        answer: "The two do not have the same shape. EloUpdater.updateRatings is a per swipe update of two profiles, and GlickoUpdater.updateGlicko is a batch over one user's opponents and outcomes for a rating period. A common interface would hide that difference and hurt one side. I would define a rating engine interface with record and flush steps, where Elo applies on record and Glicko buffers until flush. TinderRankingService holds one engine per experiment arm. The cost is a buffer per user and a scheduler. Keep the static math classes as they are.",
        level: "senior",
      },
      {
        question: "A bot likes everyone, or two accounts swipe on each other all day. What happens to ratings?",
        answer: "Nothing stops it. recordSwipe has no pair memory, so every repeat moves both profiles again, and a swiper who likes every profile keeps gaining Elo while the swipees lose it. A self swipe even passes the same UserScore as both sides. I would reject swiperId equal to swipeeId and keep a record per pair, with a key such as swiper and swipee, so only the first swipe counts. Memory grows with pairs, so a Bloom filter with an exact store behind it fits. Down weight swipers with an extreme like rate.",
        level: "staff",
      },
    ],
  },
  title: "Tinder Advanced (Elo/Glicko)",
  order: 82,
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
              <li><strong>Dynamic Elo Rating Adjustments</strong>: Calculates post-swipe rating modifications for both swipers and swipees based on expected outcomes.</li>
              <li><strong>Glicko-1 Rating Deviations</strong>: Models rating uncertainty (RD) and provides a Glicko batch update over a rating period. The swipe flow itself applies Elo, and the batch update is a standalone engine a periodic job would call.</li>
              <li><strong>Time-Based Score Uncertainty Decay</strong>: Widens rating deviation (RD) by a square-root rule for profiles idle for a week or more, reflecting higher uncertainty.</li>
              <li><strong>Blended Candidate Recommendation Sorters</strong>: Balances Elo compatibility differences with cold-start exploration boosts for high-RD new users.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Real-time Profile Chat Channels</strong>: Focuses strictly on rating calculations and ranking recommendations.</li>
              <li><strong>Geo-Spatial R-Tree Indices</strong>: Relies on pre-filtered candidate lists to focus on algorithmic scoring logic.</li>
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
          <p>The ranking service owns every user score and calls static math engines for Elo updates, inactivity decay, and candidate sorting. The Glicko batch engine sits beside them and is not called from the swipe path. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Tinder Advanced (Elo / Glicko)  ·  UML Class Diagram
============================================================================================================================

                                                                                                  ┌───────────────────────────────────────────────┐
                                                                                                  │             TinderRankingService              │
                                                                                                  ├───────────────────────────────────────────────┤
                                                                                                  │ - userScores: Map<String, UserScore>          │
                                                                                                  ├───────────────────────────────────────────────┤
                                                                                                  │ + recordSwipe(swiperId, swipeeId, result)     │
                                                                                                  │ + getRecommendations(swiperId, candidateIds)  │
                                                                                                  │ + registerUser(userId)                        │
                                                                                                  └───────────────────────┬───────────────────────┘
                                                                                                                          │
                     ┌──────────────────────────────────────────────────┬─────────────────────────────────────────────────┴──┬───────────────────────────────────────────────┬──────────────────────────────────────────────────┐
                     │ scores                                           │ Elo                                                │ Glicko                                        │ decay                                            │ rank
                     ▼                                                  ▼                                                    ▼                                               ▼                                                  ▼
  ┌────────────────────────────────────┐   ┌─────────────────────────────────────────────────────────┐   ┌───────────────────────────────────────┐   ┌───────────────────────────────────────────────┐   ┌────────────────────────────────────────────┐
  │             UserScore              │   │                        «static»                         │   │               «static»                │   │                   «static»                    │   │                  «static»                  │
  ├────────────────────────────────────┤   │                       EloUpdater                        │   │             GlickoUpdater             │   │                  ScoreDecay                   │   │              CandidateSorter               │
  │ - userId: String                   │   ├─────────────────────────────────────────────────────────┤   ├───────────────────────────────────────┤   ├───────────────────────────────────────────────┤   ├────────────────────────────────────────────┤
  │ - eloRating, glickoRating: double  │   │ - DEFAULT_K, NEW_USER_K: double                         │   │ - Q, PI_SQR: double                   │   │ - DECAY_CONSTANT_C, MAX_RD: double            │   │ + rankCandidates(swiper, cands)            │
  │ - ratingDeviation: double          │   ├─────────────────────────────────────────────────────────┤   ├───────────────────────────────────────┤   ├───────────────────────────────────────────────┤   │ - calculateRankScore(..)  «explore boost»  │
  │ - lastActiveAt: long               │   │ + updateRatings(a, b, result)  «AHA expectation error»  │   │ + updateGlicko(user, opps, outcomes)  │   │ + decayRatingDeviation(user)  «AHA widen RD»  │   └────────────────────────────────────────────┘
  └────────────────────────────────────┘   └─────────────────────────────────────────────────────────┘   │ + g(rd)  expectedScore(..)            │   └───────────────────────────────────────────────┘
                                                                                                         └───────────────────────────────────────┘

  AHA: each swipe is a 'match'. expected = 1/(1 + 10^((Rb-Ra)/400)); rating += K * (outcome - expected). Expected results
  barely move ratings; upsets move them a lot. Glicko adds rating DEVIATION (confidence): new users swing fast, regulars settle.
  Idle 7+ days -> RD widens by sqrt(RD^2 + c^2*days) (capped). Ranker adds exploration boost ~ RD so new profiles get surfaced.

  Legend:   ──▶ delegates to    «static» stateless math engine    RD = rating deviation (uncertainty)    K = learning rate
`} />
          <ul>
            <li><strong>UserScore</strong>: Holds the Elo rating, Glicko rating, rating deviation, and last-active timestamp for one profile.</li>
            <li><strong>EloUpdater and GlickoUpdater</strong>: Stateless math engines. Elo runs after each swipe, while the Glicko batch update is available for a periodic rating-period job.</li>
            <li><strong>ScoreDecay and CandidateSorter</strong>: Widen uncertainty for idle users and blend compatibility with a cold-start exploration boost.</li>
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
            <li><strong>Facade Pattern</strong>: <code>TinderRankingService</code> exposes <code>registerUser</code>, <code>recordSwipe</code> and <code>getRecommendations</code> and hides the Elo, decay and sorting helpers behind them.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Keeps swipe registration, Elo expected math, Glicko batch calculations, rating decay, and final recommendation sorting in separate classes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Elo Expectation, Glicko Uncertainty & Decay",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The scoring core is three ideas borrowed from competitive rating systems: an expected-outcome formula, an uncertainty that grows and shrinks, and an exploration boost that gives new profiles a fair chance.</p>
          <h3>Elo As An Expectation Error</h3>
          <p>Every swipe is treated like a match between two players. The expected probability that the swiper likes the swipee follows the logistic curve of the rating gap, and each rating moves by a K-factor times the gap between the actual outcome and that expectation. The aha moment is that an expected result barely moves anyone, such as a pass from a low-rated swiper on a high-rated swipee, while an upset such as that same swiper liking the high-rated profile shifts both ratings sharply. This self-correcting error term is what makes Elo converge. The swipee has its own outcome, one for a received like and zero for a received pass, so being liked never lowers a rating. Only Elo runs on the swipe path, and the Glicko batch update is not called from it.</p>
          <h3>Glicko Rating Deviation</h3>
          <p>A plain Elo number hides how confident the system is. Glicko attaches a rating deviation that represents uncertainty: a brand-new profile starts with a wide deviation so its rating can swing fast, and a frequently rated profile narrows toward a stable value. In this blueprint the narrowing comes from the Glicko batch update, which the swipe path does not call, so a profile keeps its high K until a periodic job runs it. The batch update folds every opponent in a rating period into one adjustment, weighting each by how certain that opponent's own rating is.</p>
          <h3>Inactivity Decay And Cold-Start Exploration</h3>
          <p>Ratings grow stale when a user disappears, so after a week of inactivity the rating deviation widens again by the square-root decay rule, capped at a ceiling. The decay stamps the activity time as a checkpoint, so asking twice does not widen the same idle span twice. The ranker then adds an exploration boost proportional to deviation, deliberately surfacing high-uncertainty profiles so the system gathers the swipes it needs to rate them accurately.</p>
          <ol>
            <li>Compute expected outcome from the rating gap with the logistic curve.</li>
            <li>Nudge both ratings by the K-factor times the expectation error.</li>
            <li>Narrow rating deviation with the Glicko batch update as evidence accumulates.</li>
            <li>Widen deviation on inactivity and boost high-deviation candidates.</li>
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
          <h3>Swipe Rating Updates & Uncertainty Decays</h3>
          <ol>
            <li><strong>Dynamic Swipe ELO Updates</strong>:
              <ol type="a">
                <li>Load both profiles from the score map and run decay checks first.</li>
                <li>Calculate expected outcome percentages: <code>{"expected = 1 / (1 + 10^((Rb-Ra)/400))"}</code>.</li>
                <li>Use K of 64 for profiles with RD above 150 and 32 otherwise, update both Elo ratings, and reset activity timestamps.</li>
              </ol>
            </li>
            <li><strong>Inactivity RD Decays</strong>:
              <ol type="a">
                <li>Evaluate inactive days: <code>{"days = timeSinceLastActive / 1 day"}</code>.</li>
                <li>If the user has been inactive for 7 days or more, increase their Rating Deviation: <code>{"RD = sqrt(RD^2 + c^2 * days)"}</code>, capping it at a maximum value of 350 and stamping the activity time.</li>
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
            Swipes and recommendation reads touch the same score objects, so the blueprints guard them differently.
          </p>
          <ul>
            <li><strong>Java</strong>: <code>userScores</code> is a <code>ConcurrentHashMap</code>, the rating fields are <code>volatile</code>, and <code>recordSwipe</code> and <code>getRecommendations</code> are <code>synchronized</code> on the service. The volatile fields alone would not stop two swipes from interleaving a read-modify-write, so the service lock does that job.</li>
            <li><strong>Python</strong>: A reentrant service lock wraps each call, and per-user locks are taken in a fixed order by user id for the two profiles in a swipe.</li>
            <li><strong>TypeScript</strong>: The single-threaded event loop makes each method run to completion, so no lock is needed.</li>
            <li><strong>Known Limitation</strong>: One service lock serializes all swipes. A production system would shard by user id or run updates through a per-user queue.</li>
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
          <p>Production reference implementations demonstrating ELO calculators, Glicko-1 formulas, rating deviations, and candidate ranking sorters in Java, TypeScript, and Python.</p>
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
          <p>This system is a ranking and scoring engine with pluggable formulas, so it connects to other recommendation and matching designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/84-video-rec-engine" className="content-internal-link">Video Recommendation Engine</Link> shares candidate scoring and ranked retrieval.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/79-foursquare-checkin" className="content-internal-link">Foursquare Check-in</Link> shares rule-driven scoring and badge logic.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares statistical aggregation over streams of events.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> hides the scoring helpers behind one service.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> isolates updating, decay, and ranking.</li>
          </ul>
        </div>
      ),
    },
  ],
};
