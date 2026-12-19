import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Foursquare Check-In System";
export const summary = "Design a location check-in system supporting venue discovery, check-in recording, tip/review creation, badge awards, and mayor (most-recent-check-in leader) tracking.";
export const category = "Geo";
export const difficulty = 2;
export const keyFocus = "Venue Search, Badges";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Collectors;

class Point {
    private final double lat;
    private final double lng;

    public Point(double lat, double lng) {
        this.lat = lat;
        this.lng = lng;
    }

    public double getLat() { return lat; }
    public double getLng() { return lng; }
}

class Venue {
    private final String venueId;
    private final String name;
    private final String category;
    private final Point location;
    private final List<String> tips = new CopyOnWriteArrayList<>();
    private int checkInCount = 0;

    public Venue(String venueId, String name, String category, Point location) {
        this.venueId = venueId;
        this.name = name;
        this.category = category;
        this.location = location;
    }

    public synchronized void incrementCheckIn() {
        this.checkInCount++;
    }

    public void addTip(String tip) {
        this.tips.add(tip);
    }

    public String getVenueId() { return venueId; }
    public String getName() { return name; }
    public String getCategory() { return category; }
    public Point getLocation() { return location; }
    public List<String> getTips() { return tips; }
    public synchronized int getCheckInCount() { return checkInCount; }
}

class CheckIn {
    private final String checkInId;
    private final String userId;
    private final String venueId;
    private final long timestampMs;
    private final String message;

    public CheckIn(String checkInId, String userId, String venueId, String message) {
        this.checkInId = checkInId;
        this.userId = userId;
        this.venueId = venueId;
        this.timestampMs = System.currentTimeMillis();
        this.message = message;
    }

    public String getCheckInId() { return checkInId; }
    public String getUserId() { return userId; }
    public String getVenueId() { return venueId; }
    public long getTimestampMs() { return timestampMs; }
    public String getMessage() { return message; }
}

class Badge {
    private final String badgeId;
    private final String name;
    private final String description;

    public Badge(String badgeId, String name, String description) {
        this.badgeId = badgeId;
        this.name = name;
        this.description = description;
    }

    public String getBadgeId() { return badgeId; }
    public String getName() { return name; }
    public String getDescription() { return description; }
}

class BadgeEngine {
    public static List<Badge> evaluateBadges(List<CheckIn> userHistory, List<Venue> allVenues) {
        List<Badge> unlocked = new ArrayList<>();
        if (userHistory.isEmpty()) return unlocked;

        Map<String, Venue> venueMap = allVenues.stream().collect(Collectors.toMap(Venue::getVenueId, v -> v));

        // Rule 1: Adventurer Badge (First check-in ever)
        if (userHistory.size() >= 1) {
            unlocked.add(new Badge("adventurer", "Adventurer", "First check-in completed!"));
        }

        // Rule 2: Local Hero Badge (10 check-ins at the exact same venue)
        Map<String, Long> venueCheckInCounts = userHistory.stream()
                .collect(Collectors.groupingBy(CheckIn::getVenueId, Collectors.counting()));
        boolean hasLocalHero = venueCheckInCounts.values().stream().anyMatch(c -> c >= 10);
        if (hasLocalHero) {
            unlocked.add(new Badge("local_hero", "Local Hero", "Checked in 10 times at the same venue!"));
        }

        // Rule 3: Explorer Badge (Checked in across 5 distinct venue categories)
        Set<String> uniqueCategories = userHistory.stream()
                .map(c -> venueMap.get(c.getVenueId()))
                .filter(Objects::nonNull)
                .map(Venue::getCategory)
                .collect(Collectors.toSet());
        if (uniqueCategories.size() >= 5) {
            unlocked.add(new Badge("explorer", "Explorer", "Explored venues in 5 unique categories!"));
        }

        return unlocked;
    }
}

class CheckInService {
    private final ConcurrentHashMap<String, Venue> venues = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<CheckIn>> userHistory = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<CheckIn>> venueHistory = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> userUnlockedBadges = new ConcurrentHashMap<>();
    private static final long SIXTY_DAYS_MS = 60L * 24 * 3600 * 1000;

    public void addVenue(Venue venue) {
        venues.put(venue.getVenueId(), venue);
    }

