import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Ride Pooling Logic";
export const summary = "Design the core matching and routing logic for a ride-pooling system covering finding compatible rides, computing optimal multi-stop routes, and calculating per-rider fare splits.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Route Overlap Algorithms";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum StopType { PICKUP, DROPOFF }

class Location {
    final double x;
    final double y;

    public Location(double x, double y) {
        this.x = x;
        this.y = y;
    }

    public double distanceTo(Location other) {
        return Math.sqrt(Math.pow(this.x - other.x, 2) + Math.pow(this.y - other.y, 2));
    }
}

class Stop {
    private final StopType type;
    private final String riderId;
    private final Location location;

    public Stop(StopType type, String riderId, Location location) {
        this.type = type;
        this.riderId = riderId;
        this.location = location;
    }

    public StopType getType() { return type; }
    public String getRiderId() { return riderId; }
    public Location getLocation() { return location; }
}

class RideRequest {
    private final String riderId;
    private final Location pickup;
    private final Location dropoff;
    private final double maxDetourFactor; // e.g., 1.5 means max distance is 1.5 * direct distance

    public RideRequest(String riderId, Location pickup, Location dropoff, double maxDetourFactor) {
        this.riderId = riderId;
        this.pickup = pickup;
        this.dropoff = dropoff;
        this.maxDetourFactor = maxDetourFactor;
    }

    public String getRiderId() { return riderId; }
    public Location getPickup() { return pickup; }
    public Location getDropoff() { return dropoff; }
    public double getMaxDetourFactor() { return maxDetourFactor; }

    public double getDirectDistance() {
        return pickup.distanceTo(dropoff);
    }
}

// Strategy Pattern for Fare Splitting
interface FareSplittingStrategy {
    Map<String, Double> calculateFareSplits(PooledRoute route, double baseRatePerKm);
}

class SegmentBasedFareSplitStrategy implements FareSplittingStrategy {
    @Override
    public Map<String, Double> calculateFareSplits(PooledRoute route, double baseRatePerKm) {
        List<Stop> stops = route.getStops();
        Map<String, Double> finalFares = new LinkedHashMap<>();
        if (stops.size() < 2) return finalFares;

        Set<String> activeRiders = new LinkedHashSet<>();
        Location currentPos = stops.get(0).getLocation();

        for (int i = 0; i < stops.size(); i++) {
            Stop stop = stops.get(i);
            
            if (i > 0) {
                Location nextPos = stop.getLocation();
                double segmentDist = currentPos.distanceTo(nextPos);
                double segmentCost = segmentDist * baseRatePerKm;

                if (!activeRiders.isEmpty()) {
                    double splitCost = segmentCost / activeRiders.size();
                    for (String rider : activeRiders) {
                        finalFares.put(rider, finalFares.getOrDefault(rider, 0.0) + splitCost);
                    }
                }
                currentPos = nextPos;
            }

            if (stop.getRiderId().equals("DRIVER")) continue; // the driver never pays a share
            if (stop.getType() == StopType.PICKUP) {
                activeRiders.add(stop.getRiderId());
            } else {
                activeRiders.remove(stop.getRiderId());
            }
        }
        return finalFares;
    }
}

class PooledRoute {
    private final String driverId;
    private final int capacity;
    private final List<Stop> stops = new ArrayList<>();
    private final Map<String, RideRequest> riderRequests = new LinkedHashMap<>();

    public PooledRoute(String driverId, int capacity, Location startLocation) {
        this.driverId = driverId;
        this.capacity = capacity;
        // Seed driver start location stop
        this.stops.add(new Stop(StopType.PICKUP, "DRIVER", startLocation));
    }

    public String getDriverId() { return driverId; }
    public int getCapacity() { return capacity; }
    public List<Stop> getStops() { return stops; }

    public double calculateTotalDistance() {
        return getRouteDistance(stops);
    }

    public boolean tryInsertRider(RideRequest req) {
        int bestPickupIdx = -1;
        int bestDropoffIdx = -1;
        double minDistance = Double.MAX_VALUE;

        // Iterate over all insertion points
        for (int i = 1; i <= stops.size(); i++) {
            for (int j = i; j <= stops.size(); j++) {
                List<Stop> testStops = new ArrayList<>(stops);
                testStops.add(i, new Stop(StopType.PICKUP, req.getRiderId(), req.getPickup()));
                testStops.add(j + 1, new Stop(StopType.DROPOFF, req.getRiderId(), req.getDropoff()));

                if (isValidRoute(testStops, req)) {
                    double dist = getRouteDistance(testStops);
                    if (dist < minDistance) {
                        minDistance = dist;
                        bestPickupIdx = i;
                        bestDropoffIdx = j;
                    }
                }
            }
        }

        if (bestPickupIdx != -1) {
            stops.add(bestPickupIdx, new Stop(StopType.PICKUP, req.getRiderId(), req.getPickup()));
            stops.add(bestDropoffIdx + 1, new Stop(StopType.DROPOFF, req.getRiderId(), req.getDropoff()));
            riderRequests.put(req.getRiderId(), req);
            return true;
        }
        return false;
    }

