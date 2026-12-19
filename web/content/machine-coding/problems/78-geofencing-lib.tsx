import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Geofencing Library";
export const summary = "Design a geofencing library supporting polygon zone creation, point-in-polygon containment tests, entry/exit event generation, and efficient spatial indexing for large numbers of zones.";
export const category = "Geo";
export const difficulty = 3;
export const keyFocus = "Point-in-Polygon Tests";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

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

class BoundingBox {
    private final double minLat;
    private final double maxLat;
    private final double minLng;
    private final double maxLng;

    public BoundingBox(List<Point> polygon) {
        double minLa = Double.MAX_VALUE;
        double maxLa = -Double.MAX_VALUE;
        double minLn = Double.MAX_VALUE;
        double maxLn = -Double.MAX_VALUE;

        for (Point p : polygon) {
            if (p.getLat() < minLa) minLa = p.getLat();
            if (p.getLat() > maxLa) maxLa = p.getLat();
            if (p.getLng() < minLn) minLn = p.getLng();
            if (p.getLng() > maxLn) maxLn = p.getLng();
        }
        this.minLat = minLa;
        this.maxLat = maxLa;
        this.minLng = minLn;
        this.maxLng = maxLn;
    }

    public boolean contains(Point p) {
        return p.getLat() >= minLat && p.getLat() <= maxLat &&
               p.getLng() >= minLng && p.getLng() <= maxLng;
    }
}

class GeoZone {
    private final String zoneId;
    private final String name;
    private final List<Point> polygon;
    private final BoundingBox boundingBox;

    public GeoZone(String zoneId, String name, List<Point> polygon) {
        this.zoneId = zoneId;
        this.name = name;
        this.polygon = new ArrayList<>(polygon);
        this.boundingBox = new BoundingBox(polygon);
    }

    public String getZoneId() { return zoneId; }
    public String getName() { return name; }
    public List<Point> getPolygon() { return polygon; }
    public BoundingBox getBoundingBox() { return boundingBox; }
}

class PointInPolygonTester {
    public static boolean contains(Point point, GeoZone zone) {
        List<Point> poly = zone.getPolygon();
        int n = poly.size();
        if (n < 3) return false;

        boolean inside = false;
        double px = point.getLng();
        double py = point.getLat();

        for (int i = 0, j = n - 1; i < n; j = i++) {
            Point vi = poly.get(i);
            Point vj = poly.get(j);

            double vix = vi.getLng();
            double viy = vi.getLat();
            double vjx = vj.getLng();
            double vjy = vj.getLat();

            // Ray-Casting Point-in-Polygon validation
            boolean intersect = ((viy > py) != (vjy > py))
                && (px < (vjx - vix) * (py - viy) / (vjy - viy) + vix);
            
            if (intersect) {
                inside = !inside;
            }
        }
        return inside;
    }
}

class SpatialIndex {
    private final List<GeoZone> zones = new ArrayList<>();

    public synchronized void addZone(GeoZone zone) {
        zones.add(zone);
    }

    public synchronized void removeZone(String zoneId) {
        zones.removeIf(z -> z.getZoneId().equals(zoneId));
    }

    // Bounding Box Pre-Filter narrows candidates from N to O(K)
    public synchronized List<GeoZone> getCandidates(Point point) {
        List<GeoZone> candidates = new ArrayList<>();
        for (GeoZone zone : zones) {
            if (zone.getBoundingBox().contains(point)) {
                candidates.add(zone);
            }
        }
        return candidates;
    }
}

enum EventType {
    ENTER, EXIT
}

class GeofenceEvent {
    private final String userId;
    private final String zoneId;
    private final EventType type;
    private final long timestampMs;

    public GeofenceEvent(String userId, String zoneId, EventType type) {
        this.userId = userId;
        this.zoneId = zoneId;
        this.type = type;
        this.timestampMs = System.currentTimeMillis();
    }

    public String getUserId() { return userId; }
    public String getZoneId() { return zoneId; }
    public EventType getType() { return type; }
    public long getTimestampMs() { return timestampMs; }
}

