import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "LinkedIn (Social Graph)";
export const summary = "Design a highly optimized professional social graph network featuring Bidirectional BFS pathfinding for connection degrees, Strategy-based member recommendations, and Observer notifications.";
export const category = "Social";
export const difficulty = 4;
export const keyFocus = "Bidirectional BFS, Strategy Pattern, Observer Pattern, Graph Traversals, Concurrent Graph Nodes";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

class User {
    private final String id;
    private final String name;
    private final Set<String> connectionIds = ConcurrentHashMap.newKeySet();
    private final Set<String> skills = ConcurrentHashMap.newKeySet();

    public User(String id, String name) {
        this.id = id;
        this.name = name;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public Set<String> getConnectionIds() { return connectionIds; }
    public Set<String> getSkills() { return skills; }

    public boolean addConnection(String userId) { return connectionIds.add(userId); }
    public void addSkill(String skill) { skills.add(skill); }
}

interface GraphObserver {
    void onConnectionEstablished(User u1, User u2);
}

class NetworkNotifier implements GraphObserver {
    @Override
    public void onConnectionEstablished(User u1, User u2) {
        System.out.println(String.format("[Notification] %s and %s are now connected!", u1.getName(), u2.getName()));
    }
}

class ConnectionGraph {
    private final Map<String, User> users = new ConcurrentHashMap<>();
    private final List<GraphObserver> observers = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();

    public void addUser(User u) { users.put(u.getId(), u); }
    public User getUser(String id) { return users.get(id); }
    public Collection<User> getAllUsers() { return users.values(); }
    public void addObserver(GraphObserver obs) { observers.add(obs); }

    // Returns true only when a new edge was created, so a repeat or a self connection tells nobody.
    public boolean addUndirectedConnection(String id1, String id2) {
        if (id1.equals(id2)) return false;
        lock.lock();
        try {
            User u1 = users.get(id1);
            User u2 = users.get(id2);
            if (u1 == null || u2 == null) return false;
            boolean added1 = u1.addConnection(id2);
            boolean added2 = u2.addConnection(id1);
            if (!added1 && !added2) return false;
            for (GraphObserver obs : observers) {
                obs.onConnectionEstablished(u1, u2);
            }
            return true;
        } finally {
            lock.unlock();
        }
    }
}

// ─── STRATEGY PATTERN (PROFILE RECOMMENDATION) ───────────────────────────────
interface RecommendationStrategy {
    List<User> recommend(String userId, ConnectionGraph graph);
}

class MutualConnectionsRecommendationStrategy implements RecommendationStrategy {
    @Override
    public List<User> recommend(String userId, ConnectionGraph graph) {
        User user = graph.getUser(userId);
        if (user == null) return Collections.emptyList();

        Map<String, Integer> mutualCounts = new HashMap<>();
        Set<String> directConnections = user.getConnectionIds();

        for (String connId : directConnections) {
            User friend = graph.getUser(connId);
            if (friend == null) continue;

            for (String secondDegreeId : friend.getConnectionIds()) {
                if (secondDegreeId.equals(userId) || directConnections.contains(secondDegreeId)) {
                    continue; // Skip self and direct connections
                }
                mutualCounts.put(secondDegreeId, mutualCounts.getOrDefault(secondDegreeId, 0) + 1);
            }
        }

        List<Map.Entry<String, Integer>> sorted = new ArrayList<>(mutualCounts.entrySet());
        sorted.sort((a, b) -> Integer.compare(b.getValue(), a.getValue()));

        List<User> recommendations = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : sorted) {
            User recUser = graph.getUser(entry.getKey());
            if (recUser != null) recommendations.add(recUser);
        }
        return recommendations;
    }
}

// ─── OPTIMIZED TRAVERSAL (BIDIRECTIONAL BFS) ──────────────────────────────────
class DegreeOfSeparationService {
    private final ConnectionGraph graph;