    // Drops both stops of a rider. Removing stops can only shorten the others' trips, so no detour limit is broken.
    public boolean cancelRider(String riderId) {
        if (riderRequests.remove(riderId) == null) return false;
        stops.removeIf(stop -> stop.getRiderId().equals(riderId));
        return true;
    }

    private boolean isValidRoute(List<Stop> routeStops, RideRequest newReq) {
        int currentRiders = 0;
        // Verify capacity is never violated
        for (Stop stop : routeStops) {
            if (stop.getType() == StopType.PICKUP && !stop.getRiderId().equals("DRIVER")) {
                currentRiders++;
            } else if (stop.getType() == StopType.DROPOFF) {
                currentRiders--;
            }
            if (currentRiders > capacity) return false;
        }

        // Verify detour constraint for all riders including the new one
        Map<String, Double> actualDistances = calculateTravelDistances(routeStops);
        
        // 1. Check existing riders
        for (Map.Entry<String, RideRequest> entry : riderRequests.entrySet()) {
            double actual = actualDistances.getOrDefault(entry.getKey(), 0.0);
            double limit = entry.getValue().getDirectDistance() * entry.getValue().getMaxDetourFactor();
            if (actual > limit) return false;
        }

        // 2. Check the candidate rider
        double candidateActual = actualDistances.getOrDefault(newReq.getRiderId(), 0.0);
        double candidateLimit = newReq.getDirectDistance() * newReq.getMaxDetourFactor();
        return candidateActual <= candidateLimit;
    }

    private Map<String, Double> calculateTravelDistances(List<Stop> routeStops) {
        Map<String, Double> distanceMap = new HashMap<>();
        Map<String, Double> startAccumulated = new HashMap<>();
        
        double currentTotal = 0.0;
        Location prev = routeStops.get(0).getLocation();

        for (Stop stop : routeStops) {
            currentTotal += prev.distanceTo(stop.getLocation());
            prev = stop.getLocation();

            if (stop.getType() == StopType.PICKUP && !stop.getRiderId().equals("DRIVER")) {
                startAccumulated.put(stop.getRiderId(), currentTotal);
            } else if (stop.getType() == StopType.DROPOFF) {
                double pickupTotal = startAccumulated.getOrDefault(stop.getRiderId(), 0.0);
                distanceMap.put(stop.getRiderId(), currentTotal - pickupTotal);
            }
        }
        return distanceMap;
    }

    private double getRouteDistance(List<Stop> routeStops) {
        if (routeStops.size() < 2) return 0.0;
        double distance = 0.0;
        for (int i = 0; i < routeStops.size() - 1; i++) {
            distance += routeStops.get(i).getLocation().distanceTo(routeStops.get(i + 1).getLocation());
        }
        return distance;
    }
}

class RideMatchingManager {
    private final List<PooledRoute> activeRoutes = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public void addRoute(PooledRoute route) {
        activeRoutes.add(route);
    }

