import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "ETA Calculator";
export const summary = "Design an ETA calculation service that computes estimated travel time using a road graph with live traffic weights, supports re-computation on route deviation, and handles multiple transport modes.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Dijkstra with Live Weights";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum TransportMode {
    CAR(1.0),
    BIKE(2.0),      // 2x slower than car base speed
    WALKING(6.0);   // 6x slower than car base speed

    private final double speedFactor;
    TransportMode(double speedFactor) {
        this.speedFactor = speedFactor;
    }
    public double getSpeedFactor() { return speedFactor; }
}

class GeoPoint {
    private final double lat;
    private final double lng;

    public GeoPoint(double lat, double lng) {
        this.lat = lat;
        this.lng = lng;
    }

    public double getLat() { return lat; }
    public double getLng() { return lng; }

    public double distanceTo(GeoPoint other) {
        double R = 6371000.0; // Earth's radius in meters
        double latDist = Math.toRadians(other.lat - this.lat);
        double lngDist = Math.toRadians(other.lng - this.lng);
        double a = Math.sin(latDist / 2) * Math.sin(latDist / 2)
                + Math.cos(Math.toRadians(this.lat)) * Math.cos(Math.toRadians(other.lat))
                * Math.sin(lngDist / 2) * Math.sin(lngDist / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
}

class RoadNode {
    private final String nodeId;
    private final GeoPoint location;

    public RoadNode(String nodeId, GeoPoint location) {
        this.nodeId = nodeId;
        this.location = location;
    }

    public String getNodeId() { return nodeId; }
    public GeoPoint getLocation() { return location; }
}

class RoadEdge {
    private final String edgeId;
    private final String sourceId;
    private final String targetId;
    private final double baseTravelTimeSeconds;
    private final Set<TransportMode> allowedModes;
    private volatile double liveMultiplier = 1.0;

    public RoadEdge(String edgeId, String sourceId, String targetId, double baseTravelTimeSeconds, Set<TransportMode> allowedModes) {
        this.edgeId = edgeId;
        this.sourceId = sourceId;
        this.targetId = targetId;
        this.baseTravelTimeSeconds = baseTravelTimeSeconds;
        this.allowedModes = new HashSet<>(allowedModes);
    }

    public double getWeight(TransportMode mode) {
        if (!allowedModes.contains(mode)) {
            return Double.MAX_VALUE;
        }
        return baseTravelTimeSeconds * liveMultiplier * mode.getSpeedFactor();
    }

    public void setLiveMultiplier(double multiplier) {
        this.liveMultiplier = multiplier;
    }

    public String getEdgeId() { return edgeId; }
    public String getSourceId() { return sourceId; }
    public String getTargetId() { return targetId; }
    public double getBaseTravelTimeSeconds() { return baseTravelTimeSeconds; }
    public double getLiveMultiplier() { return liveMultiplier; }
    public Set<TransportMode> getAllowedModes() { return allowedModes; }
}

class RoadGraph {
    private final ConcurrentHashMap<String, RoadNode> nodes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<RoadEdge>> adjacencyList = new ConcurrentHashMap<>();

    public void addNode(RoadNode node) {
        nodes.put(node.getNodeId(), node);
    }

    public void addEdge(RoadEdge edge) {
        adjacencyList.computeIfAbsent(edge.getSourceId(), k -> new CopyOnWriteArrayList<>()).add(edge);
    }

    public RoadNode getNode(String nodeId) {
        return nodes.get(nodeId);
    }

    public List<RoadEdge> getOutgoingEdges(String nodeId) {
        return adjacencyList.getOrDefault(nodeId, Collections.emptyList());
    }

    public ConcurrentHashMap<String, RoadNode> getNodes() { return nodes; }
}

class Route {
    private final List<String> nodeIds;
    private final double totalTimeSeconds;

    public Route(List<String> nodeIds, double totalTimeSeconds) {
        this.nodeIds = new ArrayList<>(nodeIds);
        this.totalTimeSeconds = totalTimeSeconds;
    }

    public List<String> getNodeIds() { return nodeIds; }
    public double getTotalTimeSeconds() { return totalTimeSeconds; }
}

class ETAEngine {
    private final RoadGraph graph;

    public ETAEngine(RoadGraph graph) {
        this.graph = graph;
    }

    // Dijkstra's Routing Algorithm with Dynamic Weights and Mode Filters
    public Route calculateFastestRoute(String sourceId, String targetId, TransportMode mode) {
        if (graph.getNode(sourceId) == null || graph.getNode(targetId) == null) {
            return null;
        }

        PriorityQueue<NodeState> pq = new PriorityQueue<>(Comparator.comparingDouble(n -> n.timeAccumulated));
        Map<String, Double> minTimes = new HashMap<>();
        Map<String, String> predecessors = new HashMap<>();

        minTimes.put(sourceId, 0.0);
        pq.add(new NodeState(sourceId, 0.0));

        while (!pq.isEmpty()) {
            NodeState current = pq.poll();

            if (current.timeAccumulated > minTimes.getOrDefault(current.nodeId, Double.MAX_VALUE)) {
                continue;
            }

            if (current.nodeId.equals(targetId)) {
                break; // Shortest path discovered
            }

            for (RoadEdge edge : graph.getOutgoingEdges(current.nodeId)) {
                double weight = edge.getWeight(mode);
                if (weight == Double.MAX_VALUE) continue; // Route mode blocked

                double newTime = current.timeAccumulated + weight;
                if (newTime < minTimes.getOrDefault(edge.getTargetId(), Double.MAX_VALUE)) {
                    minTimes.put(edge.getTargetId(), newTime);
                    predecessors.put(edge.getTargetId(), current.nodeId);
                    pq.add(new NodeState(edge.getTargetId(), newTime));
                }
            }
        }

        if (!minTimes.containsKey(targetId)) {
            return null; // Route unreachable
        }

        // Reconstruct shortest time path
        List<String> path = new LinkedList<>();
        String curr = targetId;
        while (curr != null) {
            path.add(0, curr);
            curr = predecessors.get(curr);
        }

        return new Route(path, minTimes.get(targetId));
    }

    private static class NodeState {
        private final String nodeId;
        private final double timeAccumulated;

        public NodeState(String nodeId, double timeAccumulated) {
            this.nodeId = nodeId;
            this.timeAccumulated = timeAccumulated;
        }
    }
}

class RouteMonitor {
    private final RoadGraph graph;
    private final ETAEngine etaEngine;
    private final String userId;
    private Route activeRoute;
    private TransportMode activeMode;
    private String targetNodeId;
    
    private volatile long deviationStartMs = 0L;
    private final double maxAllowedDeviationMeters = 50.0;
    private final long deviationThresholdMs = 10000; // 10 seconds

    public RouteMonitor(String userId, RoadGraph graph, ETAEngine etaEngine) {
        this.userId = userId;
        this.graph = graph;
        this.etaEngine = etaEngine;
    }

    public synchronized void startRoute(Route route, TransportMode mode, String destinationNodeId) {
        this.activeRoute = route;
        this.activeMode = mode;
        this.targetNodeId = destinationNodeId;
        this.deviationStartMs = 0L;
    }

    // Dynamic Deviation and Re-routing Pipeline
    public synchronized Route processGPSUpdate(GeoPoint currentGPS) {
        if (activeRoute == null) return null;

        // Calculate minimum distance from GPS coordinate to nodes on planned route
        double minDistance = Double.MAX_VALUE;
        String nearestNode = null;

        for (String nodeId : activeRoute.getNodeIds()) {
            RoadNode node = graph.getNode(nodeId);
            if (node != null) {
                double distance = currentGPS.distanceTo(node.getLocation());
                if (distance < minDistance) {
                    minDistance = distance;
                    nearestNode = nodeId;
                }
            }
        }

        // Check if user has drifted past threshold bounds
        if (minDistance > maxAllowedDeviationMeters) {
            long now = System.currentTimeMillis();
            if (deviationStartMs == 0L) {
                deviationStartMs = now;
            } else if (now - deviationStartMs >= deviationThresholdMs) {
                System.out.println("ROUTE MONITOR -> User " + userId + " deviated by " + minDistance + "m. RE-ROUTING...");
                
                // Trigger re-routing using nearest active node as new origin
                Route newRoute = etaEngine.calculateFastestRoute(nearestNode, targetNodeId, activeMode);
                if (newRoute != null) {
                    startRoute(newRoute, activeMode, targetNodeId);
                    return newRoute;
                }
            }
        } else {
            deviationStartMs = 0L; // Reset timer if returned to safe path
        }
        return null;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA ETA CALCULATOR SIMULATION ===");
        RoadGraph graph = new RoadGraph();
        
        RoadNode n1 = new RoadNode("A", new GeoPoint(40.7128, -74.0060));
        RoadNode n2 = new RoadNode("B", new GeoPoint(40.7130, -74.0070));
        RoadNode n3 = new RoadNode("C", new GeoPoint(40.7140, -74.0080));
        graph.addNode(n1);
        graph.addNode(n2);
        graph.addNode(n3);
        
        Set<TransportMode> allModes = new HashSet<>(Arrays.asList(TransportMode.values()));
        RoadEdge e1 = new RoadEdge("e-1", "A", "B", 60.0, allModes);
        RoadEdge e2 = new RoadEdge("e-2", "B", "C", 120.0, allModes);
        graph.addEdge(e1);
        graph.addEdge(e2);
        
        ETAEngine engine = new ETAEngine(graph);
        Route route = engine.calculateFastestRoute("A", "C", TransportMode.CAR);
        
        if (route != null) {
            System.out.println("Route found: " + route.getNodeIds() + " | Time: " + route.getTotalTimeSeconds() + "s");
        } else {
            System.out.println("No route found.");
        }
        
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum TransportMode {
  CAR = "CAR",
  BIKE = "BIKE",
  WALKING = "WALKING"
}

export class GeoPoint {
  constructor(public lat: number, public lng: number) {}

  public distanceTo(other: GeoPoint): number {
    const R = 6371000; // Earth's radius in meters
    const latDist = (other.lat - this.lat) * Math.PI / 180;
    const lngDist = (other.lng - this.lng) * Math.PI / 180;
    const a = Math.sin(latDist / 2) * Math.sin(latDist / 2)
            + Math.cos(this.lat * Math.PI / 180) * Math.cos(other.lat * Math.PI / 180)
            * Math.sin(lngDist / 2) * Math.sin(lngDist / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
}

export class RoadNode {
  constructor(public nodeId: string, public location: GeoPoint) {}
}

export class RoadEdge {
  public liveMultiplier = 1.0;

  constructor(
    public edgeId: string,
    public sourceId: string,
    public targetId: string,
    public baseTravelTimeSeconds: number,
    public allowedModes: Set<TransportMode>
  ) {}

  public getWeight(mode: TransportMode): number {
    if (!this.allowedModes.has(mode)) {
      return Infinity;
    }
    const speedFactor = mode === TransportMode.CAR ? 1.0 : mode === TransportMode.BIKE ? 2.0 : 6.0;
    return this.baseTravelTimeSeconds * this.liveMultiplier * speedFactor;
  }
}

export class RoadGraph {
  public nodes = new Map<string, RoadNode>();
  public adjacencyList = new Map<string, RoadEdge[]>();

  public addNode(node: RoadNode): void {
    this.nodes.set(node.nodeId, node);
  }

  public addEdge(edge: RoadEdge): void {
    if (!this.adjacencyList.has(edge.sourceId)) {
      this.adjacencyList.set(edge.sourceId, []);
    }
    this.adjacencyList.get(edge.sourceId)!.push(edge);
  }

  public getOutgoingEdges(nodeId: string): RoadEdge[] {
    return this.adjacencyList.get(nodeId) || [];
  }
}

export interface Route {
  nodeIds: string[];
  totalTimeSeconds: number;
}

export class ETAEngine {
  constructor(private graph: RoadGraph) {}

  public calculateFastestRoute(sourceId: string, targetId: string, mode: TransportMode): Route | null {
    if (!this.graph.nodes.has(sourceId) || !this.graph.nodes.has(targetId)) {
      return null;
    }

    const pq: { nodeId: string; timeAccumulated: number }[] = [];
    const minTimes = new Map<string, number>();
    const predecessors = new Map<string, string>();

    minTimes.set(sourceId, 0);
    pq.push({ nodeId: sourceId, timeAccumulated: 0 });

    while (pq.length > 0) {
      pq.sort((a, b) => a.timeAccumulated - b.timeAccumulated);
      const current = pq.shift()!;

      if (current.timeAccumulated > (minTimes.get(current.nodeId) ?? Infinity)) {
        continue;
      }

      if (current.nodeId === targetId) {
        break;
      }

      for (const edge of this.graph.getOutgoingEdges(current.nodeId)) {
        const weight = edge.getWeight(mode);
        if (weight === Infinity) continue;

        const newTime = current.timeAccumulated + weight;
        if (newTime < (minTimes.get(edge.targetId) ?? Infinity)) {
          minTimes.set(edge.targetId, newTime);
          predecessors.set(edge.targetId, current.nodeId);
          pq.push({ nodeId: edge.targetId, timeAccumulated: newTime });
        }
      }
    }

    if (!minTimes.has(targetId)) return null;

    const path: string[] = [];
    let curr: string | undefined = targetId;
    while (curr) {
      path.unshift(curr);
      curr = predecessors.get(curr);
    }

    return {
      nodeIds: path,
      totalTimeSeconds: minTimes.get(targetId)!
    };
  }
}

export class RouteMonitor {
  private activeRoute: Route | null = null;
  private activeMode: TransportMode = TransportMode.CAR;
  private targetNodeId = "";
  private deviationStartMs = 0;
  private readonly maxAllowedDeviationMeters = 50;
  private readonly deviationThresholdMs = 10000;

  constructor(
    private userId: string,
    private graph: RoadGraph,
    private etaEngine: ETAEngine
  ) {}

  public startRoute(route: Route, mode: TransportMode, destinationNodeId: string): void {
    this.activeRoute = route;
    this.activeMode = mode;
    this.targetNodeId = destinationNodeId;
    this.deviationStartMs = 0;
  }

  public processGPSUpdate(currentGPS: GeoPoint): Route | null {
    if (!this.activeRoute) return null;

    let minDistance = Infinity;
    let nearestNode = "";

    for (const nodeId of this.activeRoute.nodeIds) {
      const node = this.graph.nodes.get(nodeId);
      if (node) {
        const distance = currentGPS.distanceTo(node.location);
        if (distance < minDistance) {
          minDistance = distance;
          nearestNode = nodeId;
        }
      }
    }

    if (minDistance > this.maxAllowedDeviationMeters) {
      const now = Date.now();
      if (this.deviationStartMs === 0) {
        this.deviationStartMs = now;
      } else if (now - this.deviationStartMs >= this.deviationThresholdMs) {
        console.log("ROUTE MONITOR -> User deviated by " + minDistance + "m. RE-ROUTING...");
        const newRoute = this.etaEngine.calculateFastestRoute(nearestNode, this.targetNodeId, this.activeMode);
        if (newRoute) {
          this.startRoute(newRoute, this.activeMode, this.targetNodeId);
          return newRoute;
        }
      }
    } else {
      this.deviationStartMs = 0;
    }
    return null;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS ETA CALCULATOR DEMO ===");
  const graph = new RoadGraph();
  
  const n1 = new RoadNode("A", new GeoPoint(40.7128, -74.0060));
  const n2 = new RoadNode("B", new GeoPoint(40.7130, -74.0070));
  const n3 = new RoadNode("C", new GeoPoint(40.7140, -74.0080));
  graph.addNode(n1);
  graph.addNode(n2);
  graph.addNode(n3);
  
  const allowed = new Set([TransportMode.CAR, TransportMode.BIKE, TransportMode.WALKING]);
  const e1 = new RoadEdge("e-1", "A", "B", 60, allowed);
  const e2 = new RoadEdge("e-2", "B", "C", 120, allowed);
  graph.addEdge(e1);
  graph.addEdge(e2);
  
  const engine = new ETAEngine(graph);
  const route = engine.calculateFastestRoute("A", "C", TransportMode.CAR);
  
  if (route) {
    console.log(\`Route found: \${route.nodeIds.join(" -> ")} | Time: \${route.totalTimeSeconds}s\`);
  } else {
    console.log("No route found.");
  }
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import math
import heapq
from enum import Enum
from typing import List, Dict, Set, Optional

import threading

class TransportMode(Enum):
    CAR = 1.0
    BIKE = 2.0
    WALKING = 6.0

class GeoPoint:
    def __init__(self, lat: float, lng: float):
        self.lat = lat
        self.lng = lng

    def distance_to(self, other: "GeoPoint") -> float:
        R = 6371000.0 # Earth radius in meters
        lat_dist = math.radians(other.lat - self.lat)
        lng_dist = math.radians(other.lng - self.lng)
        a = (math.sin(lat_dist / 2.0) ** 2 +
             math.cos(math.radians(self.lat)) * math.cos(math.radians(other.lat)) *
             (math.sin(lng_dist / 2.0) ** 2))
        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
        return R * c

class RoadNode:
    def __init__(self, node_id: str, location: GeoPoint):
        self.node_id = node_id
        self.location = location

class RoadEdge:
    def __init__(self, edge_id: str, source_id: str, target_id: str, base_travel_time_seconds: float, allowed_modes: Set[TransportMode]):
        self.edge_id = edge_id
        self.source_id = source_id
        self.target_id = target_id
        self.base_travel_time_seconds = base_travel_time_seconds
        self.allowed_modes = allowed_modes
        self.live_multiplier = 1.0
        self.lock = threading.Lock()

    def get_weight(self, mode: TransportMode) -> float:
        with self.lock:
            if mode not in self.allowed_modes:
                return float("inf")
            return self.base_travel_time_seconds * self.live_multiplier * mode.value

    def set_live_multiplier(self, multiplier: float) -> None:
        with self.lock:
            self.live_multiplier = multiplier

class RoadGraph:
    def __init__(self):
        self.nodes: Dict[str, RoadNode] = {}
        self.adjacency_list: Dict[str, List[RoadEdge]] = {}
        self.lock = threading.RLock()

    def add_node(self, node: RoadNode) -> None:
        with self.lock:
            self.nodes[node.node_id] = node

    def add_edge(self, edge: RoadEdge) -> None:
        with self.lock:
            if edge.source_id not in self.adjacency_list:
                self.adjacency_list[edge.source_id] = []
            self.adjacency_list[edge.source_id].append(edge)

    def get_outgoing_edges(self, node_id: str) -> List[RoadEdge]:
        with self.lock:
            return list(self.adjacency_list.get(node_id, []))

    def get_node(self, node_id: str) -> Optional[RoadNode]:
        with self.lock:
            return self.nodes.get(node_id)

class Route:
    def __init__(self, node_ids: List[str], total_time_seconds: float):
        self.node_ids = node_ids
        self.total_time_seconds = total_time_seconds

class ETAEngine:
    def __init__(self, graph: RoadGraph):
        self.graph = graph

    def calculate_fastest_route(self, source_id: str, target_id: str, mode: TransportMode) -> Optional[Route]:
        if not self.graph.get_node(source_id) or not self.graph.get_node(target_id):
            return None

        pq = [(0.0, source_id)]
        min_times = {source_id: 0.0}
        predecessors = {}

        while pq:
            current_time, current_node = heapq.heappop(pq)

            if current_time > min_times.get(current_node, float("inf")):
                continue

            if current_node == target_id:
                break

            for edge in self.graph.get_outgoing_edges(current_node):
                weight = edge.get_weight(mode)
                if weight == float("inf"):
                    continue

                new_time = current_time + weight
                if new_time < min_times.get(edge.target_id, float("inf")):
                    min_times[edge.target_id] = new_time
                    predecessors[edge.target_id] = current_node
                    heapq.heappush(pq, (new_time, edge.target_id))

        if target_id not in min_times:
            return None

        path = []
        curr = target_id
        while curr:
            path.insert(0, curr)
            curr = predecessors.get(curr)

        return Route(path, min_times[target_id])

class RouteMonitor:
    def __init__(self, user_id: str, graph: RoadGraph, eta_engine: ETAEngine):
        self.user_id = user_id
        self.graph = graph
        self.eta_engine = eta_engine
        self.active_route: Optional[Route] = None
        self.active_mode = TransportMode.CAR
        self.target_node_id = ""
        self.deviation_start_ms = 0
        self.max_allowed_deviation_meters = 50.0
        self.deviation_threshold_ms = 10000
        self.lock = threading.RLock()

    def start_route(self, route: Route, mode: TransportMode, destination_node_id: str) -> None:
        with self.lock:
            self.active_route = route
            self.active_mode = mode
            self.target_node_id = destination_node_id
            self.deviation_start_ms = 0

    def process_gps_update(self, current_gps: GeoPoint) -> Optional[Route]:
        with self.lock:
            if not self.active_route:
                return None

            min_distance = float("inf")
            nearest_node = ""

            for node_id in self.active_route.node_ids:
                node = self.graph.get_node(node_id)
                if node:
                    distance = current_gps.distance_to(node.location)
                    if distance < min_distance:
                        min_distance = distance
                        nearest_node = node_id

            if min_distance > self.max_allowed_deviation_meters:
                now = int(time.time() * 1000)
                if self.deviation_start_ms == 0:
                    self.deviation_start_ms = now
                elif now - self.deviation_start_ms >= self.deviation_threshold_ms:
                    print("ROUTE MONITOR -> User deviated by " + str(min_distance) + "m. RE-ROUTING...")
                    new_route = self.eta_engine.calculate_fastest_route(nearest_node, self.target_node_id, self.active_mode)
                    if new_route:
                        self.start_route(new_route, self.active_mode, self.target_node_id)
                        return new_route
            else:
                self.deviation_start_ms = 0
            return None

if __name__ == "__main__":
    print("=== PYTHON ETA CALCULATOR SIMULATION ===")
    graph = RoadGraph()
    
    n1 = RoadNode("A", GeoPoint(40.7128, -74.0060))
    n2 = RoadNode("B", GeoPoint(40.7130, -74.0070))
    n3 = RoadNode("C", GeoPoint(40.7140, -74.0080))
    graph.add_node(n1)
    graph.add_node(n2)
    graph.add_node(n3)
    
    all_modes = {TransportMode.CAR, TransportMode.BIKE, TransportMode.WALKING}
    e1 = RoadEdge("e-1", "A", "B", 60.0, all_modes)
    e2 = RoadEdge("e-2", "B", "C", 120.0, all_modes)
    graph.add_edge(e1)
    graph.add_edge(e2)
    
    engine = ETAEngine(graph)
    route = engine.calculate_fastest_route("A", "C", TransportMode.CAR)
    
    if route:
        print("Route found: " + " -> ".join(route.node_ids) + " | Time: " + str(route.total_time_seconds) + "s")
    else:
        print("No route found.")
    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "80-eta-calculator",
  quickCard: {
    kind: "lld",
    entities: [
      "TransportMode",
      "GeoPoint",
      "RoadNode",
      "RoadEdge",
      "RoadGraph",
      "Route",
      "ETAEngine",
      "RouteMonitor",
    ],
    patterns: [
      { pattern: "Lazy Evaluation", where: "`RoadEdge.getWeight(mode)` computes base time times live multiplier times the `TransportMode` factor only when Dijkstra relaxes the edge." },
      { pattern: "Debounce Timer", where: "`RouteMonitor` stamps `deviationStartMs` on the first off-route reading and re-routes only once 10 seconds have passed." },
    ],
    keyIdea: "Keep one graph for every mode. `RoadEdge.getWeight(mode)` computes base time times live multiplier times mode factor on demand and returns infinity for a disallowed mode, so Dijkstra skips it and traffic changes need no rebuild.",
    hazard: "One noisy GPS reading must not trigger a re-route. `RouteMonitor` starts a timer once the user is over 50m off the route, resets it on return, and re-routes only after 10 seconds. The monitor methods are `synchronized`.",
    extensions: [
      "Use A* with a Haversine lower bound from `GeoPoint.distanceTo` to expand fewer nodes on large graphs.",
      "Feed a rush-hour schedule into `liveMultiplier` so weights change by time of day.",
      "Add a transit mode as one more `TransportMode` factor plus allowed-mode entries on edges.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A traffic feed calls setLiveMultiplier on an edge while another thread is inside calculateFastestRoute. Is the answer wrong?",
        answer: "It can be a mix. The liveMultiplier field is volatile, so the write is visible, but ETAEngine reads it edge by edge through RoadEdge.getWeight with no snapshot. A route can use the old value for one edge and the new value for the next. The result is still a real path with a plausible time, and the next search is consistent. If a stable answer matters, copy the multipliers into a versioned map at the start of each search. The cost is a copy per search.",
        level: "senior",
      },
      {
        question: "How do you test that RouteMonitor re-routes after ten seconds without actually waiting?",
        answer: "processGPSUpdate calls System.currentTimeMillis directly, so a test cannot move time. I would inject a clock into RouteMonitor, defaulting to the system one, and use a fake that I advance by hand. Then send a GPS point sixty meters off the route, advance nine seconds and assert null, advance two more and assert a new Route. Add a second case where a near point resets deviationStartMs. A fake ETAEngine graph with two paths makes the new route easy to recognise.",
        level: "senior",
      },
      {
        question: "A highway segment is long and the user is on it, but the nodes are two kilometers apart. What does RouteMonitor do?",
        answer: "It reports a false deviation. processGPSUpdate measures distance only to the nodes in activeRoute, so a driver in the middle of a long edge is far from every node and exceeds maxAllowedDeviationMeters. After ten seconds it re-routes for no reason. The fix is to measure distance from the GPS point to each route segment between consecutive nodes, using the stored location of each RoadNode. It costs more math per update, still linear in route length. Dense node spacing hides the bug in the demo.",
        level: "staff",
      },
      {
        question: "Operations wants to close a road completely. How do you model it without breaking Dijkstra?",
        answer: "Do not use zero or a negative number in setLiveMultiplier, because weights below zero break the rule that makes ETAEngine correct, and a validation check should reject them. A closure needs its own signal. I would add a closed flag to RoadEdge that makes getWeight return Double.MAX_VALUE, the same value ETAEngine already treats as blocked and skips. That reuses the mode filter path with no change to the search. The failure mode is a closed bridge that leaves the target unreachable, so the engine returns null and the caller must handle it.",
        level: "senior",
      },
      {
        question: "The graph grows to a whole country and thousands of users ask for routes. What do you change in ETAEngine?",
        answer: "Each call builds fresh HashMaps and a PriorityQueue and can expand most of the graph, so latency and garbage both grow. First step is A star using GeoPoint.distanceTo as the heuristic, divided by the fastest possible speed so it never overestimates. That bound must hold after traffic, so a multiplier below one would break it. Preprocessing such as contraction hierarchies speeds up queries but fixes weights, so live traffic needs a re-customization pass. I would also shard the graph by region.",
        level: "staff",
      },
      {
        question: "Every GPS tick finds the user off route and calculateFastestRoute returns null because the target became unreachable. What happens?",
        answer: "After ten seconds, each later processGPSUpdate runs a full Dijkstra search again, because deviationStartMs is only cleared by startRoute or by returning to the path. The synchronized method holds this user's monitor during the search, so their updates queue up behind it. I would add a cooldown after a failed re-route and surface an unreachable state to the caller. The cost is a short delay before the next try. Other users are unaffected because each has their own RouteMonitor.",
        level: "senior",
      },
      {
        question: "We need one way streets, turn restrictions, and a time penalty at traffic lights. Which parts of the model move?",
        answer: "One way is already natural, since RoadGraph.addEdge stores only the source adjacency list, so a two way street needs two RoadEdge objects. Turn restrictions and light delays depend on the previous edge, but ETAEngine keeps state per node id. I would change the Dijkstra state to the pair of incoming edge and node, and add a transition cost method to RoadGraph. The cost is a larger state space and predecessors that store edges. Without it, a banned turn can appear in the cheapest path.",
        level: "staff",
      },
    ],
  },
  title: "ETA Calculator",
  order: 80,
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
              <li><strong>Road Graph Dijkstra Solver</strong>: Calculates routes dynamically using base segment travel times and active mode speed modifiers.</li>
              <li><strong>Dynamic Traffic Layers</strong>: Modifies edge multipliers on-the-fly to model accidents, dynamic speed boundaries, and gridlock constraints.</li>
              <li><strong>Transport Mode Enforcement</strong>: Enforces node restrictions (e.g. preventing walking routes from taking highways, or cars from taking footpaths).</li>
              <li><strong>Automatic Route Re-Routing</strong>: Tracks user coordinates, automatically calculating a fresh route from their current location if they drift &gt; 50m for more than 10 seconds.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Multi-Destination Traveling Salesperson Solving</strong>: Focuses strictly on point-to-point Dijkstra paths.</li>
              <li><strong>Elevation Slope Adjustments</strong>: Excludes detailed grade vectors from time formulas to prioritize traffic and execution speed.</li>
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
          <p>The engine runs Dijkstra over a road graph whose edge weights combine base time, live traffic, and mode factors, while a monitor watches GPS drift and re-routes on sustained deviation. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
ETA Calculator  ·  UML Class Diagram
================================================================================================================

                    ┌───────────────────────────────────────────────────────────────┐
                    │                           ETAEngine                           │
                    ├───────────────────────────────────────────────────────────────┤
                    │ - graph: RoadGraph                                            │
                    ├───────────────────────────────────────────────────────────────┤
                    │ + calculateFastestRoute(src, dst, mode)  «AHA Dijkstra + PQ»  │
                    └───────────────────────────────┬───────────────────────────────┘
                                                    │
                          ┌─────────────────────────┴──────────────────────────┬──────────────────────────────────────────────────────┐
                          │ searches                                           │ weighted edges                                       │ used by
                          ▼                                                    ▼                                                      ▼
  ┌───────────────────────────────────────────────┐     ┌────────────────────────────────────────────┐     ┌────────────────────────────────────────────────────┐
  │                   RoadGraph                   │     │                  RoadEdge                  │     │                    RouteMonitor                    │
  ├───────────────────────────────────────────────┤     ├────────────────────────────────────────────┤     ├────────────────────────────────────────────────────┤
  │ - nodes: Map<String, RoadNode>                │     │ - sourceId, targetId: String               │     │ - activeRoute: Route  activeMode: TransportMode    │
  │ - adjacencyList: Map<String, List<RoadEdge>>  │     │ - baseTravelTimeSeconds: double            │     │ - deviationStartMs: long                           │
  ├───────────────────────────────────────────────┤     │ - allowedModes: Set<TransportMode>         │     │ - maxAllowedDeviationMeters: double                │
  │ + addNode(n)  addEdge(e)                      │     │ - liveMultiplier: double                   │     │ - deviationThresholdMs: long                       │
  │ + getOutgoingEdges(id)                        │     ├────────────────────────────────────────────┤     ├────────────────────────────────────────────────────┤
  └───────────┬───────────────────────────────────┘     │ + getWeight(mode)  «AHA base*live*factor»  │     │ + processGPSUpdate(gps)  «AHA debounced re-route»  │
              │ nodes                                   └──────────────────────┬─────────────────────┘     └────────────────────────────────────────────────────┘
              ▼                                                                │
  ┌───────────────────────┐                                                    │ mode speed factor
  │       RoadNode        │                                                    ▼
  ├───────────────────────┤                                        ┌──────────────────────┐
  │ - nodeId: String      │                                        │        «enum»        │
  │ - location: GeoPoint  │                                        │    TransportMode     │
  └───────────┬───────────┘                                        ├──────────────────────┤
              │ located at                                         │ CAR(1.0), BIKE(2.0)  │
              ▼                                                    │ WALKING(6.0)         │
  ┌───────────────────────────────┐                                └──────────────────────┘
  │           GeoPoint            │
  ├───────────────────────────────┤
  │ - lat, lng: double            │
  ├───────────────────────────────┤
  │ + distanceTo(o)  «Haversine»  │
  └───────────────────────────────┘

  Edge weight = baseTime x liveMultiplier x mode.factor  (disallowed mode -> ∞, Dijkstra skips it)

  AHA: travel times are NON-NEGATIVE -> Dijkstra is optimal; a PQ pops the min-time node, so the destination's
  first pop is final. Weights are computed LAZILY, folding traffic + mode into one relaxation (no per-mode graph).
  Mode filtering = ∞ weight. Re-routing is DEBOUNCED: drift must exceed threshold for a sustained time, not one blip.

  Legend:   ──▶ association    «enum» modes    ∞ weight = blocked    PQ = priority queue (min accumulated time)
`} />
          <ul>
            <li><strong>RoadEdge</strong>: Computes its weight on demand from base time, a live multiplier, and the mode speed factor, returning infinity when a mode is disallowed.</li>
            <li><strong>ETAEngine</strong>: Runs Dijkstra with a priority queue to find the fastest path for a given transport mode.</li>
            <li><strong>RouteMonitor</strong>: Tracks distance from the planned route and triggers a re-route when the user drifts past the threshold for long enough.</li>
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
            <li><strong>Lazy Evaluation</strong>: <code>RoadEdge.getWeight(mode)</code> computes the weight on demand from base time, live multiplier, and the mode factor held by the <code>TransportMode</code> enum, so one graph serves every mode.</li>
            <li><strong>Debounce Timer</strong>: <code>RouteMonitor</code> keeps a single <code>deviationStartMs</code> timestamp. It is set on the first off-route reading, cleared on return, and a re-route fires only after the threshold elapses. This is a timer flag rather than a full State pattern with state classes.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>RoadGraph</code> stores the network, <code>ETAEngine</code> runs Dijkstra, <code>RoadEdge</code> computes weights, and <code>RouteMonitor</code> tracks deviation.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Dijkstra With Dynamic Weights & Drift Re-Routing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An ETA service is shortest path on a weighted graph, with two twists: the weights are not static, and the route must adapt as the user moves.</p>
          <h3>Dijkstra Because Weights Are Non-Negative</h3>
          <p>Travel time along any road segment is always positive, which is exactly the condition that makes Dijkstra optimal and far cheaper than general shortest-path algorithms. A priority queue always expands the node with the smallest accumulated time, so the first time the destination is popped its time is final. The aha moment is that edge weight is computed lazily as base time times live multiplier times the mode factor, so traffic changes and transport mode fold into the same relaxation step without rebuilding the graph.</p>
          <h3>Mode Filtering As Infinite Weight</h3>
          <p>A footpath is useless to a car and a highway to a pedestrian. Rather than maintaining separate graphs per mode, a disallowed edge simply returns an infinite weight, which Dijkstra's relaxation naturally skips. One graph serves every mode, and adding a mode is just another factor.</p>
          <h3>Debounced Deviation Detection</h3>
          <p>GPS is noisy, so a single stray reading must not trigger a re-route. The monitor measures the distance from the current position to the nearest node on the planned route. Only when that distance exceeds a threshold continuously for a sustained period does it declare a real deviation and recompute from the nearest node to the destination. Debouncing with a timer separates genuine wrong turns from momentary jitter.</p>
          <ol>
            <li>Expand nodes in increasing accumulated time with a priority queue.</li>
            <li>Relax each edge using base time, live multiplier, and mode factor.</li>
            <li>Skip disallowed modes via an infinite edge weight.</li>
            <li>Re-route only after sustained drift beyond the distance threshold.</li>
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
          <h3>Dijkstra Routing & Deviation Detections</h3>
          <ol>
            <li><strong>Dijkstra Route Solving</strong>:
              <ol type="a">
                <li>Record the start node at time 0. Any node without a recorded time counts as Infinity.</li>
                <li>Add the start node to the priority queue.</li>
                <li>For each node, iterate over outgoing edges. Skip edges that block the selected transport mode.</li>
                <li>Calculate edge weights using traffic multipliers: <code>{"weight = baseTime * liveMultiplier * modeFactor"}</code>. Relax edges and update predecessors.</li>
              </ol>
            </li>
            <li><strong>Deviation Trigger Checks</strong>:
              <ol type="a">
                <li>Calculate the minimum distance between the user's current GPS coordinates and the planned route nodes using the Haversine formula.</li>
                <li>If the user is within 50 meters of the path, reset the timer.</li>
                <li>If they are further than 50 meters away, start the deviation timer. If a later update still finds them off-path at least 10 seconds after the timer started, trigger re-routing from the nearest route node.</li>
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
            Traffic updates and GPS updates can arrive while routes are being computed, so each piece of shared state has its own protection.
          </p>
          <ul>
            <li><strong>Visible Traffic Multipliers</strong>: In Java <code>liveMultiplier</code> is <code>volatile</code>, so a traffic update is seen by the next edge relaxation on any thread. Python guards each edge with a <code>Lock</code>.</li>
            <li><strong>Concurrent Graph Collections</strong>: Java keeps nodes in a <code>ConcurrentHashMap</code> and adjacency lists in <code>CopyOnWriteArrayList</code>, so a search iterating edges never sees a half-updated list. Python guards the graph with an <code>RLock</code>.</li>
            <li><strong>Serialized Monitor Updates</strong>: <code>startRoute()</code> and <code>processGPSUpdate()</code> are <code>synchronized</code> in Java and take an <code>RLock</code> in Python, so the route, mode and deviation timer change together.</li>
            <li><strong>TypeScript</strong>: The blueprint has no locks because JavaScript runs one update at a time on its event loop and nothing awaits inside these methods.</li>
            <li><strong>Known Limitation</strong>: A route search reads each edge weight separately, so a traffic update that lands mid search can mix old and new weights in one result. The next search sees consistent data.</li>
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
          <p>Production reference implementations demonstrating Dijkstra pathfinders, live traffic multipliers, and GPS route monitors in Java, TypeScript, and Python.</p>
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
          <p>An ETA calculator is a weighted-graph shortest-path problem with live state, so it connects to other graph and geo designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/81-bike-sharing" className="content-internal-link">Bike Sharing</Link> shares trip routing and transport modeling.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/78-geofencing-lib" className="content-internal-link">Geofencing Library</Link> shares geo-distance math and location tracking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/51-package-manager" className="content-internal-link">Package Manager</Link> shares graph traversal over a dependency network.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates graph storage, search, weighting, and deviation tracking.</li>
          </ul>
        </div>
      ),
    },
  ],
};