    public DegreeOfSeparationService(ConnectionGraph graph) {
        this.graph = graph;
    }

    public int getDegree(String startId, String targetId) {
        if (startId.equals(targetId)) return 0;

        Map<String, Integer> visitedStart = new HashMap<>();
        Map<String, Integer> visitedTarget = new HashMap<>();
        Queue<String> queueStart = new LinkedList<>();
        Queue<String> queueTarget = new LinkedList<>();

        queueStart.add(startId);
        visitedStart.put(startId, 0);

        queueTarget.add(targetId);
        visitedTarget.put(targetId, 0);

        while (!queueStart.isEmpty() && !queueTarget.isEmpty()) {
            int degree = searchLevel(queueStart, visitedStart, visitedTarget);
            if (degree != -1) return degree;

            degree = searchLevel(queueTarget, visitedTarget, visitedStart);
            if (degree != -1) return degree;
        }

        return -1;
    }

    private int searchLevel(Queue<String> queue, Map<String, Integer> selfVisited, Map<String, Integer> otherVisited) {
        int levelSize = queue.size();
        for (int i = 0; i < levelSize; i++) {
            String curr = queue.poll();
            int currDist = selfVisited.get(curr);

            User u = graph.getUser(curr);
            if (u == null) continue;

            for (String neighbor : u.getConnectionIds()) {
                if (otherVisited.containsKey(neighbor)) {
                    return currDist + 1 + otherVisited.get(neighbor);
                }
                if (!selfVisited.containsKey(neighbor)) {
                    selfVisited.put(neighbor, currDist + 1);
                    queue.add(neighbor);
                }
            }
        }
        return -1;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== LinkedIn Social Graph ===");
        ConnectionGraph graph = new ConnectionGraph();
        graph.addObserver(new NetworkNotifier());

        User u1 = new User("1", "Alice");
        User u2 = new User("2", "Bob");
        User u3 = new User("3", "Charlie");
        User u4 = new User("4", "David");

        graph.addUser(u1);
        graph.addUser(u2);
        graph.addUser(u3);
        graph.addUser(u4);

        // Connections: Alice - Bob - Charlie - David
        graph.addUndirectedConnection("1", "2");
        graph.addUndirectedConnection("2", "3");
        graph.addUndirectedConnection("3", "4");

        // A repeat of an existing edge and a self connection are both ignored and notify nobody.
        System.out.println("Repeat connection: " + (graph.addUndirectedConnection("1", "2") ? "ADDED" : "IGNORED"));
        System.out.println("Self connection: " + (graph.addUndirectedConnection("1", "1") ? "ADDED" : "IGNORED"));

        // Degree of separation
        DegreeOfSeparationService degreeService = new DegreeOfSeparationService(graph);
        int degree = degreeService.getDegree("1", "4"); // Should be 3 (Alice -> Bob -> Charlie -> David)
        System.out.println("Degree of Separation (Alice to David): " + degree);

        // Mutual Connection Recommendations
        RecommendationStrategy recStrategy = new MutualConnectionsRecommendationStrategy();
        List<User> recommendations = recStrategy.recommend("1", graph);
        System.out.print("Recommendations for Alice: ");
        for (User u : recommendations) {
            System.out.print(u.getName() + " ");
        }
        System.out.println();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class User {
  public connectionIds = new Set<string>();
  public skills = new Set<string>();

  constructor(public readonly id: string, public readonly name: string) {}

  public addConnection(id: string): boolean {
    if (this.connectionIds.has(id)) return false;
    this.connectionIds.add(id);
    return true;
  }
}

export interface GraphObserver {
  onConnectionEstablished(u1: User, u2: User): void;
}

export class NetworkNotifier implements GraphObserver {
  public onConnectionEstablished(u1: User, u2: User): void {
    console.log(\`[Notification] \${u1.name} and \${u2.name} are now connected!\`);
  }
}

export class ConnectionGraph {
  private users = new Map<string, User>();
  private observers: GraphObserver[] = [];

  public addUser(u: User): void { this.users.set(u.id, u); }
  public getUser(id: string): User | undefined { return this.users.get(id); }
  public addObserver(obs: GraphObserver): void { this.observers.push(obs); }

  // Returns true only when a new edge was created, so a repeat or a self connection tells nobody.
  public addUndirectedConnection(id1: string, id2: string): boolean {
    if (id1 === id2) return false;
    const u1 = this.users.get(id1);
    const u2 = this.users.get(id2);
    if (!u1 || !u2) return false;
    const added1 = u1.addConnection(id2);
    const added2 = u2.addConnection(id1);
    if (!added1 && !added2) return false;
    this.observers.forEach((obs) => obs.onConnectionEstablished(u1, u2));
    return true;
  }
}

export interface RecommendationStrategy {
  recommend(userId: string, graph: ConnectionGraph): User[];
}

export class MutualConnectionsRecommendationStrategy implements RecommendationStrategy {
  public recommend(userId: string, graph: ConnectionGraph): User[] {
    const user = graph.getUser(userId);
    if (!user) return [];

    const mutualCounts = new Map<string, number>();
    const direct = user.connectionIds;

    direct.forEach((connId) => {
      const friend = graph.getUser(connId);
      if (friend) {
        friend.connectionIds.forEach((secDegreeId) => {
          if (secDegreeId !== userId && !direct.has(secDegreeId)) {
            mutualCounts.set(secDegreeId, (mutualCounts.get(secDegreeId) || 0) + 1);
          }
        });
      }
    });

    const sorted = Array.from(mutualCounts.entries()).sort((a, b) => b[1] - a[1]);
    return sorted.map(([id]) => graph.getUser(id)!).filter(Boolean);
  }
}

export class DegreeOfSeparationService {
  constructor(private graph: ConnectionGraph) {}

  public getDegree(startId: string, targetId: string): number {
    if (startId === targetId) return 0;

    const visitedStart = new Map<string, number>([[startId, 0]]);
    const visitedTarget = new Map<string, number>([[targetId, 0]]);
    const queueStart = [startId];
    const queueTarget = [targetId];

    while (queueStart.length > 0 && queueTarget.length > 0) {
      const d1 = this.searchLevel(queueStart, visitedStart, visitedTarget);
      if (d1 !== -1) return d1;

      const d2 = this.searchLevel(queueTarget, visitedTarget, visitedStart);
      if (d2 !== -1) return d2;
    }

    return -1;
  }

  private searchLevel(queue: string[], selfVisited: Map<string, number>, otherVisited: Map<string, number>): number {
    const levelSize = queue.length;
    for (let i = 0; i < levelSize; i++) {
      const curr = queue.shift()!;
      const currDist = selfVisited.get(curr)!;

      const u = this.graph.getUser(curr);
      if (!u) continue;

      for (const neighbor of u.connectionIds) {
        if (otherVisited.has(neighbor)) {
          return currDist + 1 + otherVisited.get(neighbor)!;
        }
        if (!selfVisited.has(neighbor)) {
          selfVisited.set(neighbor, currDist + 1);
          queue.push(neighbor);
        }
      }
    }
    return -1;
  }
}

export function runDriver(): void {
  const graph = new ConnectionGraph();
  graph.addObserver(new NetworkNotifier());

  const u1 = new User("U1", "Alice");
  const u2 = new User("U2", "Bob");
  const u3 = new User("U3", "Charlie");

  graph.addUser(u1);
  graph.addUser(u2);
  graph.addUser(u3);

  graph.addUndirectedConnection("U1", "U2");
  graph.addUndirectedConnection("U2", "U3");

  // A repeat of an existing edge and a self connection are both ignored and notify nobody.
  console.log("Repeat connection: " + (graph.addUndirectedConnection("U1", "U2") ? "ADDED" : "IGNORED"));
  console.log("Self connection: " + (graph.addUndirectedConnection("U1", "U1") ? "ADDED" : "IGNORED"));

  const degreeService = new DegreeOfSeparationService(graph);
  console.log("TS Separations degree (Alice -> Charlie):", degreeService.getDegree("U1", "U3"));
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from collections import deque

class User:
    def __init__(self, user_id: str, name: str):
        self.id = user_id
        self.name = name
        self.connection_ids = set()
        self.skills = set()

    def add_connection(self, user_id: str) -> bool:
        if user_id in self.connection_ids:
            return False
        self.connection_ids.add(user_id)
        return True

class GraphObserver:
    def on_connection_established(self, u1: User, u2: User): pass

class NetworkNotifier(GraphObserver):
    def on_connection_established(self, u1: User, u2: User):
        print(f"[Notification] {u1.name} and {u2.name} are connected now!")

class ConnectionGraph:
    def __init__(self):
        self.users = {}
        self.observers = []
        self._lock = threading.Lock()

    def add_user(self, u: User):
        self.users[u.id] = u

    def get_user(self, user_id: str) -> User:
        return self.users.get(user_id)

    def add_observer(self, obs: GraphObserver):
        self.observers.append(obs)

    def add_undirected_connection(self, id1: str, id2: str) -> bool:
        # Returns True only when a new edge was created, so a repeat or a self connection tells nobody.
        if id1 == id2:
            return False
        with self._lock:
            u1 = self.users.get(id1)
            u2 = self.users.get(id2)
            if not u1 or not u2:
                return False
            added1 = u1.add_connection(id2)
            added2 = u2.add_connection(id1)
            if not added1 and not added2:
                return False
            for obs in self.observers:
                obs.on_connection_established(u1, u2)
            return True

class RecommendationStrategy:
    def recommend(self, user_id: str, graph: ConnectionGraph) -> list: pass

class MutualConnectionsRecommendationStrategy(RecommendationStrategy):
    def recommend(self, user_id: str, graph: ConnectionGraph) -> list:
        user = graph.get_user(user_id)
        if not user:
            return []
        
        mutual_counts = {}
        direct = user.connection_ids

        for conn_id in direct:
            friend = graph.get_user(conn_id)
            if friend:
                for sec_degree_id in friend.connection_ids:
                    if sec_degree_id != user_id and sec_degree_id not in direct:
                        mutual_counts[sec_degree_id] = mutual_counts.get(sec_degree_id, 0) + 1

        sorted_recs = sorted(mutual_counts.items(), key=lambda x: x[1], reverse=True)
        return [graph.get_user(uid) for uid, count in sorted_recs if graph.get_user(uid)]

class DegreeOfSeparationService:
    def __init__(self, graph: ConnectionGraph):
        self.graph = graph

    def get_degree(self, start_id: str, target_id: str) -> int:
        if start_id == target_id:
            return 0

        visited_start = {start_id: 0}
        visited_target = {target_id: 0}
        queue_start = deque([start_id])
        queue_target = deque([target_id])

        while queue_start and queue_target:
            d1 = self._search_level(queue_start, visited_start, visited_target)
            if d1 != -1:
                return d1

            d2 = self._search_level(queue_target, visited_target, visited_start)
            if d2 != -1:
                return d2
        return -1

    def _search_level(self, queue: deque, self_visited: dict, other_visited: dict) -> int:
        level_size = len(queue)
        for _ in range(level_size):
            curr = queue.popleft()
            curr_dist = self_visited[curr]

            u = self.graph.get_user(curr)
            if not u:
                continue

            for neighbor in u.connection_ids:
                if neighbor in other_visited:
                    return curr_dist + 1 + other_visited[neighbor]
                if neighbor not in self_visited:
                    self_visited[neighbor] = curr_dist + 1
                    queue.append(neighbor)
        return -1
if __name__ == "__main__":
    print("=== LinkedIn Social Graph ===")
    graph = ConnectionGraph()
    graph.add_observer(NetworkNotifier())

    u1 = User("1", "Alice")
    u2 = User("2", "Bob")
    u3 = User("3", "Charlie")
    u4 = User("4", "David")

    graph.add_user(u1)
    graph.add_user(u2)
    graph.add_user(u3)
    graph.add_user(u4)

    # Connections: Alice - Bob - Charlie - David
    graph.add_undirected_connection("1", "2")
    graph.add_undirected_connection("2", "3")
    graph.add_undirected_connection("3", "4")

    # A repeat of an existing edge and a self connection are both ignored and notify nobody.
    print("Repeat connection:", "ADDED" if graph.add_undirected_connection("1", "2") else "IGNORED")
    print("Self connection:", "ADDED" if graph.add_undirected_connection("1", "1") else "IGNORED")

    # Degree of separation
    degree_service = DegreeOfSeparationService(graph)
    degree = degree_service.get_degree("1", "4")
    print(f"Degree of Separation (Alice to David): {degree}")

    # Mutual Connection Recommendations
    rec_strategy = MutualConnectionsRecommendationStrategy()
    recommendations = rec_strategy.recommend("1", graph)
    rec_names = [u.name for u in recommendations]
    print(f"Recommendations for Alice: {' '.join(rec_names)}")
`;

export const content: ProblemContent = {
  slug: "28-linkedin-social-graph",
  quickCard: {
    kind: "lld",
    entities: [
      "ConnectionGraph",
      "User",
      "DegreeOfSeparationService",
      "RecommendationStrategy",
      "GraphObserver",
      "NetworkNotifier",
    ],
    patterns: [
      { pattern: "Strategy", where: "`MutualConnectionsRecommendationStrategy` implements `RecommendationStrategy`, so a skill-based ranker could swap in behind `recommend()`." },
      { pattern: "Observer", where: "`NetworkNotifier` implements `GraphObserver` and fires on `onConnectionEstablished`, apart from connection logic." },
    ],
    keyIdea: "Bidirectional BFS grows a frontier from each person and meets in the middle, visiting about 2*b^(d/2) nodes instead of b^d. The first neighbour already in the opposite visited map is a shortest path, so stop at once.",
    hazard: "A half-made friendship where A lists B but not the reverse. `addUndirectedConnection` adds both directions inside one lock, and each user's id set is `ConcurrentHashMap.newKeySet()` so reads never block.",
    extensions: [
      "Add skill-based people-you-may-know as a second `RecommendationStrategy`.",
      "Return the actual path, not just the degree, by storing a parent per node in each visited map.",
      "Add connection invites with pending and accepted states before the edge is created.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does DegreeOfSeparationService use bidirectional BFS and not plain BFS?",
        answer: "Plain BFS from the start visits about b to the d nodes, where b is the average connection count. Bidirectional BFS grows a frontier from both people with searchLevel and stops when a neighbor is already in the other visited map, so each side goes only half as deep. For a branching factor of 100 and distance 4 that is roughly 20,000 nodes instead of 100 million. The cost is more code and that the graph must be undirected so that backward steps are valid.",
        level: "senior",
      },
      {
        question: "A search runs while addUndirectedConnection is half done. What can the reader see?",
        answer: "The lock covers only writers. Inside it, u1.addConnection runs before u2.addConnection, so a BFS or recommend call can briefly see the edge in one direction. For degree search this can miss a shortest path for one query and report a longer one. The key sets are concurrent, so nothing crashes. If that is unacceptable, use a read write lock or build a new immutable adjacency snapshot, which costs memory and write latency.",
        level: "staff",
      },
      {
        question: "What happens if the same two users connect twice?",
        answer: "The key sets ignore the duplicate add, so the graph stays correct. addUndirectedConnection also reads the boolean that User.addConnection returns from connectionIds.add and notifies GraphObserver only when at least one side is new, and it returns false for a repeat. A call with id1 equal to id2 returns false before taking the lock. The remaining gap is that a half edge repaired by the second add still announces once, and a test should count notifications for a repeated pair.",
        level: "senior",
      },
      {
        question: "Add skill based people you may know. Which classes change?",
        answer: "A new SkillOverlapRecommendationStrategy implements RecommendationStrategy and uses User.getSkills, so ConnectionGraph and the caller code stay unchanged. It would score candidates by shared skills and exclude the user and direct connections, as the mutual strategy does. If you want a blend, a composite strategy can combine two strategies with weights. The scan over all users is linear in the user count, so at scale you need a skill to users index.",
        level: "senior",
      },
      {
        question: "The mutual connection strategy gets slow for users who know a celebrity with a million connections. Why, and what do you do?",
        answer: "recommend loops over every friend and then over every friend's connectionIds, so its cost is the sum of friend degrees. One hub friend adds a million iterations to every call. Options are to cap how many neighbors are read per friend, skip friends above a degree limit, or precompute recommendations offline and store the top results. The trade off is lower recall. Also the final sort covers all candidates, so a size limited heap for the top N is cheaper.",
        level: "staff",
      },
      {
        question: "Product wants connection invites with pending and accepted states. Where does it go?",
        answer: "Today addUndirectedConnection creates the edge directly. I would add a ConnectionRequest object with a status and a requestConnection method on ConnectionGraph that stores it. Only accept calls addUndirectedConnection, so the edge and the NetworkNotifier event happen at acceptance. Two users inviting each other at the same moment should resolve into one accepted edge. A map keyed by the sorted pair of ids under the existing lock handles that.",
        level: "senior",
      },
      {
        question: "The graph no longer fits on one machine. What breaks first?",
        answer: "The single ReentrantLock in ConnectionGraph and the users map. Once users are sharded, an edge touches two shards, so addUndirectedConnection needs to write both sides without a global lock. One option is to lock the two user ids in sorted order to avoid deadlock. The other is to write one side first and repair the other with a retry queue. BFS then makes network calls per level, so batch the neighbor lookups for a whole frontier and cap the depth.",
        level: "staff",
      },
    ],
  },
  title: "LinkedIn (Social Graph)",
  order: 28,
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
              <li><strong>Atomic Connection Establishing</strong>: Add both directions of a connection under one lock so writers never leave half an edge.</li>
              <li><strong>Degrees of Separation (Bidirectional BFS)</strong>: Shortest-path search that returns the number of hops between two profiles, or -1 when they are not connected.</li>
              <li><strong>Strategy Member Recommendations</strong>: Recommend secondary accounts sorted by shared mutual friendship counts.</li>
              <li><strong>Observer Event Notifications</strong>: Trigger real-time notifications to users when professional connections are set up successfully.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Intelligent NLP Job Matching Engines</strong>: Excludes deep parsing resume text blocks matching semantic enterprise requirements.</li>
              <li><strong>No Direct Real-Time Instant Messenger (Chat) System</strong>: Out-of-scope to manage live chat windows, TCP sockets, or multimedia file attachments.</li>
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
          <p>The graph stores users as adjacency sets and owns the observers that fire when a connection forms. A separate service walks the graph to compute degrees of separation, and recommendations are delegated to a swappable strategy. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
LinkedIn (Social Graph)  ·  UML Class Diagram
========================================================================================================

                                                  ┌────────────────────────────────────────────────────┐
                                                  │                  ConnectionGraph                   │
                                                  ├────────────────────────────────────────────────────┤
                                                  │ - users: Map<String, User>                         │
                                                  │ - observers: List<GraphObserver>                   │
                                                  │ - lock: ReentrantLock                              │
                                                  ├────────────────────────────────────────────────────┤
                                                  │ + addUser(u): void                                 │
                                                  │ + addUndirectedConnection(id1, id2): bool  «sync»  │
                                                  │ + getUser(id): User                                │
                                                  └──────────────────────────┬─────────────────────────┘
                                                                             │
                         ┌───────────────────────────────────────────────────┼───────────────────────────────────────────────────┐
                         │ stores (nodes)                                    │ recommends-via                                    │ notifies
                         ▼                                                   ▼                                                   ▼
  ┌────────────────────────────────────────────┐        ┌─────────────────────────────────────────┐        ┌──────────────────────────────────────────┐
  │                    User                    │        │               «interface»               │        │               «interface»                │
  ├────────────────────────────────────────────┤        │         RecommendationStrategy          │        │              GraphObserver               │
  │ - id, name: String                         │        ├─────────────────────────────────────────┤        ├──────────────────────────────────────────┤
  │ - connectionIds: Set<String>  «adjacency»  │        │ + recommend(userId, graph): List<User>  │        │ + onConnectionEstablished(u1, u2): void  │
  │ - skills: Set<String>                      │        └────────────────────△────────────────────┘        └─────────────────────△────────────────────┘
  ├────────────────────────────────────────────┤                             ┊                                                   ┊
  │ + addConnection(id): void                  │                             ┊                                                   ┊
  └────────────────────────────────────────────┘                             ┊                                                   ┊
                                                                  implements ┊                                                   ┊
                                                                             ┊                                                   ┊
                                                                             ┊                                                   ┊
                                                        ┌────────────────────┴────────────────────┐                   implements ┊
                                                        │ MutualConnectionsRecommendationStrategy │                              ┊
                                                        ├─────────────────────────────────────────┤                              ┊
                                                        │ + recommend(..): List<User>             │                              ┊
                                                        └─────────────────────────────────────────┘                              ┊
                                                                                                                                 ┊
                                                                                                                                 ┊
                                                                                                                ┌────────────────┴───────────────┐
                                                                                                                │        NetworkNotifier         │
                                                                                                                ├────────────────────────────────┤
                                                                                                                │ + onConnectionEstablished(..)  │
                                                                                                                └────────────────────────────────┘

  ┌───────────────────────────────────────────────────────────────┐
  │                   DegreeOfSeparationService                   │
  ├───────────────────────────────────────────────────────────────┤
  │ - graph: ConnectionGraph                                      │
  ├───────────────────────────────────────────────────────────────┤
  │ + getDegree(startId, targetId): int  «AHA bidirectional BFS»  │
  │ - searchLevel(queue, self, other): int                        │
  └───────────────────────────────────────────────────────────────┘
  ·· DegreeOfSeparationService reads ConnectionGraph (traversal separate from storage)

  AHA: bidirectional BFS meets in the middle: ~2·b^(d/2) vs b^d nodes. First time a new
  neighbor appears in the opposite frontier's visited map = shortest path, stop immediately.

  Legend:   ◆── owns    ──▶ recommends/notifies    △── implements interface
`} />
          <ul>
            <li><strong>Adjacency sets</strong>: each <code>User</code> keeps a set of connection ids, which is the compact adjacency-list representation that makes neighbour lookups O(1).</li>
            <li><strong>Traversal isolated from storage</strong>: <code>DegreeOfSeparationService</code> reads the graph but holds its own search state, keeping pathfinding separate from the data model.</li>
            <li><strong>Swappable recommendations</strong>: <code>RecommendationStrategy</code> isolates people-you-may-know logic, so mutual-connection and skill-based rankers can coexist.</li>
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
            <li><strong>Strategy Design Pattern (Recommendations)</strong>:
              Putting recommendations behind <code>RecommendationStrategy</code> keeps the graph unchanged when a skill-based strategy is added later. Only the mutual-connections strategy is implemented.
            </li>
            <li><strong>Observer Design Pattern (Connection Alerts)</strong>:
              <code>ConnectionGraph</code> calls its <code>GraphObserver</code> list after each new connection, so <code>NetworkNotifier</code> is the only code that knows how to announce it.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>User</code> and <code>ConnectionGraph</code> store the adjacency data, while <code>DegreeOfSeparationService</code> owns the search state such as queues and visited maps.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Bidirectional BFS & Mutual-Connection Ranking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The headline algorithm is finding the degree of separation between two people in a massive graph, done efficiently with bidirectional BFS. Recommendations are a second, simpler graph fold.</p>
          <h3>Why Search From Both Ends</h3>
          <p>A social graph fans out exponentially: with an average branching factor b, a one-directional BFS to depth d visits on the order of b to the power d nodes. Searching from both the source and the target and meeting in the middle visits only about two times b to the power d-over-two, which for the typical six-degrees graph is a dramatic reduction.</p>
          <ol>
            <li>Maintain two frontiers, one growing from the start and one from the target, each with its own visited map recording distance.</li>
            <li>Expand the frontiers one level at a time, alternating sides.</li>
            <li>The instant a newly discovered neighbour already appears in the opposite frontier&rsquo;s visited map, the two searches have met, and the answer is the sum of the two distances plus the connecting edge.</li>
          </ol>
          <p>The aha moment is the meeting condition. Because both sides advance level by level and distances are recorded as nodes are first seen, the first cross-over is guaranteed to be a shortest path, so the search can stop immediately.</p>
          <h3>Mutual-Connection Recommendations</h3>
          <p>People-you-may-know is a two-hop count. For each direct connection, scan its connections and tally every second-degree person who is neither you nor already a direct connection. Sorting those candidates by tally surfaces the people with the most friends in common, which is a cheap and surprisingly effective ranking.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Connection Degrees Resolution Workflow</h3>
          <ol>
            <li>Caller requests degrees: <code>getDegree(startId, targetId)</code>.</li>
            <li>Define double BFS search tracks: <code>queueStart</code> and <code>queueTarget</code>.</li>
            <li>Advance search step-by-step from both ends:
              <ol type="a">
                <li>If active frontier connects with visited items of target frontier, immediately sum depth counts and return total degree of separation.</li>
                <li>Otherwise, expand neighboring paths onto queues.</li>
              </ol>
            </li>
            <li>If queues empty without intersection, return -1.</li>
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
            Thousands of users may add connections and query relationships concurrently, so writers are serialised and readers are never blocked.
          </p>
          <ul>
            <li><strong>Thread-safe connection sets</strong>: In Java each <code>User</code> keeps its connections in a <code>ConcurrentHashMap.newKeySet()</code>, so BFS and recommendation scans iterate without blocking and never throw a concurrent modification error.</li>
            <li><strong>One lock for link writes</strong>: <code>addUndirectedConnection</code> takes a single <code>ReentrantLock</code> on the graph and appends both directions inside it. Observers are notified under that lock, and only when the edge is new. A self connection is rejected before the lock is taken.</li>
            <li><strong>Known limitation</strong>: Readers do not take the lock, so a search that runs between the two appends can see only one direction. The lock is also global, so a sharded graph would use per-user lock ordering instead.</li>
            <li><strong>Other blueprints</strong>: Python locks only the link write and leaves reads unlocked. TypeScript is single-threaded and needs no lock.</li>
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
          <p>Clean reference designs demonstrating bidirectional BFS pathfinding and mutual-connection recommendations in Java, TypeScript, and Python.</p>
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
          <p>A social graph is a graph-traversal design with pluggable ranking and event notifications, so it links to other graph, recommendation, and observer problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/25-search-engine-trie" className="content-internal-link">Search Engine with Trie</Link> is another data-structure-heavy design where ranking is a swappable strategy.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/37-discord-slack" className="content-internal-link">Discord / Slack</Link> models another large social system with real-time notifications.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> generalises the connection-event notifications into a full pipeline.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the recommendation algorithm swappable.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> notifies members when a connection is formed.</li>
          </ul>
        </div>
      ),
    },
  ],
};
