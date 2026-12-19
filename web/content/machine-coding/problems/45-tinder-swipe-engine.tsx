import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Tinder Swipe Engine";
export const summary = "Design the swipe and matching engine for a dating app covering user profile serving, swipe recording, mutual match detection, geo-based candidate filtering, and daily swipe cap enforcement.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Matching Logic, Geo-filter";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.*;
import java.util.stream.Collectors;

enum SwipeDirection { LIKE, PASS }

// Represents a user profile with coordinates and ELO rating
class UserProfile {
    private final String id;
    private final String name;
    private final String gender;
    private final double latitude;
    private final double longitude;
    private final int age;
    private int eloScore;

    public UserProfile(String id, String name, String gender, int age, double lat, double lon, int eloScore) {
        this.id = id;
        this.name = name;
        this.gender = gender;
        this.age = age;
        this.latitude = lat;
        this.longitude = lon;
        this.eloScore = eloScore;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getGender() { return gender; }
    public int getAge() { return age; }
    public double getLatitude() { return latitude; }
    public double getLongitude() { return longitude; }
    public int getEloScore() { return eloScore; }
    public void updateElo(int opponentElo, SwipeDirection direction) {
        double expected = 1.0 / (1.0 + Math.pow(10, (opponentElo - this.eloScore) / 400.0));
        double actual = (direction == SwipeDirection.LIKE) ? 1.0 : 0.0;
        this.eloScore += (int) (32 * (actual - expected));
    }
}

// Representing a match between User A and User B
class Match {
    private final String id;
    private final String userA;
    private final String userB;
    private final long timestamp;

    public Match(String userA, String userB) {
        // Sort IDs to ensure uniqueness regardless of swiper order
        if (userA.compareTo(userB) < 0) {
            this.userA = userA;
            this.userB = userB;
        } else {
            this.userA = userB;
            this.userB = userA;
        }
        this.id = this.userA + ":" + this.userB;
        this.timestamp = System.currentTimeMillis();
    }

    public String getId() { return id; }
    public String getUserA() { return userA; }
    public String getUserB() { return userB; }
    public long getTimestamp() { return timestamp; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Match)) return false;
        Match match = (Match) o;
        return id.equals(match.id);
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }
}

// Observer Pattern: Match listener to dispatch notifications
interface MatchListener {
    void onMatchCreated(Match match, UserProfile profileA, UserProfile profileB);
}

// Haversine formula calculation utility
class GeoUtils {
    private static final double EARTH_RADIUS_KM = 6371.0;

    public static double distance(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                   Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
                   Math.sin(dLon / 2) * Math.sin(dLon / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return EARTH_RADIUS_KM * c;
    }
}

// Engine managing all profile lookups, swipes, and ELO matchmaking
class SwipeEngine {
    private final Map<String, UserProfile> profiles = new ConcurrentHashMap<>();
    
    // Maps: User -> Set of User IDs they have swiped on (avoid showing swiped profiles again)
    private final Map<String, Set<String>> swipedProfiles = new ConcurrentHashMap<>();
    
    // Maps: User -> Set of User IDs who swiped LIKE on them
    private final Map<String, Set<String>> likesReceived = new ConcurrentHashMap<>();
    
    // Daily swipe limits mapping (User -> DateString -> Count)
    private final Map<String, Map<String, AtomicInteger>> dailySwipeCaps = new ConcurrentHashMap<>();
    
    // Active unique matches
    private final Map<String, Match> activeMatches = new ConcurrentHashMap<>();
    
    // Match event listeners
    private final List<MatchListener> listeners = new CopyOnWriteArrayList<>();
    
    private final ReentrantLock matchLock = new ReentrantLock();
    private static final int DAILY_FREE_SWIPE_LIMIT = 100;

    public void registerProfile(UserProfile profile) {
        profiles.put(profile.getId(), profile);
    }

    public void registerMatchListener(MatchListener listener) {
        listeners.add(listener);
    }

    // Recommendation Engine: Return profiles sorted by proximity of ELO scores and Geo distances
    public List<UserProfile> getCandidates(String userId, double maxDistanceKm) {
        UserProfile user = profiles.get(userId);
        if (user == null) return Collections.emptyList();

        Set<String> alreadySwiped = swipedProfiles.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet());

        return profiles.values().stream()
            .filter(p -> !p.getId().equals(userId))
            .filter(p -> !alreadySwiped.contains(p.getId()))
            .filter(p -> GeoUtils.distance(user.getLatitude(), user.getLongitude(), p.getLatitude(), p.getLongitude()) <= maxDistanceKm)
            .sorted(Comparator.comparingInt((UserProfile p) -> Math.abs(p.getEloScore() - user.getEloScore()))
                              .thenComparingDouble(p -> GeoUtils.distance(user.getLatitude(), user.getLongitude(), p.getLatitude(), p.getLongitude())))
            .collect(Collectors.toList());
    }