    public void checkIn(String userId, String venueId, String message) {
        Venue venue = venues.get(venueId);
        if (venue == null) throw new IllegalArgumentException("Venue does not exist!");

        venue.incrementCheckIn();
        String checkInId = UUID.randomUUID().toString();
        CheckIn checkIn = new CheckIn(checkInId, userId, venueId, message);

        userHistory.computeIfAbsent(userId, k -> new CopyOnWriteArrayList<>()).add(checkIn);
        venueHistory.computeIfAbsent(venueId, k -> new CopyOnWriteArrayList<>()).add(checkIn);

        // Evaluate and award badges
        List<Badge> currentBadges = BadgeEngine.evaluateBadges(userHistory.get(userId), new ArrayList<>(venues.values()));
        Set<String> awardedBadgeIds = userUnlockedBadges.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet());
        for (Badge b : currentBadges) {
            if (awardedBadgeIds.add(b.getBadgeId())) {
                System.out.println("BADGE UNLOCKED -> User: " + userId + " | Badge: " + b.getName() + " - " + b.getDescription());
            }
        }
    }

    // Resolves Mayor over 60-day window
    public String resolveMayor(String venueId) {
        List<CheckIn> history = venueHistory.get(venueId);
        if (history == null || history.isEmpty()) return "NO MAYOR";

        long cutoff = System.currentTimeMillis() - SIXTY_DAYS_MS;
        Map<String, Long> userCounts = history.stream()
                .filter(c -> c.getTimestampMs() >= cutoff)
                .collect(Collectors.groupingBy(CheckIn::getUserId, Collectors.counting()));

        return userCounts.entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .map(Map.Entry::getKey)
                .orElse("NO MAYOR");
    }

    // Haversine Distance venue search
    public List<Venue> searchVenues(Point center, double radiusKm) {
        List<Venue> results = new ArrayList<>();
        for (Venue venue : venues.values()) {
            double distance = calculateDistance(center, venue.getLocation());
            if (distance <= radiusKm) {
                results.add(venue);
            }
        }
        // Sort by distance ascending
        results.sort(Comparator.comparingDouble(v -> calculateDistance(center, v.getLocation())));
        return results;
    }

    private double calculateDistance(Point p1, Point p2) {
        double R = 6371.0; // Earth's radius in kilometers
        double latDistance = Math.toRadians(p2.getLat() - p1.getLat());
        double lngDistance = Math.toRadians(p2.getLng() - p1.getLng());
        double a = Math.sin(latDistance / 2) * Math.sin(latDistance / 2)
                + Math.cos(Math.toRadians(p1.getLat())) * Math.cos(Math.toRadians(p2.getLat()))
                * Math.sin(lngDistance / 2) * Math.sin(lngDistance / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    public List<CheckIn> getUserHistory(String userId) {
        return userHistory.getOrDefault(userId, Collections.emptyList());
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA FOURSQUARE CHECK-IN SIMULATION ===");
        CheckInService service = new CheckInService();
        
        Venue v1 = new Venue("venue-1", "Coffee Shop", "Food & Drink", new Point(40.7128, -74.0060));
        Venue v2 = new Venue("venue-2", "Gym", "Fitness", new Point(40.7130, -74.0070));
        service.addVenue(v1);
        service.addVenue(v2);
        
        System.out.println("User check-in at Coffee Shop...");
        service.checkIn("user-123", "venue-1", "Enjoying my latte");
        
        System.out.println("Searching venues within 1km...");
        List<Venue> nearby = service.searchVenues(new Point(40.7129, -74.0065), 1.0);
        for (Venue v : nearby) {
            System.out.println("Found venue: " + v.getName() + " | Category: " + v.getCategory());
        }
        
        System.out.println("Mayor of venue-1: " + service.resolveMayor("venue-1"));
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface Point {
  lat: number;
  lng: number;
}

export class Venue {
  public tips: string[] = [];
  public checkInCount = 0;

  constructor(
    public venueId: string,
    public name: string,
    public category: string,
    public location: Point
  ) {}

  public incrementCheckIn(): void {
    this.checkInCount++;
  }

  public addTip(tip: string): void {
    this.tips.push(tip);
  }
}

export interface CheckIn {
  checkInId: string;
  userId: string;
  venueId: string;
  timestampMs: number;
  message: string;
}

export interface Badge {
  badgeId: string;
  name: string;
  description: string;
}

export class BadgeEngine {
  public static evaluateBadges(userHistory: CheckIn[], allVenues: Venue[]): Badge[] {
    const unlocked: Badge[] = [];
    if (userHistory.length === 0) return unlocked;

    const venueMap = new Map(allVenues.map(v => [v.venueId, v]));

    // Rule 1: Adventurer (First check-in)
    if (userHistory.length >= 1) {
      unlocked.push({
        badgeId: "adventurer",
        name: "Adventurer",
        description: "First check-in completed!"
      });
    }

    // Rule 2: Local Hero (10 check-ins at exact same venue)
    const counts = new Map<string, number>();
    for (const c of userHistory) {
      counts.set(c.venueId, (counts.get(c.venueId) || 0) + 1);
    }
    const hasLocalHero = Array.from(counts.values()).some(count => count >= 10);
    if (hasLocalHero) {
      unlocked.push({
        badgeId: "local_hero",
        name: "Local Hero",
        description: "Checked in 10 times at the same venue!"
      });
    }

    // Rule 3: Explorer (5 distinct categories)
    const categories = new Set<string>();
    for (const c of userHistory) {
      const v = venueMap.get(c.venueId);
      if (v) {
        categories.add(v.category);
      }
    }
    if (categories.size >= 5) {
      unlocked.push({
        badgeId: "explorer",
        name: "Explorer",
        description: "Explored venues in 5 unique categories!"
      });
    }

    return unlocked;
  }
}

export class CheckInService {
  private venues = new Map<string, Venue>();
  private userHistoryMap = new Map<string, CheckIn[]>();
  private venueHistoryMap = new Map<string, CheckIn[]>();
  private userUnlockedBadges = new Map<string, Set<string>>();
  private readonly sixtyDaysMs = 60 * 24 * 3600 * 1000;

  public addVenue(venue: Venue): void {
    this.venues.set(venue.venueId, venue);
  }

  public checkIn(userId: string, venueId: string, message: string): void {
    const venue = this.venues.get(venueId);
    if (!venue) throw new Error("Venue does not exist!");

    venue.incrementCheckIn();
    const checkInId = Math.random().toString(36).substring(2, 9);
    const checkIn: CheckIn = {
      checkInId,
      userId,
      venueId,
      timestampMs: Date.now(),
      message
    };

    if (!this.userHistoryMap.has(userId)) {
      this.userHistoryMap.set(userId, []);
    }
    this.userHistoryMap.get(userId)!.push(checkIn);

    if (!this.venueHistoryMap.has(venueId)) {
      this.venueHistoryMap.set(venueId, []);
    }
    this.venueHistoryMap.get(venueId)!.push(checkIn);

    // Evaluate badges
    const allBadges = BadgeEngine.evaluateBadges(
      this.userHistoryMap.get(userId)!,
      Array.from(this.venues.values())
    );

    if (!this.userUnlockedBadges.has(userId)) {
      this.userUnlockedBadges.set(userId, new Set());
    }
    const unlockedSet = this.userUnlockedBadges.get(userId)!;
    for (const b of allBadges) {
      unlockedSet.add(b.badgeId);
    }
  }

  public resolveMayor(venueId: string): string {
    const history = this.venueHistoryMap.get(venueId) || [];
    if (history.length === 0) return "NO MAYOR";

    const cutoff = Date.now() - this.sixtyDaysMs;
    const userCounts = new Map<string, number>();

    for (const c of history) {
      if (c.timestampMs >= cutoff) {
        userCounts.set(c.userId, (userCounts.get(c.userId) || 0) + 1);
      }
    }

    let mayor = "NO MAYOR";
    let maxCount = 0;
    for (const [userId, count] of userCounts.entries()) {
      if (count > maxCount) {
        maxCount = count;
        mayor = userId;
      }
    }
    return mayor;
  }

  public searchVenues(center: Point, radiusKm: number): Venue[] {
    const results: { venue: Venue; distance: number }[] = [];
    for (const venue of this.venues.values()) {
      const distance = this.calculateDistance(center, venue.location);
      if (distance <= radiusKm) {
        results.push({ venue, distance });
      }
    }
    results.sort((a, b) => a.distance - b.distance);
    return results.map(r => r.venue);
  }

  private calculateDistance(p1: Point, p2: Point): number {
    const R = 6371; // Earth radius in km
    const latDistance = (p2.lat - p1.lat) * Math.PI / 180;
    const lngDistance = (p2.lng - p1.lng) * Math.PI / 180;
    const a = Math.sin(latDistance / 2) * Math.sin(latDistance / 2)
            + Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180)
            * Math.sin(lngDistance / 2) * Math.sin(lngDistance / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS FOURSQUARE CHECK-IN DEMO ===");
  const service = new CheckInService();
  
  const v1 = new Venue("venue-1", "Coffee Shop", "Food & Drink", { lat: 40.7128, lng: -74.0060 });
  const v2 = new Venue("venue-2", "Gym", "Fitness", { lat: 40.7130, lng: -74.0070 });
  service.addVenue(v1);
  service.addVenue(v2);
  
  console.log("User check-in at Coffee Shop...");
  service.checkIn("user-123", "venue-1", "Enjoying my latte");
  
  console.log("Searching venues within 1km...");
  const nearby = service.searchVenues({ lat: 40.7129, lng: -74.0065 }, 1.0);
  for (const v of nearby) {
    console.log(\`Found venue: \${v.name} | Category: \${v.category}\`);
  }
  
  console.log(\`Mayor of venue-1: \${service.resolveMayor("venue-1")}\`);
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
import uuid
from typing import List, Dict, Set, Optional

class Point:
    def __init__(self, lat: float, lng: float):
        self.lat = lat
        self.lng = lng

class Venue:
    def __init__(self, venue_id: str, name: str, category: str, location: Point):
        self.venue_id = venue_id
        self.name = name
        self.category = category
        self.location = location
        self.tips: List[str] = []
        self.check_in_count = 0

    def increment_check_in(self) -> None:
        self.check_in_count += 1

    def add_tip(self, tip: str) -> None:
        self.tips.append(tip)

class CheckIn:
    def __init__(self, check_in_id: str, user_id: str, venue_id: str, message: str):
        self.check_in_id = check_in_id
        self.user_id = user_id
        self.venue_id = venue_id
        self.timestamp_ms = int(time.time() * 1000)
        self.message = message

class Badge:
    def __init__(self, badge_id: str, name: str, description: str):
        self.badge_id = badge_id
        self.name = name
        self.description = description

class BadgeEngine:
    @staticmethod
    def evaluate_badges(user_history: List[CheckIn], all_venues: List[Venue]) -> List[Badge]:
        unlocked = []
        if not user_history:
            return unlocked

        venue_map = {v.venue_id: v for v in all_venues}

        # Rule 1: Adventurer (First check-in)
        if len(user_history) >= 1:
            unlocked.append(Badge("adventurer", "Adventurer", "First check-in completed!"))

        # Rule 2: Local Hero (10 check-ins at exact same venue)
        venue_counts = {}
        for c in user_history:
            venue_counts[c.venue_id] = venue_counts.get(c.venue_id, 0) + 1
        
        has_local_hero = any(count >= 10 for count in venue_counts.values())
        if has_local_hero:
            unlocked.append(Badge("local_hero", "Local Hero", "Checked in 10 times at the same venue!"))

        # Rule 3: Explorer (5 distinct categories)
        categories = set()
        for c in user_history:
            v = venue_map.get(c.venue_id)
            if v:
                categories.add(v.category)
        if len(categories) >= 5:
            unlocked.append(Badge("explorer", "Explorer", "Explored venues in 5 unique categories!"))

        return unlocked

class CheckInService:
    def __init__(self):
        self.venues: Dict[str, Venue] = {}
        self.user_history_map: Dict[str, List[CheckIn]] = {}
        self.venue_history_map: Dict[str, List[CheckIn]] = {}
        self.user_unlocked_badges: Dict[str, Set[str]] = {}
        self.sixty_days_ms = 60 * 24 * 3600 * 1000

    def add_venue(self, venue: Venue) -> None:
        self.venues[venue.venue_id] = venue

    def check_in(self, user_id: str, venue_id: str, message: str) -> None:
        venue = self.venues.get(venue_id)
        if not venue:
            raise ValueError("Venue does not exist!")

        venue.increment_check_in()
        check_in_id = str(uuid.uuid4())
        check_in = CheckIn(check_in_id, user_id, venue_id, message)

        if user_id not in self.user_history_map:
            self.user_history_map[user_id] = []
        self.user_history_map[user_id].append(check_in)

        if venue_id not in self.venue_history_map:
            self.venue_history_map[venue_id] = []
        self.venue_history_map[venue_id].append(check_in)

        # Award badges
        all_badges = BadgeEngine.evaluate_badges(
            self.user_history_map[user_id],
            list(self.venues.values())
        )
        if user_id not in self.user_unlocked_badges:
            self.user_unlocked_badges[user_id] = set()
        
        for b in all_badges:
            self.user_unlocked_badges[user_id].add(b.badge_id)

    def resolve_mayor(self, venue_id: str) -> str:
        history = self.venue_history_map.get(venue_id, [])
        if not history:
            return "NO MAYOR"

        cutoff = int(time.time() * 1000) - self.sixty_days_ms
        user_counts = {}

        for c in history:
            if c.timestamp_ms >= cutoff:
                user_counts[c.user_id] = user_counts.get(c.user_id, 0) + 1

        mayor = "NO MAYOR"
        max_count = 0
        for user_id, count in user_counts.items():
            if count > max_count:
                max_count = count
                mayor = user_id

        return mayor

    def search_venues(self, center: Point, radius_km: float) -> List[Venue]:
        results = []
        for venue in self.venues.values():
            distance = self._calculate_distance(center, venue.location)
            if distance <= radius_km:
                results.append((venue, distance))
        results.sort(key=lambda x: x[1])
        return [item[0] for item in results]

    def _calculate_distance(self, p1: Point, p2: Point) -> float:
        R = 6371.0 # Earth radius in km
        lat_dist = math.radians(p2.lat - p1.lat)
        lng_dist = math.radians(p2.lng - p1.lng)
        a = (math.sin(lat_dist / 2.0) ** 2 +
             math.cos(math.radians(p1.lat)) * math.cos(math.radians(p2.lat)) *
             (math.sin(lng_dist / 2.0) ** 2))
        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
        return R * c

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON FOURSQUARE CHECK-IN DEMO ===")
    service = CheckInService()
    
    v1 = Venue("venue-1", "Coffee Shop", "Food & Drink", Point(40.7128, -74.0060))
    v2 = Venue("venue-2", "Gym", "Fitness", Point(40.7130, -74.0070))
    service.add_venue(v1)
    service.add_venue(v2)
    
    print("User check-in at Coffee Shop...")
    service.check_in("user-123", "venue-1", "Enjoying my latte")
    
    print("Searching venues within 1km...")
    nearby = service.search_venues(Point(40.7129, -74.0065), 1.0)
    for v in nearby:
        print(f"Found venue: {v.name} | Category: {v.category}")
        
    print(f"Mayor of venue-1: {service.resolve_mayor('venue-1')}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "79-foursquare-checkin",
  quickCard: {
    kind: "lld",
    entities: [
      "Point",
      "Venue",
      "CheckIn",
      "Badge",
      "BadgeEngine",
      "CheckInService",
    ],
    patterns: [
      { pattern: "Stateless Rule Engine", where: "`BadgeEngine.evaluateBadges` keeps Adventurer, Local Hero and Explorer as separate pure rules over a user's history." },
      { pattern: "Idempotent Award Set", where: "`checkIn` re-runs the rules each time and only a set `add` returning true unlocks a badge." },
      { pattern: "Single Responsibility", where: "Check-in storage, Haversine distance, badge rules and mayor tracking stay in separate pieces." },
    ],
    keyIdea: "Index every `CheckIn` twice, by user for badges and by venue for the mayor. The mayor is a windowed mode computed at query time against `now - 60 days`, so the window slides with no cleanup job.",
    hazard: "Re-running badge rules after every check-in could award a badge twice. Awards go through a per-user concurrent set and only an `add` returning true unlocks. Python and TypeScript have no locks.",
    extensions: [
      "Replace the linear Haversine scan with a geohash or quadtree index, then run Haversine only on nearby cells.",
      "Add a new badge as one more rule in `BadgeEngine` without touching `CheckInService`.",
      "Throttle repeat check-ins at one venue using each `CheckIn` timestamp so nobody farms the mayor tally.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a Night Owl badge for five check-ins after midnight. What do you touch?",
        answer: "Only BadgeEngine.evaluateBadges. Add one more block that scans the user's history and returns a new Badge when the rule holds. CheckInService.checkIn already loops over whatever the engine returns and unlocks only ids that userUnlockedBadges.add accepts, so it does not change. The cost is that the engine is one growing static method. Past a handful of rules, turn each block into a small rule object in a list, so a new badge never edits an old rule.",
        level: "senior",
      },
      {
        question: "A user's tenth check-in at one cafe arrives on two threads. Can Local Hero be missed or announced twice?",
        answer: "Neither. Each thread adds its CheckIn to userHistory before it calls BadgeEngine.evaluateBadges, so whichever thread adds last evaluates a list that already holds both. A miss is not possible. Both threads may compute Local Hero as earned, but userUnlockedBadges is a concurrent set and only the thread whose add returns true announces it. The small gap is Venue.checkInCount, which is bumped before the history writes, so it can briefly run ahead of the list.",
        level: "senior",
      },
      {
        question: "The diagram says appends are O(1). What does check-in really cost for a very busy venue?",
        answer: "Each history is a CopyOnWriteArrayList, and every add copies the whole array. A venue with a million check-ins pays that copy on each new one, and a heavy user pays it on userHistory. checkIn also rebuilds a venue map from all venues and rescans the user's full history for badges. Swap venueHistory for a ConcurrentLinkedQueue or per venue daily buckets, and keep per user counters so badges stop rescanning. Snapshot iteration safety is then handled by the buckets.",
        level: "staff",
      },
      {
        question: "How do you test that a check-in 61 days old stops counting toward the mayor?",
        answer: "Today it cannot be done cleanly. CheckIn sets timestampMs from System.currentTimeMillis in its constructor, and resolveMayor reads the same clock for its cutoff. Add a constructor overload on CheckIn that accepts a timestamp, and give CheckInService an injected clock. Then seed one user with a check-in at day 61 and another with one at day 59, fix now, and assert the second user is mayor. Also test the exact 60 day boundary, which is kept because the filter uses greater than or equal.",
        level: "senior",
      },
      {
        question: "A user taps check-in ten times in a minute to farm Local Hero and the mayor title. How do you stop it?",
        answer: "checkIn has no throttle, so every tap becomes a CheckIn in both histories. Keep a map from user and venue to the last accepted timestamp in CheckInService, updated with ConcurrentHashMap.compute so the check and the update are one atomic step. Reject a check-in inside the cooldown before incrementCheckIn runs. The cost is one more map to size. Without the atomic compute, two rapid taps could both read an old timestamp and both pass.",
        level: "senior",
      },
      {
        question: "Two users tie for mayor. What does resolveMayor return, and how would you make it fair and cheap?",
        answer: "It returns whichever tied entry the HashMap iteration reaches first, which is arbitrary and can differ between runs. Define a rule, for example the user who reached the top count earliest, and implement it as a comparator that adds the latest qualifying timestamp as a second key. For cost, resolveMayor filters the whole venue history on each call. Keep per venue daily counts per user and sum the last 60 buckets. The price is a nightly cleanup of old buckets.",
        level: "staff",
      },
      {
        question: "searchVenues is a linear scan. How do you index it, and what is the edge case?",
        answer: "searchVenues walks every Venue and also recomputes calculateDistance inside the sort comparator. Add a grid or geohash index on Venue.location, look up the center cell and its eight neighbours, and run Haversine only on those candidates. The edge case is a radius larger than the cell size or a center near a cell border, which would miss venues, so choose the cell size at least as big as the radius. Compute each distance once and sort on the stored value.",
        level: "staff",
      },
    ],
  },
  title: "Foursquare Check-In System",
  order: 79,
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
              <li><strong>Haversine Geo-Radius Search</strong>: Filters registered venues within exact kilometer bounds and returns lists sorted by distance.</li>
              <li><strong>Check-in & State Tracking</strong>: Records historical check-in sessions decorated with messages, incrementing venue popularity markers.</li>
              <li><strong>Multi-Rule Badge Engine</strong>: Auto-unlocks milestone honors (Adventurer, Explorer, and Local Hero) based on check-in quantities and category counts.</li>
              <li><strong>60-day Mayor Leaderboards</strong>: Compares user check-ins over a sliding sixty-day interval to dynamically crown mayors per venue.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Real-time Friendship Maps</strong>: Excludes location sharing between user contacts.</li>
              <li><strong>Physical Geo-Indexes (Geohash/Quadtree)</strong>: Employs exact distance math directly over the candidate list to emphasize LLD and mathematical geometry.</li>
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
          <p>The service records check-ins into per-user and per-venue histories, runs Haversine search over venues, and delegates badge rules to a stateless engine. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Foursquare Check-In System  ·  UML Class Diagram
================================================================================================================

             ┌─────────────────────────────────────────────────────────┐
             │                     CheckInService                      │
             ├─────────────────────────────────────────────────────────┤
             │ - venues: Map<String, Venue>                            │
             │ - userHistory: Map<String, List<CheckIn>>               │
             │ - venueHistory: Map<String, List<CheckIn>>              │
             │ - userUnlockedBadges: Map<String, Set<String>>          │
             │ - SIXTY_DAYS_MS: long                                   │
             ├─────────────────────────────────────────────────────────┤
             │ + checkIn(user, venue, msg)                             │
             │ + searchVenues(center, radiusKm)  «AHA Haversine sort»  │
             │ + resolveMayor(venueId)  «AHA sliding window»           │
             │ - calculateDistance(p1, p2)                             │
             └────────────────────────────┬────────────────────────────┘
                                          │
                     ┌────────────────────┴─────────────────────┬──────────────────────────────────────┬─────────────────────────────────────────────────┐
                     │ places                                   │ events                               │ rewards                                         │ rule engine
                     ▼                                          ▼                                      ▼                                                 ▼
  ┌────────────────────────────────────┐    ┌───────────────────────────────────────┐    ┌──────────────────────────┐    ┌──────────────────────────────────────────────────────────────┐
  │               Venue                │    │                CheckIn                │    │          Badge           │    │                           «static»                           │
  ├────────────────────────────────────┤    ├───────────────────────────────────────┤    ├──────────────────────────┤    │                         BadgeEngine                          │
  │ - venueId, name, category: String  │    │ - checkInId, userId, venueId: String  │    │ - badgeId, name: String  │    ├──────────────────────────────────────────────────────────────┤
  │ - location: Point                  │    │ - timestampMs: long                   │    │ - description: String    │    │ + evaluateBadges(history, venues)  «AHA rules over history»  │
  │ - tips: List<String>               │    │ - message: String                     │    └──────────────────────────┘    └──────────────────────────────────────────────────────────────┘
  │ - checkInCount: int                │    └───────────────────────────────────────┘
  └──────────────────┬─────────────────┘
                     │ located at
                     │
                     ▼
            ┌────────────────┐
            │     Point      │
            ├────────────────┤
            │ - lat: double  │
            │ - lng: double  │
            └────────────────┘

  CheckIn indexed TWICE: userHistory (badges) + venueHistory (mayor)   ·   search = Haversine great-circle distance

  AHA: lat/lng are angles on a sphere -> use HAVERSINE (not Euclidean); filter by radius then sort by the same
  distance. Mayor = windowed mode: filter history newer than now-60d, tally per user, take max --
  the window SLIDES because the cutoff is computed at query time. Badges are PURE rules re-run over history, awarded
  via a set so re-evaluation is idempotent (no double awards).

  Legend:   ──▶ association    «static» stateless rule engine    sliding window = cutoff at query time
`} />
          <ul>
            <li><strong>CheckInService</strong>: Owns venues and the dual histories that power mayor computation and badge evaluation.</li>
            <li><strong>BadgeEngine</strong>: A stateless rule evaluator that derives unlocked badges from a user's check-in history.</li>
            <li><strong>CheckIn</strong>: The event record indexed twice, by user and by venue, so both leaderboards and histories stay O(1) to append.</li>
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
            <li><strong>Stateless Rule Engine</strong>: <code>BadgeEngine</code> holds the Explorer, Local Hero and Adventurer rules as separate blocks of one pure function. They are not Specification objects, so adding a rule means adding a block there.</li>
            <li><strong>Idempotent Award Set</strong>: <code>checkIn()</code> calls the badge engine directly after recording and awards only ids not already in the user's set. There is no Observer or event bus, and the mayor is computed on demand at query time.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples check-in lifecycle storage, badge evaluation, geo-distance calculations, and mayor tracking.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Haversine Search, Sliding-Window Mayor & Rule Badges",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three independent computations sit behind a check-in: finding nearby venues, crowning a mayor over a moving window, and awarding badges from history.</p>
          <h3>Distance On A Sphere</h3>
          <p>Latitude and longitude are angles on a sphere, so plain Euclidean distance is wrong, especially as longitude lines converge near the poles. The Haversine formula computes great-circle distance correctly, and the aha moment for search is to filter by that distance and then sort the survivors by it, so the nearest venue leads the list.</p>
          <h3>Mayor As A Windowed Mode</h3>
          <p>The mayor is whoever checked in most over the last sixty days, so old visits must stop counting. Rather than mutate stored data, the query filters the venue's history to events newer than a cutoff, tallies check-ins per user, and returns the user with the maximum. Because the cutoff is computed at query time, the window slides automatically with no background cleanup.</p>
          <h3>Badges As Pure Rules Over History</h3>
          <p>Badge logic is kept entirely separate from check-in recording. On each check-in the engine re-evaluates the user's full history against a set of rules (a first visit, ten visits to one venue, and five distinct categories) and returns everything currently earned. The service then awards only ids not already granted, using a set to make the award idempotent, so re-evaluating never double awards.</p>
          <ol>
            <li>Filter venues by Haversine distance, then sort by that distance.</li>
            <li>For the mayor, keep check-ins newer than the sliding cutoff.</li>
            <li>Tally per user and pick the maximum.</li>
            <li>Re-run badge rules over history and award only new ids.</li>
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
          <h3>Check-ins, Badge Triggers, and Mayor Tracking</h3>
          <ol>
            <li><strong>Location Check-In Recording</strong>:
              <ol type="a">
                <li>Register the user check-in event, updating the check-in counters.</li>
                <li>Store the event in the historical indexes for both the user and the venue.</li>
              </ol>
            </li>
            <li><strong>Badge Evaluation and Rewards</strong>:
              <ol type="a">
                <li>Load the user's check-in history.</li>
                <li>Evaluate the unlock conditions (e.g. check for at least 1 check-in, 10 check-ins at a single venue, or check-ins across 5 different categories).</li>
                <li>Award any newly unlocked badges.</li>
              </ol>
            </li>
            <li><strong>Sliding-Window Mayor Calculation</strong>:
              <ol type="a">
                <li>Set the cutoff timestamp to 60 days in the past: <code>{"cutoff = now - 60 days"}</code>.</li>
                <li>Filter the venue's check-in history, keeping only events newer than the cutoff.</li>
                <li>Group by user ID, count the occurrences, and crown the user with the highest count as the mayor.</li>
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
            Many users can check in at once, so the shared maps, histories and counters must stay consistent without one global lock.
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: The Java service keeps venues, histories and unlocked badges in <code>ConcurrentHashMap</code> instances. Each history is a <code>CopyOnWriteArrayList</code>, so badge and mayor scans iterate a stable snapshot while new check-ins append.</li>
            <li><strong>Synchronized Counter</strong>: <code>Venue.incrementCheckIn()</code> and its getter are <code>synchronized</code>, so the popularity count never loses an update.</li>
            <li><strong>Idempotent Awards</strong>: Each user's unlocked badges live in a concurrent set, and only the thread whose <code>add</code> returns true announces the badge, so two racing check-ins cannot award it twice.</li>
            <li><strong>Known Limitation</strong>: The TypeScript blueprint relies on the single-threaded event loop and the Python blueprint has no lock, so both would need a mutex around <code>checkIn()</code> in a threaded host. Mayor ties are also broken by iteration order in Java and by first seen in the other two.</li>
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
          <p>Production reference implementations demonstrating distance math, 60-day window rollups, and rule-based badge awards in Java, TypeScript, and Python.</p>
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
          <p>A check-in system blends geo search, windowed leaderboards, and rule engines, so it connects to other location and social designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/78-geofencing-lib" className="content-internal-link">Geofencing Library</Link> provides the zone containment behind venue entry.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/60-property-rental-airbnb" className="content-internal-link">Property Rental</Link> shares Haversine geo search and ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/70-follower-system" className="content-internal-link">Follower System</Link> shares social counters and leaderboards.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the natural step if badge rules become pluggable objects.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> would let badge awards react to check-in events if they were decoupled from the service.</li>
          </ul>
        </div>
      ),
    },
  ],
};