class GeofenceMonitor {
    private final SpatialIndex spatialIndex;
    private final ConcurrentHashMap<String, Set<String>> userActiveZonesMap = new ConcurrentHashMap<>();

    public GeofenceMonitor(SpatialIndex spatialIndex) {
        this.spatialIndex = spatialIndex;
    }

    public synchronized List<GeofenceEvent> updateLocation(String userId, Point point) {
        List<GeofenceEvent> events = new ArrayList<>();

        // 1. Fast bounding-box pre-filtering
        List<GeoZone> candidates = spatialIndex.getCandidates(point);

        // 2. Ray-casting point-in-polygon containment check
        Set<String> newActiveZones = new HashSet<>();
        for (GeoZone candidate : candidates) {
            if (PointInPolygonTester.contains(point, candidate)) {
                newActiveZones.add(candidate.getZoneId());
            }
        }

        // 3. Diff old vs new zones to track transitions
        Set<String> previousActiveZones = userActiveZonesMap.getOrDefault(userId, Collections.emptySet());

        // Emit ENTER
        for (String zoneId : newActiveZones) {
            if (!previousActiveZones.contains(zoneId)) {
                events.add(new GeofenceEvent(userId, zoneId, EventType.ENTER));
            }
        }

        // Emit EXIT
        for (String zoneId : previousActiveZones) {
            if (!newActiveZones.contains(zoneId)) {
                events.add(new GeofenceEvent(userId, zoneId, EventType.EXIT));
            }
        }

        // Update local session register
        if (newActiveZones.isEmpty()) {
            userActiveZonesMap.remove(userId);
        } else {
            userActiveZonesMap.put(userId, newActiveZones);
        }

        return events;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA GEOFENCING LIBRARY SIMULATION ===");
        SpatialIndex index = new SpatialIndex();

        List<Point> polygon = Arrays.asList(
            new Point(10.0, 10.0),
            new Point(10.0, 20.0),
            new Point(20.0, 20.0),
            new Point(20.0, 10.0)
        );
        GeoZone zone = new GeoZone("zone-1", "HQ", polygon);
        index.addZone(zone);

        GeofenceMonitor monitor = new GeofenceMonitor(index);

        System.out.println("User is outside zone. Updating location to (5, 5)...");
        List<GeofenceEvent> events = monitor.updateLocation("user-1", new Point(5.0, 5.0));
        System.out.println("Events: " + events.size());

        System.out.println("User moves inside zone. Updating location to (15, 15)...");
        events = monitor.updateLocation("user-1", new Point(15.0, 15.0));
        for (GeofenceEvent e : events) {
            System.out.println("Event: " + e.getType() + " zone: " + e.getZoneId());
        }

        System.out.println("User moves outside zone again. Updating location to (25, 25)...");
        events = monitor.updateLocation("user-1", new Point(25.0, 25.0));
        for (GeofenceEvent e : events) {
            System.out.println("Event: " + e.getType() + " zone: " + e.getZoneId());
        }
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface Point {
  lat: number;
  lng: number;
}

export class BoundingBox {
  public minLat: number;
  public maxLat: number;
  public minLng: number;
  public maxLng: number;

  constructor(polygon: Point[]) {
    let minLa = Infinity;
    let maxLa = -Infinity;
    let minLn = Infinity;
    let maxLn = -Infinity;

    for (const p of polygon) {
      if (p.lat < minLa) minLa = p.lat;
      if (p.lat > maxLa) maxLa = p.lat;
      if (p.lng < minLn) minLn = p.lng;
      if (p.lng > maxLn) maxLn = p.lng;
    }
    this.minLat = minLa;
    this.maxLat = maxLa;
    this.minLng = minLn;
    this.maxLng = maxLn;
  }

  public contains(p: Point): boolean {
    return p.lat >= this.minLat && p.lat <= this.maxLat &&
           p.lng >= this.minLng && p.lng <= this.maxLng;
  }
}

export class GeoZone {
  public zoneId: string;
  public name: string;
  public polygon: Point[];
  public boundingBox: BoundingBox;

  constructor(zoneId: string, name: string, polygon: Point[]) {
    this.zoneId = zoneId;
    this.name = name;
    this.polygon = [...polygon];
    this.boundingBox = new BoundingBox(polygon);
  }
}

export class PointInPolygonTester {
  public static contains(point: Point, zone: GeoZone): boolean {
    const poly = zone.polygon;
    const n = poly.length;
    if (n < 3) return false;

    let inside = false;
    const px = point.lng;
    const py = point.lat;

    for (let i = 0, j = n - 1; i < n; j = i++) {
      const vi = poly[i];
      const vj = poly[j];

      const vix = vi.lng;
      const viy = vi.lat;
      const vjx = vj.lng;
      const vjy = vj.lat;

      const intersect = ((viy > py) !== (vjy > py))
        && (px < (vjx - vix) * (py - viy) / (vjy - viy) + vix);

      if (intersect) {
        inside = !inside;
      }
    }
    return inside;
  }
}

export class SpatialIndex {
  private zones: GeoZone[] = [];

  public addZone(zone: GeoZone): void {
    this.zones.push(zone);
  }

  public removeZone(zoneId: string): void {
    this.zones = this.zones.filter(z => z.zoneId !== zoneId);
  }

  public getCandidates(point: Point): GeoZone[] {
    return this.zones.filter(z => z.boundingBox.contains(point));
  }
}

export enum EventType {
  ENTER = "ENTER",
  EXIT = "EXIT"
}

export interface GeofenceEvent {
  userId: string;
  zoneId: string;
  type: EventType;
  timestampMs: number;
}

export class GeofenceMonitor {
  private userActiveZonesMap = new Map<string, Set<string>>();

  constructor(private spatialIndex: SpatialIndex) {}

  public updateLocation(userId: string, point: Point): GeofenceEvent[] {
    const events: GeofenceEvent[] = [];
    const candidates = this.spatialIndex.getCandidates(point);

    const newActiveZones = new Set<string>();
    for (const candidate of candidates) {
      if (PointInPolygonTester.contains(point, candidate)) {
        newActiveZones.add(candidate.zoneId);
      }
    }

    const previousActiveZones = this.userActiveZonesMap.get(userId) || new Set<string>();

    for (const zoneId of newActiveZones) {
      if (!previousActiveZones.has(zoneId)) {
        events.push({
          userId,
          zoneId,
          type: EventType.ENTER,
          timestampMs: Date.now()
        });
      }
    }

    for (const zoneId of previousActiveZones) {
      if (!newActiveZones.has(zoneId)) {
        events.push({
          userId,
          zoneId,
          type: EventType.EXIT,
          timestampMs: Date.now()
        });
      }
    }

    if (newActiveZones.size === 0) {
      this.userActiveZonesMap.delete(userId);
    } else {
      this.userActiveZonesMap.set(userId, newActiveZones);
    }

    return events;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS GEOFENCING DEMO ===");
  const index = new SpatialIndex();

  const polygon = [
    { lat: 10, lng: 10 },
    { lat: 10, lng: 20 },
    { lat: 20, lng: 20 },
    { lat: 20, lng: 10 }
  ];
  const zone = new GeoZone("zone-1", "HQ", polygon);
  index.addZone(zone);

  const monitor = new GeofenceMonitor(index);

  console.log("Updating to (5, 5)...");
  let events = monitor.updateLocation("user-1", { lat: 5, lng: 5 });
  console.log(\`Events: \${events.length}\`);

  console.log("Updating to (15, 15)...");
  events = monitor.updateLocation("user-1", { lat: 15, lng: 15 });
  for (const e of events) {
    console.log(\`Event: \${e.type} zone: \${e.zoneId}\`);
  }

  console.log("Updating to (25, 25)...");
  events = monitor.updateLocation("user-1", { lat: 25, lng: 25 });
  for (const e of events) {
    console.log(\`Event: \${e.type} zone: \${e.zoneId}\`);
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
from enum import Enum
from typing import List, Set, Dict, Optional

import threading

class Point:
    def __init__(self, lat: float, lng: float):
        self.lat = lat
        self.lng = lng

class BoundingBox:
    def __init__(self, polygon: List[Point]):
        min_la = float("inf")
        max_la = float("-inf")
        min_ln = float("inf")
        max_ln = float("-inf")

        for p in polygon:
            if p.lat < min_la:
                min_la = p.lat
            if p.lat > max_la:
                max_la = p.lat
            if p.lng < min_ln:
                min_ln = p.lng
            if p.lng > max_ln:
                max_ln = p.lng

        self.min_lat = min_la
        self.max_lat = max_la
        self.min_lng = min_ln
        self.max_lng = max_ln

    def contains(self, p: Point) -> bool:
        return self.min_lat <= p.lat <= self.max_lat and self.min_lng <= p.lng <= self.max_lng

class GeoZone:
    def __init__(self, zone_id: str, name: str, polygon: List[Point]):
        self.zone_id = zone_id
        self.name = name
        self.polygon = list(polygon)
        self.bounding_box = BoundingBox(polygon)

class PointInPolygonTester:
    @staticmethod
    def contains(point: Point, zone: GeoZone) -> bool:
        poly = zone.polygon
        n = len(poly)
        if n < 3:
            return False

        inside = False
        px = point.lng
        py = point.lat

        j = n - 1
        for i in range(n):
            vi = poly[i]
            vj = poly[j]

            vix, viy = vi.lng, vi.lat
            vjx, vjy = vj.lng, vj.lat

            intersect = ((viy > py) != (vjy > py)) and (
                px < (vjx - vix) * (py - viy) / (vjy - viy) + vix
            )
            if intersect:
                inside = not inside
            j = i

        return inside

class SpatialIndex:
    def __init__(self):
        self.zones: List[GeoZone] = []
        self.lock = threading.Lock()

    def add_zone(self, zone: GeoZone) -> None:
        with self.lock:
            self.zones.append(zone)

    def remove_zone(self, zone_id: str) -> None:
        with self.lock:
            self.zones = [z for z in self.zones if z.zone_id != zone_id]

    def get_candidates(self, point: Point) -> List[GeoZone]:
        with self.lock:
            return [z for z in self.zones if z.bounding_box.contains(point)]

class EventType(Enum):
    ENTER = "ENTER"
    EXIT = "EXIT"

class GeofenceEvent:
    def __init__(self, user_id: str, zone_id: str, event_type: EventType):
        self.user_id = user_id
        self.zone_id = zone_id
        self.type = event_type
        self.timestamp_ms = int(time.time() * 1000)

class GeofenceMonitor:
    def __init__(self, spatial_index: SpatialIndex):
        self.spatial_index = spatial_index
        self.user_active_zones_map: Dict[str, Set[str]] = {}
        self.lock = threading.RLock()

    def update_location(self, user_id: str, point: Point) -> List[GeofenceEvent]:
        with self.lock:
            events: List[GeofenceEvent] = []
            candidates = self.spatial_index.get_candidates(point)

            new_active_zones = set()
            for candidate in candidates:
                if PointInPolygonTester.contains(point, candidate):
                    new_active_zones.add(candidate.zone_id)

            previous_active_zones = self.user_active_zones_map.get(user_id, set())

            for zone_id in new_active_zones:
                if zone_id not in previous_active_zones:
                    events.append(GeofenceEvent(user_id, zone_id, EventType.ENTER))

            for zone_id in previous_active_zones:
                if zone_id not in new_active_zones:
                    events.append(GeofenceEvent(user_id, zone_id, EventType.EXIT))

            if not new_active_zones:
                self.user_active_zones_map.pop(user_id, None)
            else:
                self.user_active_zones_map[user_id] = new_active_zones

            return events

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON GEOFENCING DEMO ===")
    index = SpatialIndex()
    
    polygon = [
        Point(10.0, 10.0),
        Point(10.0, 20.0),
        Point(20.0, 20.0),
        Point(20.0, 10.0)
    ]
    zone = GeoZone("zone-1", "HQ", polygon)
    index.add_zone(zone)
    
    monitor = GeofenceMonitor(index)
    
    print("Updating to (5, 5)...")
    events = monitor.update_location("user-1", Point(5.0, 5.0))
    print(f"Events: {len(events)}")
    
    print("Updating to (15, 15)...")
    events = monitor.update_location("user-1", Point(15.0, 15.0))
    for e in events:
        print(f"Event: {e.type.value} zone: {e.zone_id}")
        
    print("Updating to (25, 25)...")
    events = monitor.update_location("user-1", Point(25.0, 25.0))
    for e in events:
        print(f"Event: {e.type.value} zone: {e.zone_id}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "78-geofencing-lib",
  quickCard: {
    kind: "lld",
    entities: [
      "GeofenceMonitor",
      "SpatialIndex",
      "GeoZone",
      "PointInPolygonTester",
      "BoundingBox",
      "Point",
      "GeofenceEvent",
      "EventType",
    ],
    patterns: [
      { pattern: "Two-Phase Filter", where: "`SpatialIndex.getCandidates()` rejects far zones with min and max lat and lng checks before `PointInPolygonTester` runs any polygon math." },
      { pattern: "Set-Difference State Tracking", where: "`GeofenceMonitor` compares each user's previous and current zone sets to emit ENTER and EXIT events." },
      { pattern: "Single Responsibility", where: "Coordinates, bounding boxes, crossing geometry, index lookups and transition state each live in their own class." },
    ],
    keyIdea: "Layer the work. A bounding box rejects most zones for free, ray casting with the even-odd rule decides exact containment for the few candidates, and ENTER and EXIT fall out of a set difference between a user's previous and current zones.",
    hazard: "A zone added mid-query corrupting the index, or two updates for one user producing wrong transitions. Java `SpatialIndex` methods and `updateLocation()` are `synchronized`, and Python locks the same spots.",
    extensions: [
      "Replace the linear zone scan in `getCandidates()` with a grid or R-tree so lookup is sublinear in zone count.",
      "Dwell time: fire ENTER only after a user stays inside a zone for N seconds, which absorbs GPS jitter at the boundary.",
      "Circular zones with a radius via another containment test behind the same `contains()` signature.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "An admin deletes a zone while users are standing inside it. What do those users see?",
        answer: "SpatialIndex.removeZone only edits the zone list and never touches userActiveZonesMap in GeofenceMonitor. On the next updateLocation for each user, getCandidates no longer returns that zone, so newActiveZones lacks it while previousActiveZones still has it. The monitor emits an EXIT event for a zone that was deleted, not left. Adding a zone behaves the same way and sends a surprise ENTER. If that is wrong for the product, give the monitor a removal hook that clears the id from every set, or tag such events.",
        level: "senior",
      },
      {
        question: "How would you test PointInPolygonTester so that boundary bugs show up?",
        answer: "Use plain data and no clock. A square zone gives the demo case, where 5,5 is outside and 15,15 is inside. Then add a concave L shaped GeoZone, with a point inside its bounding box but in the notch, to prove the bounding box is only a filter and ray casting decides. Add a point on an edge and a point level with a vertex, which the half open comparison on viy and vjy handles. Finally replay a path through GeofenceMonitor and assert the exact sequence of ENTER and EXIT events.",
        level: "senior",
      },
      {
        question: "The system holds fifty thousand zones and thousands of users send updates every few seconds. Where does it hurt first?",
        answer: "SpatialIndex.getCandidates scans every zone in a linear loop while holding the index lock, and updateLocation holds the monitor lock around it, so all users queue behind each other. I would replace the list with a grid or R tree and give readers an immutable snapshot, swapped atomically when addZone or removeZone runs, so queries take no lock. The monitor lock can become one per user. The cost is rebuilding the snapshot on each zone change, which is fine because zone edits are rare.",
        level: "staff",
      },
      {
        question: "GPS jitter at a boundary makes a parked user flip between inside and outside. How do you stop the event storm?",
        answer: "GeofenceMonitor only stores a Set of zone ids per user, so it has no memory of when anything happened. I would store a small state per user and zone, including the time of the first reading on the new side, and emit ENTER or EXIT only after a dwell period such as ten seconds, the same idea as a debounce. The clock must be injected so tests can advance it. The cost is delayed events, and a very short visit never fires. A distance buffer around the edge is another option.",
        level: "senior",
      },
      {
        question: "Why does updateLocation return a List of GeofenceEvent instead of calling listeners?",
        answer: "The method is synchronized, so a listener callback would run foreign code while the monitor lock is held. A slow or re entrant listener would block every user, or deadlock if it called back in. Returning the list keeps the lock short and makes tests simple, since you just assert the list. The caller then publishes. The tradeoff is that state is already updated when the method returns, so a caller crash after that loses the events. A queue or outbox fixes it.",
        level: "senior",
      },
      {
        question: "A delivery zone crosses the antimeridian, with vertices at longitude 179 and minus 179. What breaks?",
        answer: "Everything geometric. BoundingBox takes min and max longitude, so it spans almost the whole world, and PointInPolygonTester treats the edge from 179 to minus 179 as a long planar line across the map. A point at longitude 0 can then test as inside. The fix is to shift such a zone into a zero to 360 longitude range together with the incoming points, or to split it into two GeoZone parts that share one zoneId and merge their results in the monitor. The cost is extra handling in the index.",
        level: "staff",
      },
      {
        question: "The monitor must run on many nodes and survive a restart. What happens to userActiveZonesMap?",
        answer: "It lives in one JVM, so a restart empties it. The next updateLocation for a user inside a zone then emits a false ENTER, because the previous set is empty. For many nodes, route each userId to the same node by consistent hashing or a queue key, so one place owns that user's diff and event order. Zones can be replicated to every node. Persist the active set per user, with a write after each change, and accept a possible duplicate event after a crash, so consumers must be idempotent.",
        level: "staff",
      },
    ],
  },
  title: "Geofencing Library",
  order: 78,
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
              <li><strong>Dynamic GeoZone Creation</strong>: Generates multi-vertex polygons complete with spatial bounding box attributes.</li>
              <li><strong>Ray-Casting Containment Validator</strong>: Implements point-in-polygon ray crossing geometry to precisely determine zone boundaries.</li>
              <li><strong>Spatial Index Pre-Filtering</strong>: Optimizes lookup checks from <code>{"O(N)"}</code> to candidate overlaps of <code>{"O(K)"}</code> using pre-computed bounding boxes.</li>
              <li><strong>Stateful ENTER/EXIT Crossings</strong>: Tracks user location changes over time, firing events exactly as state boundaries are crossed.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Physical Map Canvas Rendering</strong>: Excludes front-end maps, visualizing polygons and paths with structured logs.</li>
              <li><strong>H3/S2 Hexagonal Discretization</strong>: Models boundaries with standard polygons to focus on ray-casting mathematics and local spatial index models.</li>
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
          <p>A location update flows through the spatial index for a cheap bounding-box filter, then the ray-casting tester for exact containment, and finally a set diff that emits enter and exit events. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Geofencing Library  ·  UML Class Diagram
================================================================================================================

                         ┌─────────────────────────────────────────────────────────┐
                         │                     GeofenceMonitor                     │
                         ├─────────────────────────────────────────────────────────┤
                         │ - spatialIndex: SpatialIndex                            │
                         │ - userActiveZonesMap: Map<String, Set<String>>          │
                         ├─────────────────────────────────────────────────────────┤
                         │ + updateLocation(userId, point)  «AHA set-diff events»  │
                         └────────────────────────────┬────────────────────────────┘
                                                      │
                          ┌───────────────────────────┴────────────────────────────┬─────────────────────────────────────────────┐
                          │ prefilter zones                                        │ exact test                                  │ emits
                          ▼                                                        ▼                                             ▼
  ┌───────────────────────────────────────────────┐     ┌────────────────────────────────────────────────────┐     ┌───────────────────────────┐
  │                 SpatialIndex                  │     │                      «static»                      │     │       GeofenceEvent       │
  ├───────────────────────────────────────────────┤     │                PointInPolygonTester                │     ├───────────────────────────┤
  │ - zones: List<GeoZone>                        │     ├────────────────────────────────────────────────────┤     │ - userId, zoneId: String  │
  ├───────────────────────────────────────────────┤     │ + contains(point, zone)  «AHA ray cast, even-odd»  │     │ - type: EventType         │
  │ + addZone(z)  removeZone(id)                  │     └────────────────────────────────────────────────────┘     │ - timestampMs: long       │
  │ + getCandidates(point)  «AHA bbox prefilter»  │                                                                └───────────────────────────┘
  └───────────────────────────────────────────────┘
                          ◆ zones[]
                          │
                          ▼
           ┌─────────────────────────────┐
           │           GeoZone           │
           ├─────────────────────────────┤
           │ - zoneId, name: String      │
           │ - polygon: List<Point>      │
           │ - boundingBox: BoundingBox  │
           └─────────────────────────────┘
                          holds bbox + polygon of Point
                ┌─────────┴───────────────────┐
                │                             │
                ▼                             ▼
  ┌───────────────────────────┐      ┌────────────────┐
  │        BoundingBox        │      │     Point      │
  ├───────────────────────────┤      ├────────────────┤
  │ - minLat, maxLat: double  │      │ - lat: double  │
  │ - minLng, maxLng: double  │      │ - lng: double  │
  ├───────────────────────────┤      └────────────────┘
  │ + contains(p)             │
  └───────────────────────────┘

  Pipeline:  point ─bbox O(1)─▶ candidates ─ray cast─▶ containing set ─diff vs prev─▶ ENTER / EXIT events

  AHA: a cheap axis-aligned BBOX rejects most zones before any polygon math (N -> K candidates). Ray casting
  then counts edge crossings: ODD = inside, EVEN = outside (handles concave shapes). ENTER/EXIT fall out of a
  SET DIFFERENCE between the user's previous and current zone sets -- no special-casing of transitions.

  Legend:   ──▶ association/flow    ◆── composition    «static» pure geometry    even-odd rule = containment
`} />
          <ul>
            <li><strong>GeoZone</strong>: Pairs the exact polygon with a precomputed bounding box used as a fast pre-filter.</li>
            <li><strong>SpatialIndex</strong>: Narrows the candidate zones for a point before any expensive geometry runs.</li>
            <li><strong>GeofenceMonitor</strong>: Diffs the previous and current zone sets per user to produce enter and exit events.</li>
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
            <li><strong>Two-Phase Filter (Bounding Box Guard)</strong>: A cheap bounding-box check runs in front of the ray-casting algorithm, so expensive math is skipped for distant polygons. It is a plain pre-filter inside <code>SpatialIndex</code>, not a Proxy object.</li>
            <li><strong>Set-Difference State Tracking</strong>: <code>GeofenceMonitor</code> remembers each user's last zone set and turns changes into ENTER and EXIT events. It returns the events to the caller, so there are no observers or listeners.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates coordinates representation, polygon bounding boxes, crossing geometry, index lookups, and lifecycle state changes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Bounding-Box Prefilter, Ray Casting & Set Diff",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Deciding which zones a moving user is inside, cheaply and correctly, rests on three layered ideas: a coarse filter, an exact geometric test, and a transition diff.</p>
          <h3>Cheap Rejection Before Expensive Geometry</h3>
          <p>Running full point-in-polygon math against every zone would cost O(total vertices) per location update. The aha moment is that most zones can be rejected almost for free using an axis-aligned bounding box: if the point is outside a zone's min and max latitude or longitude, it cannot possibly be inside the polygon. The index checks these rectangles first and narrows thousands of zones down to a handful of real candidates, so the costly test runs only where it might matter.</p>
          <h3>Ray Casting For Exact Containment</h3>
          <p>For each surviving candidate the tester casts a horizontal ray from the point and counts how many polygon edges it crosses. An odd number of crossings means the point is inside, even means outside, which is the classic even-odd rule. This handles concave and oddly shaped zones that a simple distance check cannot, and it runs in time proportional to the polygon's edges.</p>
          <h3>Events From A Set Difference</h3>
          <p>Containment alone is not enough because users want to know when they cross a boundary. The monitor keeps the set of zones a user was last inside and compares it with the freshly computed set. Zones newly present fire an enter event, zones newly absent fire an exit, and unchanged zones stay silent. Modeling transitions as a set difference makes enter and exit fall out naturally with no special casing.</p>
          <ol>
            <li>Reject far zones using bounding-box comparisons.</li>
            <li>Ray cast against each candidate and apply the even-odd rule.</li>
            <li>Build the current set of containing zones.</li>
            <li>Diff against the previous set to emit enter and exit events.</li>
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
          <h3>Ray-Casting Mathematics & Crossing Diffs</h3>
          <ol>
            <li><strong>Fast Candidate Filtering</strong>:
              <ol type="a">
                <li>Receive user location update <code>{"(lat, lng)"}</code>.</li>
                <li>Search the <code>SpatialIndex</code>. For each zone, verify if: <code>{"minLat <= lat <= maxLat"}</code> and <code>{"minLng <= lng <= maxLng"}</code>.</li>
              </ol>
            </li>
            <li><strong>Point-in-Polygon Ray Casting</strong>:
              <ol type="a">
                <li>Cast a horizontal ray to the right from the test point.</li>
                <li>For each polygon edge, check if the ray intersects the segment.</li>
                <li>Tally intersections: if the total number of crossings is odd, the point is inside the polygon, and if even, it is outside.</li>
              </ol>
            </li>
            <li><strong>Zone Transition Eviction</strong>:
              <ol type="a">
                <li>Compare current zones with previous records.</li>
                <li>Generate <code>ENTER</code> alerts for new active overlaps and <code>EXIT</code> alerts for evicted ones.</li>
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
            Zones can be added or removed while device updates are being processed, so both the index and the per-user state need protection.
          </p>
          <ul>
            <li><strong>Thread-Safe Indexing</strong>: In Java every <code>SpatialIndex</code> method is <code>synchronized</code>, so a query never sees a half-modified zone list. Python guards the same methods with a <code>Lock</code>.</li>
            <li><strong>Serialized State Updates</strong>: <code>updateLocation()</code> is <code>synchronized</code> in Java and takes an <code>RLock</code> in Python, so two updates for one user cannot interleave their read of the previous set and write of the new one. The Java map is a <code>ConcurrentHashMap</code>, although the method lock is what makes the diff atomic.</li>
            <li><strong>TypeScript</strong>: The blueprint has no locks because JavaScript runs one update at a time on its event loop, and the update code never awaits.</li>
            <li><strong>Known Limitation</strong>: One lock covers all users, so updates for different users are serialized. A per-user lock or striped lock would remove that bottleneck.</li>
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
          <p>Production reference implementations demonstrating spatial indices, ray-casting point-in-polygon containment tests, and entry/exit monitors in Java, TypeScript, and Python.</p>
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
          <p>A geofencing library is a spatial indexing and geometry problem, so it connects to other location and search designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/79-foursquare-checkin" className="content-internal-link">Foursquare Check-in</Link> builds location features on top of zone containment.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/60-property-rental-airbnb" className="content-internal-link">Property Rental</Link> shares geo search and bounding-box filtering.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/69-user-presence" className="content-internal-link">User Presence</Link> shares per-user state diffing and events.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> is the natural extension if you add circular zones behind the same containment signature.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates indexing, geometry, and event tracking.</li>
          </ul>
        </div>
      ),
    },
  ],
};