    // Main Swipe Workflow
    public boolean recordSwipe(String swiperId, String swipeeId, SwipeDirection direction) {
        UserProfile swiper = profiles.get(swiperId);
        UserProfile swipee = profiles.get(swipeeId);
        if (swiper == null || swipee == null || swiperId.equals(swipeeId)) {
            System.out.println("Invalid profiles: " + swiperId + " -> " + swipeeId);
            return false;
        }

        // Daily limit check
        String today = new java.text.SimpleDateFormat("yyyy-MM-dd").format(new Date());
        Map<String, AtomicInteger> userCaps = dailySwipeCaps.computeIfAbsent(swiperId, k -> new ConcurrentHashMap<>());
        AtomicInteger counter = userCaps.computeIfAbsent(today, k -> new AtomicInteger(0));
        
        // Reserve a slot atomically, then roll back if the cap was already reached
        if (counter.incrementAndGet() > DAILY_FREE_SWIPE_LIMIT) {
            counter.decrementAndGet();
            System.out.println("[REJECTED] Daily swipe limit reached for user: " + swiperId);
            return false;
        }

        // Track swipe. A repeat swipe on the same profile is ignored: it frees its slot and changes no ELO
        if (!swipedProfiles.computeIfAbsent(swiperId, k -> ConcurrentHashMap.newKeySet()).add(swipeeId)) {
            counter.decrementAndGet();
            System.out.println("[IGNORED] Duplicate swipe: " + swiperId + " -> " + swipeeId);
            return false;
        }

        if (direction == SwipeDirection.LIKE) {
            // Register like
            likesReceived.computeIfAbsent(swipeeId, k -> ConcurrentHashMap.newKeySet()).add(swiperId);

            // Double ELO scoring update
            swiper.updateElo(swipee.getEloScore(), SwipeDirection.LIKE);

            // Thread-safe lock to prevent duplicate matches if users swipe at the exact same millisecond
            matchLock.lock();
            try {
                Set<String> swipeeLikes = likesReceived.get(swiperId);
                if (swipeeLikes != null && swipeeLikes.contains(swipeeId)) {
                    Match match = new Match(swiperId, swipeeId);
                    if (!activeMatches.containsKey(match.getId())) {
                        activeMatches.put(match.getId(), match);
                        // Notify listeners
                        for (MatchListener listener : listeners) {
                            listener.onMatchCreated(match, swiper, swipee);
                        }
                    }
                }
            } finally {
                matchLock.unlock();
            }
        } else {
            // Pass
            swiper.updateElo(swipee.getEloScore(), SwipeDirection.PASS);
        }
        return true;
    }

    public Collection<Match> getMatches() {
        return activeMatches.values();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        SwipeEngine engine = new SwipeEngine();

        // Register default Match Listener
        engine.registerMatchListener((match, profileA, profileB) -> {
            System.out.println("[ALERT] Match Event Triggered!");
            System.out.println("        Mutual Match! " + profileA.getName() + " (ELO: " + profileA.getEloScore() + 
                               ") <==> " + profileB.getName() + " (ELO: " + profileB.getEloScore() + ")");
        });

        // Set up test users (San Francisco bay area location coordinates)
        UserProfile user1 = new UserProfile("u1", "Alice", "Female", 25, 37.7749, -122.4194, 1000); // SF Center
        UserProfile user2 = new UserProfile("u2", "Bob", "Male", 26, 37.7849, -122.4094, 1020);     // 1.4 km from SF
        UserProfile user3 = new UserProfile("u3", "Charlie", "Male", 28, 37.3382, -121.8863, 1500); // San Jose (70km away)
        UserProfile user4 = new UserProfile("u4", "Diana", "Female", 24, 37.7760, -122.4180, 990);  // Close, close ELO

        engine.registerProfile(user1);
        engine.registerProfile(user2);
        engine.registerProfile(user3);
        engine.registerProfile(user4);

        System.out.println("=== 1. GEOGRAPHIC PROXIMITY CANDIDATES FOR ALICE (MAX 5KM) ===");
        List<UserProfile> candidates = engine.getCandidates("u1", 5.0);
        for (UserProfile candidate : candidates) {
            double distance = GeoUtils.distance(user1.getLatitude(), user1.getLongitude(), candidate.getLatitude(), candidate.getLongitude());
            System.out.println("  - " + candidate.getName() + " | Distance: " + String.format("%.2f", distance) + " km | ELO: " + candidate.getEloScore());
        }

        System.out.println("\\n=== 2. SWIPE AND REAL-TIME MATCH DETECTION ===");
        // Alice likes Bob
        engine.recordSwipe("u1", "u2", SwipeDirection.LIKE);
        // Bob likes Alice
        engine.recordSwipe("u2", "u1", SwipeDirection.LIKE);

        System.out.println("\\n=== 3. MUTUAL SWIPES FROM WORKER THREADS ===");
        ExecutorService executor = Executors.newFixedThreadPool(2);
        // Diana and Bob like each other from worker threads (awaited in turn so the output stays deterministic)
        try {
            executor.submit(() -> engine.recordSwipe("u4", "u2", SwipeDirection.LIKE)).get();
            executor.submit(() -> engine.recordSwipe("u2", "u4", SwipeDirection.LIKE)).get();
        } catch (ExecutionException e) {
            throw new RuntimeException(e);
        }

        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("\\n=== 4. TESTING SWIPE CAP LIMITS ===");
        UserProfile userLimit = new UserProfile("uLimit", "LimitGuy", "Male", 29, 37.7749, -122.4194, 1000);
        engine.registerProfile(userLimit);
        
        for (int i = 0; i < 105; i++) {
            engine.registerProfile(new UserProfile("t" + i, "Target" + i, "Female", 25, 37.7749, -122.4194, 1000));
            boolean status = engine.recordSwipe("uLimit", "t" + i, SwipeDirection.PASS);
            if (!status) {
                System.out.println("Blocked on swipe attempt number: " + (i + 1));
                break;
            }
        }

        System.out.println("\\n=== 5. DUPLICATE SWIPE IS IGNORED ===");
        int eloBefore = user1.getEloScore();
        boolean repeated = engine.recordSwipe("u1", "u2", SwipeDirection.LIKE);
        System.out.println("Duplicate swipe ignored: " + (!repeated && user1.getEloScore() == eloBefore));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum SwipeDirection { LIKE = "LIKE", PASS = "PASS" }

export class UserProfile {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly gender: string,
    public readonly age: number,
    public readonly latitude: number,
    public readonly longitude: number,
    public eloScore: number = 1000
  ) {}

  public updateElo(opponentElo: number, direction: SwipeDirection): void {
    const expected = 1.0 / (1.0 + Math.pow(10, (opponentElo - this.eloScore) / 400.0));
    const actual = direction === SwipeDirection.LIKE ? 1.0 : 0.0;
    this.eloScore += Math.round(32 * (actual - expected));
  }
}

export class Match {
  public readonly id: string;
  public readonly timestamp = Date.now();
  public readonly userA: string;
  public readonly userB: string;