    public boolean matchRider(RideRequest request) {
        lock.lock();
        try {
            for (PooledRoute route : activeRoutes) {
                if (route.tryInsertRider(request)) {
                    System.out.println("Matched Rider " + request.getRiderId() + " to Driver " + route.getDriverId());
                    return true;
                }
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public boolean cancelRider(String riderId) {
        lock.lock();
        try {
            for (PooledRoute route : activeRoutes) {
                if (route.cancelRider(riderId)) return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public List<PooledRoute> getActiveRoutes() {
        return activeRoutes;
    }
}

// Complete Simulation
public class Main {
    public static void main(String[] args) {
        RideMatchingManager manager = new RideMatchingManager();

        // 1. Create a route representing a driver from origin (0, 0)
        PooledRoute route = new PooledRoute("D-101", 3, new Location(0.0, 0.0));
        manager.addRoute(route);

        // 2. Submit concurrent or sequential ride requests
        System.out.println("--- Submitting ride request 1 (R-1) ---");
        RideRequest req1 = new RideRequest("R-1", new Location(1.0, 1.0), new Location(5.0, 5.0), 1.5);
        boolean success1 = manager.matchRider(req1);
        System.out.println("Match success: " + success1);

        System.out.println("\\n--- Submitting ride request 2 (R-2) with close overlap ---");
        RideRequest req2 = new RideRequest("R-2", new Location(2.0, 1.5), new Location(4.5, 4.0), 1.4);
        boolean success2 = manager.matchRider(req2);
        System.out.println("Match success: " + success2);

        // 3. Compute final segment splits
        System.out.println("\\n--- Calculating Fair splits for overlapping segments ---");
        FareSplittingStrategy splitStrategy = new SegmentBasedFareSplitStrategy();
        Map<String, Double> splits = splitStrategy.calculateFareSplits(route, 2.5); // $2.5 per unit distance
        for (Map.Entry<String, Double> entry : splits.entrySet()) {
            System.out.println("Rider " + entry.getKey() + " Fare: $" + String.format("%.2f", entry.getValue()));
        }

        // 4. Cancel a rider: both of their stops leave the route.
        System.out.println("\\n--- Cancelling rider R-2 ---");
        System.out.println("Cancel R-2: " + (manager.cancelRider("R-2") ? "CANCELLED" : "NOT FOUND") + ", stops left: " + route.getStops().size());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum StopType {
  PICKUP = "PICKUP",
  DROPOFF = "DROPOFF"
}

export class Location {
  constructor(
    public readonly x: number,
    public readonly y: number
  ) {}

  public distanceTo(other: Location): number {
    return Math.sqrt(Math.pow(this.x - other.x, 2) + Math.pow(this.y - other.y, 2));
  }
}

export class Stop {
  constructor(
    public readonly type: StopType,
    public readonly riderId: string,
    public readonly location: Location
  ) {}
}

export class RideRequest {
  constructor(
    public readonly riderId: string,
    public readonly pickup: Location,
    public readonly dropoff: Location,
    public readonly maxDetourFactor: number
  ) {}

  public getDirectDistance(): number {
    return this.pickup.distanceTo(this.dropoff);
  }
}

export interface FareSplittingStrategy {
  calculateFareSplits(route: PooledRoute, baseRatePerKm: number): Map<string, number>;
}

export class SegmentBasedFareSplitStrategy implements FareSplittingStrategy {
  calculateFareSplits(route: PooledRoute, baseRatePerKm: number): Map<string, number> {
    const stops = route.getStops();
    const finalFares = new Map<string, number>();
    if (stops.length < 2) return finalFares;

    const activeRiders = new Set<string>();
    let currentPos = stops[0].location;

    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];

      if (i > 0) {
        const nextPos = stop.location;
        const segmentDist = currentPos.distanceTo(nextPos);
        const segmentCost = segmentDist * baseRatePerKm;

        if (activeRiders.size > 0) {
          const splitCost = segmentCost / activeRiders.size;
          activeRiders.forEach(rider => {
            finalFares.set(rider, (finalFares.get(rider) || 0) + splitCost);
          });
        }
        currentPos = nextPos;
      }

      if (stop.riderId === "DRIVER") continue; // the driver never pays a share
      if (stop.type === StopType.PICKUP) {
        activeRiders.add(stop.riderId);
      } else {
        activeRiders.delete(stop.riderId);
      }
    }

    return finalFares;
  }
}

export class PooledRoute {
  private readonly stops: Stop[] = [];
  private readonly riderRequests = new Map<string, RideRequest>();

  constructor(
    public readonly driverId: string,
    public readonly capacity: number,
    startLocation: Location
  ) {
    this.stops.push(new Stop(StopType.PICKUP, "DRIVER", startLocation));
  }

  public getStops(): Stop[] {
    return this.stops;
  }

  public calculateTotalDistance(): number {
    return this.getRouteDistance(this.stops);
  }

  public tryInsertRider(req: RideRequest): boolean {
    let bestPickupIdx = -1;
    let bestDropoffIdx = -1;
    let minDistance = Infinity;

    for (let i = 1; i <= this.stops.length; i++) {
      for (let j = i; j <= this.stops.length; j++) {
        const testStops = [...this.stops];
        testStops.splice(i, 0, new Stop(StopType.PICKUP, req.riderId, req.pickup));
        testStops.splice(j + 1, 0, new Stop(StopType.DROPOFF, req.riderId, req.dropoff));

        if (this.isValidRoute(testStops, req)) {
          const dist = this.getRouteDistance(testStops);
          if (dist < minDistance) {
            minDistance = dist;
            bestPickupIdx = i;
            bestDropoffIdx = j;
          }
        }
      }
    }

    if (bestPickupIdx !== -1) {
      this.stops.splice(bestPickupIdx, 0, new Stop(StopType.PICKUP, req.riderId, req.pickup));
      this.stops.splice(bestDropoffIdx + 1, 0, new Stop(StopType.DROPOFF, req.riderId, req.dropoff));
      this.riderRequests.set(req.riderId, req);
      return true;
    }
    return false;
  }

  // Drops both stops of a rider. Removing stops can only shorten the others' trips, so no detour limit is broken.
  public cancelRider(riderId: string): boolean {
    if (!this.riderRequests.delete(riderId)) return false;
    for (let i = this.stops.length - 1; i >= 0; i--) {
      if (this.stops[i].riderId === riderId) this.stops.splice(i, 1);
    }
    return true;
  }

  private isValidRoute(routeStops: Stop[], newReq: RideRequest): boolean {
    let currentRiders = 0;
    for (const stop of routeStops) {
      if (stop.type === StopType.PICKUP && stop.riderId !== "DRIVER") {
        currentRiders++;
      } else if (stop.type === StopType.DROPOFF) {
        currentRiders--;
      }
      if (currentRiders > this.capacity) return false;
    }

    const actualDistances = this.calculateTravelDistances(routeStops);

    for (const [riderId, req] of this.riderRequests.entries()) {
      const actual = actualDistances.get(riderId) || 0;
      const limit = req.getDirectDistance() * req.maxDetourFactor;
      if (actual > limit) return false;
    }

    const candidateActual = actualDistances.get(newReq.riderId) || 0;
    const candidateLimit = newReq.getDirectDistance() * newReq.maxDetourFactor;
    return candidateActual <= candidateLimit;
  }

  private calculateTravelDistances(routeStops: Stop[]): Map<string, number> {
    const distanceMap = new Map<string, number>();
    const startAccumulated = new Map<string, number>();

    let currentTotal = 0;
    let prev = routeStops[0].location;

    for (const stop of routeStops) {
      currentTotal += prev.distanceTo(stop.location);
      prev = stop.location;

      if (stop.type === StopType.PICKUP && stop.riderId !== "DRIVER") {
        startAccumulated.set(stop.riderId, currentTotal);
      } else if (stop.type === StopType.DROPOFF) {
        const pickupTotal = startAccumulated.get(stop.riderId) || 0;
        distanceMap.set(stop.riderId, currentTotal - pickupTotal);
      }
    }

    return distanceMap;
  }

  private getRouteDistance(routeStops: Stop[]): number {
    if (routeStops.length < 2) return 0;
    let distance = 0;
    for (let i = 0; i < routeStops.length - 1; i++) {
      distance += routeStops[i].location.distanceTo(routeStops[i + 1].location);
    }
    return distance;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  // Driver D-101 starting at origin (0, 0) with capacity 3.
  const route = new PooledRoute("D-101", 3, new Location(0.0, 0.0));

  console.log("--- Submitting ride request 1 (R-1) ---");
  const req1 = new RideRequest("R-1", new Location(1.0, 1.0), new Location(5.0, 5.0), 1.5);
  const success1 = route.tryInsertRider(req1);
  console.log("Match success: " + success1);

  console.log("\\n--- Submitting ride request 2 (R-2) with close overlap ---");
  const req2 = new RideRequest("R-2", new Location(2.0, 1.5), new Location(4.5, 4.0), 1.4);
  const success2 = route.tryInsertRider(req2);
  console.log("Match success: " + success2);

  console.log("\\n--- Calculating fare splits for overlapping segments ---");
  const splitStrategy = new SegmentBasedFareSplitStrategy();
  const splits = splitStrategy.calculateFareSplits(route, 2.5); // $2.5 per unit distance
  splits.forEach((fare, riderId) => {
    console.log("Rider " + riderId + " Fare: $" + fare.toFixed(2));
  });

  console.log("\\n--- Cancelling rider R-2 ---");
  console.log("Cancel R-2: " + (route.cancelRider("R-2") ? "CANCELLED" : "NOT FOUND") + ", stops left: " + route.getStops().length);
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import threading
from enum import Enum
from typing import Dict, List, Set, Optional

class StopType(Enum):
    PICKUP = 1
    DROPOFF = 2

class Location:
    def __init__(self, x: float, y: float):
        self.x = x
        self.y = y

    def distance_to(self, other: 'Location') -> float:
        return math.sqrt((self.x - other.x) ** 2 + (self.y - other.y) ** 2)

class Stop:
    def __init__(self, stop_type: StopType, rider_id: str, location: Location):
        self.type = stop_type
        self.rider_id = rider_id
        self.location = location

class RideRequest:
    def __init__(self, rider_id: str, pickup: Location, dropoff: Location, max_detour_factor: float):
        self.rider_id = rider_id
        self.pickup = pickup
        self.dropoff = dropoff
        self.max_detour_factor = max_detour_factor

    def get_direct_distance(self) -> float:
        return self.pickup.distance_to(self.dropoff)

class FareSplittingStrategy:
    def calculate_fare_splits(self, route: 'PooledRoute', base_rate_per_km: float) -> Dict[str, float]:
        pass

class SegmentBasedFareSplitStrategy(FareSplittingStrategy):
    def calculate_fare_splits(self, route: 'PooledRoute', base_rate_per_km: float) -> Dict[str, float]:
        stops = route.get_stops()
        final_fares = {}
        if len(stops) < 2:
            return final_fares

        active_riders = {}  # dict used as an insertion-ordered set for deterministic output
        current_pos = stops[0].location

        for i, stop in enumerate(stops):
            if i > 0:
                next_pos = stop.location
                segment_dist = current_pos.distance_to(next_pos)
                segment_cost = segment_dist * base_rate_per_km

                if active_riders:
                    split_cost = segment_cost / len(active_riders)
                    for rider in active_riders:
                        final_fares[rider] = final_fares.get(rider, 0.0) + split_cost
                current_pos = next_pos

            if stop.rider_id == "DRIVER":
                continue  # the driver never pays a share
            if stop.type == StopType.PICKUP:
                active_riders[stop.rider_id] = True
            else:
                active_riders.pop(stop.rider_id, None)

        return final_fares

class PooledRoute:
    def __init__(self, driver_id: str, capacity: int, start_location: Location):
        self.driver_id = driver_id
        self.capacity = capacity
        self.stops = [Stop(StopType.PICKUP, "DRIVER", start_location)]
        self.rider_requests: Dict[str, RideRequest] = {}
        self._lock = threading.Lock()

    def get_stops(self) -> List[Stop]:
        with self._lock:
            return list(self.stops)

    def calculate_total_distance(self) -> float:
        with self._lock:
            return self._get_route_distance(self.stops)

    def try_insert_rider(self, req: RideRequest) -> bool:
        with self._lock:
            best_pickup_idx = -1
            best_dropoff_idx = -1
            min_distance = float('inf')

            for i in range(1, len(self.stops) + 1):
                for j in range(i, len(self.stops) + 1):
                    test_stops = list(self.stops)
                    test_stops.insert(i, Stop(StopType.PICKUP, req.rider_id, req.pickup))
                    test_stops.insert(j + 1, Stop(StopType.DROPOFF, req.rider_id, req.dropoff))

                    if self._is_valid_route(test_stops, req):
                        dist = self._get_route_distance(test_stops)
                        if dist < min_distance:
                            min_distance = dist
                            best_pickup_idx = i
                            best_dropoff_idx = j

            if best_pickup_idx != -1:
                self.stops.insert(best_pickup_idx, Stop(StopType.PICKUP, req.rider_id, req.pickup))
                self.stops.insert(best_dropoff_idx + 1, Stop(StopType.DROPOFF, req.rider_id, req.dropoff))
                self.rider_requests[req.rider_id] = req
                return True
            return False

    def cancel_rider(self, rider_id: str) -> bool:
        # Drops both stops of a rider. Removing stops can only shorten the others' trips, so no detour limit is broken.
        with self._lock:
            if self.rider_requests.pop(rider_id, None) is None:
                return False
            self.stops = [stop for stop in self.stops if stop.rider_id != rider_id]
            return True

    def _is_valid_route(self, route_stops: List[Stop], new_req: RideRequest) -> bool:
        current_riders = 0
        for stop in route_stops:
            if stop.type == StopType.PICKUP and stop.rider_id != "DRIVER":
                current_riders += 1
            elif stop.type == StopType.DROPOFF:
                current_riders -= 1
            if current_riders > self.capacity:
                return False

        actual_distances = self._calculate_travel_distances(route_stops)

        for rider_id, req in self.rider_requests.items():
            actual = actual_distances.get(rider_id, 0.0)
            limit = req.get_direct_distance() * req.max_detour_factor
            if actual > limit:
                return False

        candidate_actual = actual_distances.get(new_req.rider_id, 0.0)
        candidate_limit = new_req.get_direct_distance() * new_req.max_detour_factor
        return candidate_actual <= candidate_limit

    def _calculate_travel_distances(self, route_stops: List[Stop]) -> Dict[str, float]:
        distance_map = {}
        start_accumulated = {}

        current_total = 0.0
        prev = route_stops[0].location

        for stop in route_stops:
            current_total += prev.distance_to(stop.location)
            prev = stop.location

            if stop.type == StopType.PICKUP and stop.rider_id != "DRIVER":
                start_accumulated[stop.rider_id] = current_total
            elif stop.type == StopType.DROPOFF:
                pickup_total = start_accumulated.get(stop.rider_id, 0.0)
                distance_map[stop.rider_id] = current_total - pickup_total

        return distance_map

    def _get_route_distance(self, route_stops: List[Stop]) -> float:
        if len(route_stops) < 2:
            return 0.0
        distance = 0.0
        for i in range(len(route_stops) - 1):
            distance += route_stops[i].location.distance_to(route_stops[i+1].location)
        return distance

class RideMatchingManager:
    def __init__(self):
        self.active_routes = []
        self._lock = threading.Lock()

    def add_route(self, route: PooledRoute):
        with self._lock:
            self.active_routes.append(route)

    def match_rider(self, request: RideRequest) -> bool:
        with self._lock:
            for route in self.active_routes:
                if route.try_insert_rider(request):
                    print(f"Matched Rider {request.rider_id} to Driver {route.driver_id}")
                    return True
            return False

    def cancel_rider(self, rider_id: str) -> bool:
        with self._lock:
            return any(route.cancel_rider(rider_id) for route in self.active_routes)

    def get_active_routes(self) -> List[PooledRoute]:
        with self._lock:
            return list(self.active_routes)
if __name__ == "__main__":
    manager = RideMatchingManager()

    # 1. Create a route representing a driver from origin (0, 0)
    route = PooledRoute("D-101", 3, Location(0.0, 0.0))
    manager.add_route(route)

    # 2. Submit concurrent or sequential ride requests
    print("--- Submitting ride request 1 (R-1) ---")
    req1 = RideRequest("R-1", Location(1.0, 1.0), Location(5.0, 5.0), 1.5)
    success1 = manager.match_rider(req1)
    print(f"Match success: {success1}")

    print("\\n--- Submitting ride request 2 (R-2) with close overlap ---")
    req2 = RideRequest("R-2", Location(2.0, 1.5), Location(4.5, 4.0), 1.4)
    success2 = manager.match_rider(req2)
    print(f"Match success: {success2}")

    # 3. Compute final segment splits
    print("\\n--- Calculating Fair splits for overlapping segments ---")
    split_strategy = SegmentBasedFareSplitStrategy()
    splits = split_strategy.calculate_fare_splits(route, 2.5) # $2.5 per unit distance
    for rider_id, fare in splits.items():
        print(f"Rider {rider_id} Fare: \${fare:.2f}")

    # 4. Cancel a rider: both of their stops leave the route.
    print("\\n--- Cancelling rider R-2 ---")
    cancelled = manager.cancel_rider("R-2")
    print(f"Cancel R-2: {'CANCELLED' if cancelled else 'NOT FOUND'}, stops left: {len(route.get_stops())}")
`;

export const content: ProblemContent = {
  slug: "41-ride-pooling-logic",
  quickCard: {
    kind: "lld",
    entities: [
      "RideMatchingManager",
      "PooledRoute",
      "Stop",
      "RideRequest",
      "Location",
      "FareSplittingStrategy",
      "SegmentBasedFareSplitStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`FareSplittingStrategy` isolates segment-based proration from routing, so other split rules drop in." },
      { pattern: "Single Responsibility", where: "`RideRequest` holds rider limits, `Stop` holds location state and `PooledRoute` coordinates insertions." },
    ],
    keyIdea: "`tryInsertRider()` tries every pickup index and every later dropoff index, keeps only orderings that pass the capacity and per-rider detour checks, and commits the shortest total distance. Fares split per leg among riders on board.",
    hazard: "Two riders racing for the last seat. `matchRider()` holds a `ReentrantLock` across the whole search and commit. Each candidate is tested on a copy, `testStops`, so only the final commit mutates `stops`.",
    extensions: [
      "Compare the best insertion across all `activeRoutes` instead of taking the first route that accepts.",
      "Replace brute-force position pairs with a cheapest-insertion heuristic for long routes.",
      "Add a distance-proportional `FareSplittingStrategy` and compare each rider's fare.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does tryInsertRider build a testStops copy for every candidate?",
        answer: "A candidate ordering may break capacity or a detour limit, and the real stops list must not hold a half valid route. So each pickup and dropoff pair is inserted into a fresh ArrayList, validated by isValidRoute, and only the best pair by distance is committed to stops. The cost is a copy and a full validation for each of the roughly n squared pairs, so one insertion costs about n cubed. That is fine for a car with a few riders.",
        level: "senior",
      },
      {
        question: "The loops use j starting at i and add the dropoff at j + 1. How does this keep the order valid?",
        answer: "The pickup goes in at index i first, then the dropoff goes in at j + 1, which is at least i + 1. So the dropoff always lands after its own pickup, and both can be at adjacent positions. Starting i at 1 keeps the driver's start stop first. Existing stops keep their relative order, so earlier riders are never reordered. That is why the search is a restricted greedy insertion and not a full re optimization of the route.",
        level: "senior",
      },
      {
        question: "Two requests arrive at once for the last seat. How does the code prevent a double booking?",
        answer: "RideMatchingManager.matchRider holds one ReentrantLock across the scan over activeRoutes and the commit inside tryInsertRider. The second request therefore sees the first rider's stops and fails the capacity test in isValidRoute. The gap is that PooledRoute has no lock of its own and getStops returns the live list. Any code that calls tryInsertRider directly, or that reads stops for fare splitting while a match runs, is not protected.",
        level: "senior",
      },
      {
        question: "One global lock serializes every match in the city. How do you scale it?",
        answer: "Partition routes by region, and keep one lock and one route list per region, so matchRider only locks the region of the pickup. Inside a region, locking each PooledRoute while testing it also works, because a request only mutates one route at a time. The risk is a rider near a region border who is matched in two places, so the claim of the rider id must be a single atomic step. Also the first accepting route wins, so routes need a cheap distance prefilter.",
        level: "staff",
      },
      {
        question: "Matchmaking takes the first route that accepts. How do you pick the best route instead?",
        answer: "In matchRider, call a new method on PooledRoute that returns the best insertion cost without committing, such as a quote with the pair of indexes. Collect quotes from all routes, then commit on the cheapest route. Under the same lock nothing changes between quote and commit, so no re validation is needed. If you move to per route locks, you must re run isValidRoute at commit time. The cost is scanning every route for every rider.",
        level: "staff",
      },
      {
        question: "What does SegmentBasedFareSplitStrategy charge, and what does it ignore?",
        answer: "It walks the stops, takes each leg distance times baseRatePerKm, and splits that leg equally among the riders on board in activeRiders. Riders pay only for legs where they were in the car. The first leg from the driver's start to the first pickup has nobody on board, so it is charged to nobody, which is the driver's empty distance. A rider sharing every leg alone pays the full direct price. A distance weighted strategy would be a new FareSplittingStrategy.",
        level: "senior",
      },
      {
        question: "How would you test the detour limit and capacity paths with exact numbers?",
        answer: "Use points on a straight line so Location.distanceTo is easy to compute by hand. Build a PooledRoute with capacity 1 and insert two overlapping riders, then assert the second tryInsertRider returns false and stops is unchanged. For detour, give a rider maxDetourFactor of 1.0 and an existing rider whose path must bend, and assert the match is refused. Fare tests compare splits against hand computed leg costs, and the total must equal the route distance after the empty first leg.",
        level: "senior",
      },
      {
        question: "A rider cancels after matching, or the route runs live. What does cancelRider cover and what breaks?",
        answer: "PooledRoute.cancelRider deletes both Stop objects and the entry in riderRequests, and RideMatchingManager.cancelRider calls it under the manager lock. Removing stops only shortens other riders' trips, so detour limits still hold with no re check. It cannot tell a rider already on board, and a route in progress needs a cursor for the stops already served, otherwise tryInsertRider could insert a pickup behind the car. I would add a current index and start the loops there.",
        level: "staff",
      },
    ],
  },
  title: "Ride Pooling Logic",
  order: 41,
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
              <li><strong>Detour-Aware Path Matching</strong>: Find compatible rides for new requests by evaluating detour impacts on existing riders.</li>
              <li><strong>Pickup-Before-Dropoff Constraints</strong>: Enforce logical ordering, ensuring a rider's pickup always happens before their dropoff.</li>
              <li><strong>Optimal Stop Insertion</strong>: Enumerate stop list insertion combinations to select paths that minimize total detour distance.</li>
              <li><strong>Segment-Based Fare Splitting</strong>: Calculate individual fare cuts by prorating distance segments across co-riders using the <em>Strategy Pattern</em>.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-World Map Engines (OSM/Google Maps)</strong>: Excludes live traffic updates, turn-by-turn navigation data and OpenStreetMap integrations. The code uses simplified 2D Cartesian coordinates instead.</li>
              <li><strong>No Passenger Driver Churn Predictors</strong>: Does not predict driver cancellations or rider churn patterns.</li>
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
          <p>The matching manager holds active pooled routes and tries to slot each new request into one. A pooled route owns an ordered list of stops and the rider requests it serves, validates capacity and detour limits on candidate insertions, and delegates fare math to a splitting strategy. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Ride Pooling Logic  ·  UML Class Diagram
========================================================================================================

  ┌────────────────────────────────────┐
  │        RideMatchingManager         │
  ├────────────────────────────────────┤
  │ - activeRoutes: List<PooledRoute>  │
  │ - lock: ReentrantLock              │
  ├────────────────────────────────────┤
  │ + addRoute(route): void            │
  │ + matchRider(request): boolean     │
  └──────────────────┬─────────────────┘
                     │ matches into
                     ▼
  ┌──────────────────────────────────────────────────────────┐
  │                       PooledRoute                        │
  ├──────────────────────────────────────────────────────────┤
  │ - driverId: String                                       │
  │ - capacity: int                                          │
  │ - stops: List<Stop>                                      │
  │ - riderRequests: Map<String, RideRequest>                │
  ├──────────────────────────────────────────────────────────┤
  │ + tryInsertRider(req): boolean  «AHA optimal insertion»  │
  │ + cancelRider(riderId): boolean                          │
  │ - isValidRoute(stops, req): boolean  «capacity+detour»   │
  │ - calculateTravelDistances(stops)                        │
  └─────────────────────────────┬────────────────────────────┘
                                │
              ┌─────────────────┴───────────────────┬───────────────────────────────────────────┐
              │ ordered stops                       │ serves                                    │ splits-via
              ▼                                     ▼                                           ▼
  ┌───────────────────────┐        ┌────────────────────────────────┐        ┌─────────────────────────────────────┐
  │         Stop          │        │          RideRequest           │        │             «interface»             │
  ├───────────────────────┤        ├────────────────────────────────┤        │        FareSplittingStrategy        │
  │ - type: StopType      │        │ - riderId: String              │        ├─────────────────────────────────────┤
  │ - riderId: String     │        │ - pickup, dropoff: Location    │        │ + calculateFareSplits(route, rate)  │
  │ - location: Location  │        │ - maxDetourFactor: double      │        └──────────────────△──────────────────┘
  └───────────────────────┘        ├────────────────────────────────┤                           ┊
                                   │ + getDirectDistance(): double  │                           ┊
                                   └────────────────────────────────┘                           ┊
                                                                                                ┊
                 ┌──────────────────────────────┐                                               ┊
                 │           «value»            │                                               ┊
                 │           Location           │                                               ┊
                 ├──────────────────────────────┤                                               ┊
                 │ - x, y: double               │                                    implements ┊
                 ├──────────────────────────────┤                                               ┊
                 │ + distanceTo(other): double  │                                               ┊
                 └──────────────────────────────┘                                               ┊
                                                                                                ┊
  ·· Stop and RideRequest both reference Location (2D Cartesian distanceTo)                     ┊
                                                                                                ┊
                                                                                                ┊
                                                                                                ┊
                                                                         ┌──────────────────────┴──────────────────────┐
                                                                         │        SegmentBasedFareSplitStrategy        │
                                                                         ├─────────────────────────────────────────────┤
                                                                         │ + calculateFareSplits(..)  «per-leg split»  │
                                                                         └─────────────────────────────────────────────┘

  AHA: insertion enumerates pickup<dropoff positions, keeping only those that pass BOTH
  capacity and per-rider detour limits, then picks the min-total-distance arrangement.

  Legend:   ◆── owns    ──▶ matches/serves/splits    △── implements interface
`} />
          <ul>
            <li><strong>Ordered stop list</strong>: <code>PooledRoute</code> keeps pickups and dropoffs as an insertable sequence, the core structure the matcher mutates.</li>
            <li><strong>Constraint carriers</strong>: <code>RideRequest</code> brings its own <code>maxDetourFactor</code>, so each rider polices its own acceptable detour.</li>
            <li><strong>Swappable fare math</strong>: <code>FareSplittingStrategy</code> isolates segment-based proration from routing.</li>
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
          <p>The design uses one real pattern and one guiding principle, and the code implements both.</p>
          <ul>
            <li><strong>Strategy Pattern (Fare Splits)</strong>:
              <code>FareSplittingStrategy</code> is an interface with one implementation today, <code>SegmentBasedFareSplitStrategy</code>. A different pricing rule, such as a distance-proportional split, would be a new class that does not touch the routing code.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>RideRequest</code> holds rider limits, <code>Stop</code> holds a location and a rider, and <code>PooledRoute</code> coordinates path insertions.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Optimal Stop Insertion & Segment Fare Splitting",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Pooling turns into two concrete algorithms: where to insert a new rider&rsquo;s pickup and dropoff into an existing route, and how to divide the fare fairly when riders overlap for only part of the trip.</p>
          <h3>Insertion Under Two Hard Constraints</h3>
          <p>Adding a rider means choosing an index for their pickup and a later index for their dropoff. The algorithm enumerates every valid pair of positions where pickup comes before dropoff, and for each candidate it checks two things. First, capacity: walking the stop list and incrementing on pickups and decrementing on dropoffs must never exceed the vehicle&rsquo;s seats. Second, detour: the actual in-car distance for every rider, new and existing, must stay within their direct distance times their personal detour factor. Among all candidates that pass both checks, it keeps the one that minimizes total route distance.</p>
          <ol>
            <li>Try inserting the pickup at each position and the dropoff at each later position.</li>
            <li>Reject any arrangement that breaches capacity at any point.</li>
            <li>Reject any arrangement that pushes any rider past their detour limit.</li>
            <li>Commit the surviving arrangement with the shortest total distance.</li>
          </ol>
          <h3>Fair Splitting By Occupancy</h3>
          <p>The aha moment is that a fair split is computed per segment, not per trip. Sweeping the stops in order, each leg between consecutive stops has a known cost and a known set of riders currently on board. That leg&rsquo;s cost is divided equally among exactly those riders. A rider traveling alone on a leg pays its full cost, while a rider sharing a leg pays a fraction. The driver seed stop is skipped so the driver never counts as a payer. Summing each rider&rsquo;s share across the legs they occupied yields a split that precisely rewards overlap, which is the whole economic point of pooling.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Rider Insertion Workflow</h3>
          <ol>
            <li>Rider submits a pooling request: <code>matchRider(request)</code> tries each active route in order and calls <code>tryInsertRider(request)</code> on it.</li>
            <li>Enumerate all possible insertion indices where the pickup precedes the dropoff.</li>
            <li>For each permutation, run a simulated insertion:
              <ol type="a">
                <li>Check capacity: verify that passenger count at any stop does not exceed capacity bounds.</li>
                <li>Calculate detours: check if the new route exceeds the detour limits of any existing passengers.</li>
              </ol>
            </li>
            <li>Select the permutation that yields the shortest total detour distance.</li>
            <li>If a valid configuration is found, commit the stop updates. Otherwise the route rejects the request and the manager tries the next route, returning false if none accepts.</li>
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
            Several riders can ask for a match at the same time, so the blueprints protect the routes in these ways.
          </p>
          <ul>
            <li><strong>Isolated simulation</strong>: Each candidate insertion is built on a copy of the stop list, so a rejected candidate never touches the real route.</li>
            <li><strong>One lock around matching</strong>: In Java, <code>matchRider()</code> holds a <code>ReentrantLock</code> for the whole search and commit, so two requests cannot both claim the last seat. The Python manager uses a <code>threading.Lock</code> the same way, and each Python route also has its own lock. The TypeScript blueprint has no lock because a single event loop runs each synchronous call to completion.</li>
          </ul>
          <p>Known limitations: the Java <code>PooledRoute</code> has no lock of its own, and <code>getStops()</code> returns the live list, so fare calculation or a direct <code>tryInsertRider()</code> call outside the manager is not protected. The manager scans routes one after another and takes the first that accepts, so it is not a global optimum.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating optimal detour stop insertion and segment fare splitting in Java, TypeScript, and Python.</p>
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
          <p>Ride pooling is a geospatial matching and routing problem with pluggable fare math, so it connects to other matching, geo, and fintech designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/23-cab-sharing" className="content-internal-link">Cab Sharing</Link> is the closest sibling, matching riders to drivers under contention.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/22-food-delivery" className="content-internal-link">Food Delivery</Link> shares the location-based dispatch and routing domain.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> shares the fair-split accounting math across participants.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the fare-splitting algorithm.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates request, stop, route, and matching concerns.</li>
          </ul>
        </div>
      ),
    },
  ],
};