  constructor(userA: string, userB: string) {
    if (userA < userB) {
      this.userA = userA;
      this.userB = userB;
    } else {
      this.userA = userB;
      this.userB = userA;
    }
    this.id = \`\${this.userA}:\${this.userB}\`;
  }
}

export class GeoUtils {
  private static EARTH_RADIUS_KM = 6371.0;

  public static distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return this.EARTH_RADIUS_KM * c;
  }
}

export interface MatchListener {
  onMatchCreated(match: Match, pA: UserProfile, pB: UserProfile): void;
}

export class SwipeEngine {
  private readonly profiles = new Map<string, UserProfile>();
  private readonly swipedProfiles = new Map<string, Set<string>>();
  private readonly likesReceived = new Map<string, Set<string>>();
  private readonly dailySwipeCaps = new Map<string, Map<string, number>>();
  private readonly activeMatches = new Map<string, Match>();
  private readonly listeners: MatchListener[] = [];
  
  private static DAILY_SWIPE_LIMIT = 100;

  public registerProfile(profile: UserProfile): void {
    this.profiles.set(profile.id, profile);
  }

  public registerMatchListener(listener: MatchListener): void {
    this.listeners.push(listener);
  }

  public getCandidates(userId: string, maxDistanceKm: number): UserProfile[] {
    const user = this.profiles.get(userId);
    if (!user) return [];

    const swiped = this.swipedProfiles.get(userId) || new Set<string>();

    return Array.from(this.profiles.values())
      .filter(p => p.id !== userId)
      .filter(p => !swiped.has(p.id))
      .filter(p => GeoUtils.distance(user.latitude, user.longitude, p.latitude, p.longitude) <= maxDistanceKm)
      .sort((a, b) => {
        // ELO Proximity sort first, then geo proximity
        const eloDiffA = Math.abs(a.eloScore - user.eloScore);
        const eloDiffB = Math.abs(b.eloScore - user.eloScore);
        if (eloDiffA !== eloDiffB) return eloDiffA - eloDiffB;

        const distA = GeoUtils.distance(user.latitude, user.longitude, a.latitude, a.longitude);
        const distB = GeoUtils.distance(user.latitude, user.longitude, b.latitude, b.longitude);
        return distA - distB;
      });
  }

  public recordSwipe(swiperId: string, swipeeId: string, direction: SwipeDirection): boolean {
    const swiper = this.profiles.get(swiperId);
    const swipee = this.profiles.get(swipeeId);
    if (!swiper || !swipee || swiperId === swipeeId) return false;

    // Daily swipe enforcement
    const today = new Date().toISOString().split("T")[0];
    if (!this.dailySwipeCaps.has(swiperId)) {
      this.dailySwipeCaps.set(swiperId, new Map());
    }
    const userCaps = this.dailySwipeCaps.get(swiperId)!;
    const swipesToday = userCaps.get(today) || 0;

    if (swipesToday >= SwipeEngine.DAILY_SWIPE_LIMIT) {
      console.log(\`[REJECTED] Swipe limit hit for \${swiperId}\`);
      return false;
    }

    if (!this.swipedProfiles.has(swiperId)) {
      this.swipedProfiles.set(swiperId, new Set());
    }
    const swiped = this.swipedProfiles.get(swiperId)!;
    // A repeat swipe on the same profile is ignored: it uses no slot and changes no ELO
    if (swiped.has(swipeeId)) {
      console.log(\`[IGNORED] Duplicate swipe: \${swiperId} -> \${swipeeId}\`);
      return false;
    }
    swiped.add(swipeeId);
    userCaps.set(today, swipesToday + 1);

    if (direction === SwipeDirection.LIKE) {
      if (!this.likesReceived.has(swipeeId)) {
        this.likesReceived.set(swipeeId, new Set());
      }
      this.likesReceived.get(swipeeId)!.add(swiperId);

      swiper.updateElo(swipee.eloScore, SwipeDirection.LIKE);

      // Check for mutual match
      const swiperLikes = this.likesReceived.get(swiperId);
      if (swiperLikes && swiperLikes.has(swipeeId)) {
        const match = new Match(swiperId, swipeeId);
        if (!this.activeMatches.has(match.id)) {
          this.activeMatches.set(match.id, match);
          for (const listener of this.listeners) {
            listener.onMatchCreated(match, swiper, swipee);
          }
        }
      }
    } else {
      swiper.updateElo(swipee.eloScore, SwipeDirection.PASS);
    }

    return true;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const engine = new SwipeEngine();

  const matchListener: MatchListener = {
    onMatchCreated: (_match, profileA, profileB) => {
      console.log("[ALERT] Match Event Triggered!");
      console.log(
        "        Mutual Match! " + profileA.name + " (ELO: " + profileA.eloScore + ") <=> " +
        profileB.name + " (ELO: " + profileB.eloScore + ")"
      );
    },
  };
  engine.registerMatchListener(matchListener);

  const user1 = new UserProfile("u1", "Alice", "Female", 25, 37.7749, -122.4194, 1000);
  const user2 = new UserProfile("u2", "Bob", "Male", 26, 37.7849, -122.4094, 1020);
  const user3 = new UserProfile("u3", "Charlie", "Male", 28, 37.3382, -121.8863, 1500);
  const user4 = new UserProfile("u4", "Diana", "Female", 24, 37.776, -122.418, 990);

  engine.registerProfile(user1);
  engine.registerProfile(user2);
  engine.registerProfile(user3);
  engine.registerProfile(user4);

  console.log("=== 1. GEOGRAPHIC PROXIMITY CANDIDATES FOR ALICE (MAX 5KM) ===");
  engine.getCandidates("u1", 5.0).forEach((candidate) => {
    const distance = GeoUtils.distance(user1.latitude, user1.longitude, candidate.latitude, candidate.longitude);
    console.log("  - " + candidate.name + " | Distance: " + distance.toFixed(2) + " km | ELO: " + candidate.eloScore);
  });

  console.log("\\n=== 2. SWIPE AND REAL-TIME MATCH DETECTION ===");
  engine.recordSwipe("u1", "u2", SwipeDirection.LIKE);
  engine.recordSwipe("u2", "u1", SwipeDirection.LIKE);

  console.log("\\n=== 3. SEQUENTIAL MUTUAL SWIPES (JS is single-threaded) ===");
  engine.recordSwipe("u4", "u2", SwipeDirection.LIKE);
  engine.recordSwipe("u2", "u4", SwipeDirection.LIKE);

  console.log("\\n=== 4. TESTING SWIPE CAP LIMITS ===");
  const limitUser = new UserProfile("uLimit", "LimitGuy", "Male", 29, 37.7749, -122.4194, 1000);
  engine.registerProfile(limitUser);
  for (let i = 0; i < 105; i++) {
    engine.registerProfile(new UserProfile("t" + i, "Target" + i, "Female", 25, 37.7749, -122.4194, 1000));
    const status = engine.recordSwipe("uLimit", "t" + i, SwipeDirection.PASS);
    if (!status) {
      console.log("Blocked on swipe attempt number: " + (i + 1));
      break;
    }
  }

  console.log("\\n=== 5. DUPLICATE SWIPE IS IGNORED ===");
  const eloBefore = user1.eloScore;
  const repeated = engine.recordSwipe("u1", "u2", SwipeDirection.LIKE);
  console.log("Duplicate swipe ignored: " + (!repeated && user1.eloScore === eloBefore));
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import time
from enum import Enum
from threading import RLock
from datetime import date
from typing import List, Set, Dict

class SwipeDirection(Enum):
    LIKE = 1
    PASS = 2

class UserProfile:
    def __init__(self, user_id: str, name: str, gender: str, age: int, lat: float, lon: float, elo_score: int = 1000):
        self.id = user_id
        self.name = name
        self.gender = gender
        self.age = age
        self.latitude = lat
        self.longitude = lon
        self.elo_score = elo_score

    def update_elo(self, opponent_elo: int, direction: SwipeDirection):
        expected = 1.0 / (1.0 + math.pow(10, (opponent_elo - self.elo_score) / 400.0))
        actual = 1.0 if direction == SwipeDirection.LIKE else 0.0
        self.elo_score += int(32 * (actual - expected))

class Match:
    def __init__(self, user_a: str, user_b: str):
        if user_a < user_b:
            self.user_a = user_a
            self.user_b = user_b
        else:
            self.user_a = user_b
            self.user_b = user_a
        self.id = f"{self.user_a}:{self.user_b}"
        self.timestamp = time.time()

class GeoUtils:
    EARTH_RADIUS_KM = 6371.0

    @classmethod
    def distance(cls, lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        d_lat = math.radians(lat2 - lat1)
        d_lon = math.radians(lon2 - lon1)
        a = (math.sin(d_lat / 2) ** 2 +
             math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) *
             math.sin(d_lon / 2) ** 2)
        c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
        return cls.EARTH_RADIUS_KM * c

class SwipeEngine:
    def __init__(self):
        self.profiles: Dict[str, UserProfile] = {}
        self.swiped_profiles: Dict[str, Set[str]] = {}
        self.likes_received: Dict[str, Set[str]] = {}
        self.daily_swipe_caps: Dict[str, Dict[str, int]] = {}
        self.active_matches: Dict[str, Match] = {}
        self.listeners = []
        self.lock = RLock()
        self.daily_limit = 100

    def register_profile(self, profile: UserProfile):
        self.profiles[profile.id] = profile

    def register_match_listener(self, listener):
        self.listeners.append(listener)

    def get_candidates(self, user_id: str, max_distance_km: float) -> List[UserProfile]:
        user = self.profiles.get(user_id)
        if not user:
            return []

        swiped = self.swiped_profiles.get(user_id, set())

        candidates = []
        for p in self.profiles.values():
            if p.id == user_id or p.id in swiped:
                continue
            dist = GeoUtils.distance(user.latitude, user.longitude, p.latitude, p.longitude)
            if dist <= max_distance_km:
                candidates.append((p, dist))

        # Sort by ELO proximity, then Geo distance
        candidates.sort(key=lambda item: (abs(item[0].elo_score - user.elo_score), item[1]))
        return [item[0] for item in candidates]

    def record_swipe(self, swiper_id: str, swipee_id: str, direction: SwipeDirection) -> bool:
        with self.lock:
            swiper = self.profiles.get(swiper_id)
            swipee = self.profiles.get(swipee_id)
            if not swiper or not swipee or swiper_id == swipee_id:
                return False

            # Limit Cap Enforcement
            today = str(date.today())
            user_caps = self.daily_swipe_caps.setdefault(swiper_id, {})
            current_swipes = user_caps.get(today, 0)

            if current_swipes >= self.daily_limit:
                print(f"[REJECTED] Daily swipe limit reached for user: {swiper_id}")
                return False

            swiped = self.swiped_profiles.setdefault(swiper_id, set())
            # A repeat swipe on the same profile is ignored: it uses no slot and changes no ELO
            if swipee.id in swiped:
                print(f"[IGNORED] Duplicate swipe: {swiper_id} -> {swipee.id}")
                return False
            swiped.add(swipee.id)
            user_caps[today] = current_swipes + 1

            if direction == SwipeDirection.LIKE:
                self.likes_received.setdefault(swipee.id, set()).add(swiper_id)
                swiper.update_elo(swipee.elo_score, SwipeDirection.LIKE)

                # Check mutual match
                swiper_likes = self.likes_received.get(swiper_id, set())
                if swipee.id in swiper_likes:
                    match = Match(swiper_id, swipee.id)
                    if match.id not in self.active_matches:
                        self.active_matches[match.id] = match
                        for listener in self.listeners:
                            listener(match, swiper, swipee)
            else:
                swiper.update_elo(swipee.elo_score, SwipeDirection.PASS)

            return True
if __name__ == "__main__":
    import concurrent.futures
    engine = SwipeEngine()

    # Register default Match Listener
    def match_listener(match, profile_a, profile_b):
        print("[ALERT] Match Event Triggered!")
        print(f"        Mutual Match! {profile_a.name} (ELO: {profile_a.elo_score}) <==> {profile_b.name} (ELO: {profile_b.elo_score})")

    engine.register_match_listener(match_listener)

    # Set up test users
    user1 = UserProfile("u1", "Alice", "Female", 25, 37.7749, -122.4194, 1000)
    user2 = UserProfile("u2", "Bob", "Male", 26, 37.7849, -122.4094, 1020)
    user3 = UserProfile("u3", "Charlie", "Male", 28, 37.3382, -121.8863, 1500)
    user4 = UserProfile("u4", "Diana", "Female", 24, 37.7760, -122.4180, 990)

    engine.register_profile(user1)
    engine.register_profile(user2)
    engine.register_profile(user3)
    engine.register_profile(user4)

    print("=== 1. GEOGRAPHIC PROXIMITY CANDIDATES FOR ALICE (MAX 5KM) ===")
    candidates = engine.get_candidates("u1", 5.0)
    for candidate in candidates:
        distance = GeoUtils.distance(user1.latitude, user1.longitude, candidate.latitude, candidate.longitude)
        print(f"  - {candidate.name} | Distance: {distance:.2f} km | ELO: {candidate.elo_score}")

    print("\\n=== 2. SWIPE AND REAL-TIME MATCH DETECTION ===")
    engine.record_swipe("u1", "u2", SwipeDirection.LIKE)
    engine.record_swipe("u2", "u1", SwipeDirection.LIKE)

    print("\\n=== 3. MUTUAL SWIPES FROM WORKER THREADS ===")
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        # Awaited in turn so the output stays deterministic
        executor.submit(lambda: engine.record_swipe("u4", "u2", SwipeDirection.LIKE)).result()
        executor.submit(lambda: engine.record_swipe("u2", "u4", SwipeDirection.LIKE)).result()

    print("\\n=== 4. TESTING SWIPE CAP LIMITS ===")
    user_limit = UserProfile("uLimit", "LimitGuy", "Male", 29, 37.7749, -122.4194, 1000)
    engine.register_profile(user_limit)
    
    for i in range(105):
        engine.register_profile(UserProfile(f"t{i}", f"Target{i}", "Female", 25, 37.7749, -122.4194, 1000))
        status = engine.record_swipe("uLimit", f"t{i}", SwipeDirection.PASS)
        if not status:
            print(f"Blocked on swipe attempt number: {i + 1}")
            break

    print("\\n=== 5. DUPLICATE SWIPE IS IGNORED ===")
    elo_before = user1.elo_score
    repeated = engine.record_swipe("u1", "u2", SwipeDirection.LIKE)
    print("Duplicate swipe ignored: " + str((not repeated) and user1.elo_score == elo_before).lower())
`;

export const content: ProblemContent = {
  slug: "45-tinder-swipe-engine",
  quickCard: {
    kind: "lld",
    entities: [
      "SwipeEngine",
      "UserProfile",
      "Match",
      "MatchListener",
      "GeoUtils",
      "SwipeDirection",
    ],
    patterns: [
      { pattern: "Observer", where: "`MatchListener.onMatchCreated()` lets push, email or analytics hooks attach without touching match detection." },
      { pattern: "Facade", where: "`SwipeEngine` hides the profile store, like index, caps and match registry behind `getCandidates()` and `recordSwipe()`." },
    ],
    keyIdea: "Keep a reverse index. Each like lands in the swipee's `likesReceived` set, so when A likes B the engine looks in A's own set for B. That is an O(1) reciprocity test, and the match id is the two user ids sorted.",
    hazard: "Two users like each other at the same instant. Match creation runs under `matchLock` and checks `activeMatches` by the sorted `A:B` key first, so exactly one match and one notification result in the Java blueprint.",
    extensions: [
      "Replace the full scan in `getCandidates()` with a geohash grid so only nearby cells are read.",
      "Paid tier: turn the 100 swipe daily limit into a per-user policy with a higher or unlimited cap.",
      "Rewind the last swipe by removing it from `swipedProfiles` and `likesReceived` under the same lock.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why can two users who like each other at the same instant never both miss the match?",
        answer: "In recordSwipe each side first adds its own like to likesReceived for the swipee, and only then takes matchLock and reads the other side's set. So whichever swipe finishes its write last must see the earlier like. At worst both see each other, and then the activeMatches check on the sorted id key lets only one create the Match and notify listeners. If the add happened after the check, a match could be lost.",
        level: "senior",
      },
      {
        question: "A user passes on a profile and later swipes right on it. What does the engine do?",
        answer: "recordSwipe ignores it. The Java code adds the swipee to swipedProfiles atomically and, when add returns false, gives back the reserved daily slot and returns false, so repeats never farm Elo or burn the cap. The side effect is that a changed mind is also dropped, because the like never registers. To allow one upgrade I would store a Map from swipee to SwipeDirection, accept PASS to LIKE once, and apply Elo only on that change. The cost is slightly richer swipe state.",
        level: "senior",
      },
      {
        question: "Why does the daily cap use incrementAndGet then decrementAndGet instead of get then increment?",
        answer: "A check then act would let two racing swipes both read 99 and both pass, giving 101. incrementAndGet reserves a slot atomically, and a swipe that sees more than DAILY_FREE_SWIPE_LIMIT gives the slot back. The gap is that the counter briefly reads 101 for a rejected caller, which is harmless. Another gap is that old date keys stay in dailySwipeCaps forever, so a cleanup job is needed.",
        level: "senior",
      },
      {
        question: "Paid users get a higher cap. Which class do you touch and what do you avoid?",
        answer: "Do not add if checks for tiers inside SwipeEngine.recordSwipe. Introduce a SwipeLimitPolicy interface with a method like limitFor(UserProfile), and replace the DAILY_FREE_SWIPE_LIMIT constant with a call to it. UserProfile gets a tier field. The engine then stays closed for new tiers, and tests can inject a policy with a limit of 2. The cost is one more object to wire in.",
        level: "senior",
      },
      {
        question: "getCandidates scans every profile. What breaks at ten million users and what replaces it?",
        answer: "profiles.values().stream() computes a Haversine distance twice per profile per call, so latency grows linearly and the sort runs on the whole result. Replace the scan with a geohash grid that maps a cell to profile ids, read the cell and its neighbours, then sort only that small set by Elo gap. Candidates then become approximate near cell borders. Paginate the output so the client does not load all of it.",
        level: "staff",
      },
      {
        question: "UserProfile.eloScore is a plain int. What can go wrong and how do you fix it without a global lock?",
        answer: "updateElo is a read modify write on a field with no synchronization. Two swipes on the same swiper can lose an update, and getCandidates can sort while the value changes, which can violate the comparator contract. Make eloScore an AtomicInteger or make updateElo synchronized, and read a snapshot once per sort. A global lock would serialize all swipes, so keep the lock per profile.",
        level: "staff",
      },
      {
        question: "The engine must run on several servers. Which state moves and which guarantees get weaker?",
        answer: "swipedProfiles, likesReceived, dailySwipeCaps and activeMatches all become shared store data, and matchLock no longer works across processes. Replace it with an atomic insert of the sorted match id, such as a unique key in a database, so only one server wins and fires onMatchCreated. The cap becomes an atomic counter in the store. The cost is network latency per swipe and the need to dedupe notifications.",
        level: "staff",
      },
    ],
  },
  title: "Tinder Swipe Engine",
  order: 45,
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
              <li><strong>Geo-Based Candidate Search</strong>: Filter profiles by distance using standard Haversine formulas.</li>
              <li><strong>Real-time Mutual Match Checking</strong>: Detect matching likes instantly and notify both users dynamically.</li>
              <li><strong>Elo Score Matchmakers</strong>: Balance recommendation pools by ranking candidates with similar Elo ratings.</li>
              <li><strong>Daily Swipe Limits</strong>: Limit free-tier accounts to a maximum of 100 swipes per day.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-time WebSocket Messaging Channels</strong>: Excludes live chat servers and media transfers (covered in Slack).</li>
              <li><strong>No Advanced Profile Photo Moderation</strong>: Bypasses automatic image scanning for content moderation.</li>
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
          <p>The engine holds profiles, per-user swipe history, received likes, daily caps, and active matches, and notifies listeners on a mutual like. Profiles carry coordinates and an Elo score, and a geo utility computes distance. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Tinder Swipe Engine  ·  UML Class Diagram
==============================================================================================================

                          ┌────────────────────────────────────────────────────────────┐
                          │                        SwipeEngine                         │
                          ├────────────────────────────────────────────────────────────┤
                          │ - profiles: Map<String, UserProfile>                       │
                          │ - swipedProfiles: Map<String, Set<String>>                 │
                          │ - likesReceived: Map<String, Set<String>>                  │
                          │ - dailySwipeCaps: Map<String, Map<String, AtomicInteger>>  │
                          │ - activeMatches: Map<String, Match>                        │
                          │ - listeners: List<MatchListener>                           │
                          │ - matchLock: ReentrantLock                                 │
                          ├────────────────────────────────────────────────────────────┤
                          │ + getCandidates(userId, maxKm): List  «geo + Elo sort»     │
                          │ + recordSwipe(swiper, swipee, dir): boolean  «AHA mutual»  │
                          └──────────────────────────────┬─────────────────────────────┘
                                                         │
                   ┌──────────────────┬──────────────────┼──────────────────────────────────────┐
                   │ ranks            │ uses             │ creates                              │ notifies
                   ▼                  │                  ▼                                      ▼
  ┌────────────────────────────────┐  │   ┌─────────────────────────────┐      ┌────────────────────────────────┐
  │          UserProfile           │  │   │            Match            │      │          «interface»           │
  ├────────────────────────────────┤  │   ├─────────────────────────────┤      │         MatchListener          │
  │ - id, name, gender: String     │  │   │ - id: String  «sorted A:B»  │      ├────────────────────────────────┤
  │ - latitude, longitude: double  │  │   │ - userA, userB: String      │      │ + onMatchCreated(match, a, b)  │
  │ - age, eloScore: int           │  │   │ - timestamp: long           │      └────────────────────────────────┘
  ├────────────────────────────────┤  │   └─────────────────────────────┘
  │ + updateElo(oppElo, dir)       │  │
  └────────────────────────────────┘  │
                                      │
                                      │
                                      ▼
                 ┌──────────────────────────────────────┐
                 │               GeoUtils               │
                 ├──────────────────────────────────────┤
                 │ - EARTH_RADIUS_KM: double            │
                 ├──────────────────────────────────────┤
                 │ + distance(..): double  «Haversine»  │
                 └──────────────────────────────────────┘

  AHA: recordSwipe records a LIKE in the swipee's 'likesReceived' set, then checks the swiper's own
  'likesReceived' for the swipee -> O(1) reciprocity. Match id = sorted(A,B) so A:B == B:A (no duplicates).
  Match creation runs under matchLock so two simultaneous likes yield one match + one notification (Java).

  Legend:   ◆── owns    ──▶ ranks/creates/notifies    ▼── uses utility
`} />
          <ul>
            <li><strong>Reciprocity index</strong>: The engine keeps a per-user set of received likes, so detecting a mutual match is an O(1) lookup instead of a scan.</li>
            <li><strong>Ranked candidates</strong>: <code>UserProfile</code> carries coordinates and an Elo score, letting the engine sort by closeness in both geography and desirability.</li>
            <li><strong>Event fan-out</strong>: <code>MatchListener</code> decouples match detection from notifications, so push, email, or analytics hooks attach without touching core logic.</li>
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
            <li><strong>Observer Pattern (Match Notifications)</strong>:
              Decoupling match events from notification dispatchers allows you to add features (push alerts, email summaries) without altering match logic, satisfying Open-Closed Principle.
            </li>
            <li><strong>Facade Pattern (Single Entry Point)</strong>:
              <code>SwipeEngine</code> hides the profile store, swipe history, reverse like index, daily caps and match registry behind <code>getCandidates()</code> and <code>recordSwipe()</code>, so callers never touch those maps directly.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>UserProfile</code> owns a user&rsquo;s data and Elo update, <code>GeoUtils</code> owns distance math, and <code>Match</code> owns the canonical match key. Swipe caps and match detection both live inside <code>SwipeEngine</code>, which is a deliberate simplification.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Mutual-Match Detection, Geo Filtering & Elo Ranking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A swipe engine answers two questions fast and correctly: who should I show next, and did these two people just match. Both reduce to the right indexes plus one careful locked section.</p>
          <h3>Mutual Matches Are A Reverse-Index Lookup</h3>
          <p>Every like is recorded in a per-user set of likes received. When A likes B, the engine simply asks whether B already likes A by checking A&rsquo;s own received-likes set. The aha moment is that this turns match detection into a single constant-time set lookup rather than scanning B&rsquo;s swipe history, and the match id is built from the two user ids sorted, so A-then-B and B-then-A produce the identical key and never create duplicate matches.</p>
          <h3>Candidate Ranking Combines Distance And Elo</h3>
          <p>Candidates exclude the viewer and anyone already swiped, then are filtered to those within the requested radius using the Haversine great-circle distance. The survivors are sorted primarily by how close their Elo rating is to the viewer&rsquo;s, and secondarily by physical distance, which keeps the deck both geographically relevant and competitively balanced.</p>
          <h3>Correctness Under Simultaneous Swipes</h3>
          <p>The dangerous case is both users liking each other in the same instant. In the Java blueprint the match creation step runs under a lock and checks the active-matches map by its canonical key before inserting, so two concurrent likes yield one match and one notification. The daily cap reserves a slot with <code>incrementAndGet()</code> and rolls it back if the limit was passed, so racing requests cannot exceed it. The TypeScript blueprint relies on the single-threaded event loop, and the Python blueprint serializes <code>record_swipe()</code> with one re-entrant lock.</p>
          <ol>
            <li>Reject unknown users and self-swipes, then enforce the daily swipe cap.</li>
            <li>Ignore the swipe if the swiper already swiped this profile, without spending a slot, then record it and, on a like, add the swiper to the swipee&rsquo;s received-likes set.</li>
            <li>Check the viewer&rsquo;s received-likes set for reciprocity.</li>
            <li>Under a lock, create the match by canonical key if absent and notify listeners.</li>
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
          <h3>Swipe & Match Verification Sequence</h3>
          <ol>
            <li>User swipes right on a profile: <code>swipe(swiperId, swipeeId, LIKE)</code>.</li>
            <li>Reject unknown users and self-swipes, then verify the daily swipe limit has not been exceeded and that this profile was not already swiped.</li>
            <li>Write a swipe record:
              <ol type="a">
                <li>If PASS, save the record and return.</li>
                <li>If LIKE, register the interest in the likes database.</li>
              </ol>
            </li>
            <li>Check for a mutual match:
              <ol type="a">
                <li>Query if the swipee has already liked the swiper.</li>
                <li>If a mutual like exists, instantiate a <code>Match</code> object.</li>
                <li>Publish a match notification event to trigger user alerts.</li>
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
            Two likes can arrive at the same moment, and the daily counter can be hit by racing requests. The three blueprints handle this differently, and the limits below are real.
          </p>
          <ul>
            <li><strong>Idempotent Match Key</strong>: The match id is the two user ids sorted, such as <code>u2:u4</code>. In Java the check of <code>activeMatches</code> and the insert both run inside <code>matchLock</code>, so only one of two simultaneous likes creates the match and fires listeners. Listeners run while the lock is held, so a slow listener blocks other matches.</li>
            <li><strong>Atomic Daily Cap (Java)</strong>: The counter is an <code>AtomicInteger</code> inside a <code>ConcurrentHashMap</code>. A swipe calls <code>incrementAndGet()</code> and undoes it with <code>decrementAndGet()</code> if the result passes 100, so racing swipes cannot exceed the limit.</li>
            <li><strong>TypeScript And Python</strong>: TypeScript has no locks because the event loop runs <code>recordSwipe()</code> to completion. Python wraps <code>record_swipe()</code> in one <code>RLock</code>, which makes the cap and match steps safe against other swipes. <code>get_candidates()</code> takes no lock.</li>
            <li><strong>Known Limitations</strong>: In Java the reverse index is updated before <code>matchLock</code> is taken, and <code>UserProfile.eloScore</code> is a plain field updated without synchronization, so concurrent Elo updates can be lost and <code>getCandidates()</code> may sort on a score that is changing. The daily key uses the server date and old date entries are never evicted. A production system would use a per-user lock or a database transaction.</li>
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
          <p>Clean reference designs demonstrating matchmaking engines in Java, TypeScript, and Python.</p>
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
          <p>A swipe engine blends geo filtering, a reverse-index for reciprocity, rate caps, and event notifications, so it connects to other social-graph and capped-counter designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/28-linkedin-social-graph" className="content-internal-link">LinkedIn Social Graph</Link> shares reciprocal-connection modeling and graph lookups.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares the per-user daily swipe cap mechanism.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/37-discord-slack" className="content-internal-link">Discord / Slack</Link> shares real-time event fan-out to listeners.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> dispatches match notifications.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> gives callers one entry point over the engine&rsquo;s internal stores.</li>
          </ul>
        </div>
      ),
    },
  ],
};
