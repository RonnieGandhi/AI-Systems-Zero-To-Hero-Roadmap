"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Game Leaderboard (Skip List)";
export const summary = "Design a game leaderboard with O(log n) score updates, efficient top-K queries, nearby-rank window queries, and tie-breaking by timestamp.";
export const category = "Games";
export const difficulty = 3;
export const keyFocus = "Skip List Ordered Index, Rank Queries";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class ConcurrentLeaderboard {
    private final ConcurrentHashMap<String, PlayerScore> playerMap = new ConcurrentHashMap<>();
    private final ConcurrentSkipListSet<ScoreKey> sortedScores = new ConcurrentSkipListSet<>();

    public synchronized void updateScore(String playerId, double score) {
        long now = System.currentTimeMillis();
        PlayerScore existing = playerMap.get(playerId);
        // A repeat submit of the same score keeps the original timestamp, so the tie-break is not lost
        if (existing != null && existing.getScore() == score) return;
        if (existing != null) {
            // Remove old key from sorted set
            sortedScores.remove(new ScoreKey(existing.getScore(), existing.getTimestamp(), playerId));
            existing.setScore(score, now);
        } else {
            existing = new PlayerScore(playerId, score, now);
            playerMap.put(playerId, existing);
        }
        // Insert new key to sorted set
        sortedScores.add(new ScoreKey(score, now, playerId));
    }

    public synchronized int getRank(String playerId) {
        PlayerScore player = playerMap.get(playerId);
        if (player == null) return -1;

        ScoreKey key = new ScoreKey(player.getScore(), player.getTimestamp(), playerId);
        // headSet(key) is every key that sorts before this one, which means every player ranked higher.
        // ConcurrentSkipListSet keeps no subtree sizes, so size() walks that view and getRank is O(n).
        // An order-statistic skip list would make it O(log n).
        return sortedScores.headSet(key).size() + 1;
    }

    public List<LeaderboardEntry> getTopK(int k) {
        List<LeaderboardEntry> result = new ArrayList<>();
        int count = 0;
        int rank = 1;
        for (ScoreKey key : sortedScores) {
            if (count >= k) break;
            result.add(new LeaderboardEntry(key.getPlayerId(), key.getScore(), rank++));
            count++;
        }
        return result;
    }

    public List<LeaderboardEntry> getWindow(String playerId, int n) {
        PlayerScore target = playerMap.get(playerId);
        if (target == null) return Collections.emptyList();

        List<ScoreKey> all = new ArrayList<>(sortedScores);
        int targetIdx = -1;
        for (int i = 0; i < all.size(); i++) {
            if (all.get(i).getPlayerId().equals(playerId)) {
                targetIdx = i;
                break;
            }
        }

        if (targetIdx == -1) return Collections.emptyList();

        int start = Math.max(0, targetIdx - n);
        int end = Math.min(all.size() - 1, targetIdx + n);

        List<LeaderboardEntry> window = new ArrayList<>();
        for (int i = start; i <= end; i++) {
            ScoreKey key = all.get(i);
            window.add(new LeaderboardEntry(key.getPlayerId(), key.getScore(), i + 1));
        }
        return window;
    }

    public static class PlayerScore {
        private final String playerId;
        private double score;
        private long timestamp;

        public PlayerScore(String playerId, double score, long timestamp) {
            this.playerId = playerId;
            this.score = score;
            this.timestamp = timestamp;
        }

        public String getPlayerId() { return playerId; }
        public double getScore() { return score; }
        public long getTimestamp() { return timestamp; }

        public void setScore(double score, long timestamp) {
            this.score = score;
            this.timestamp = timestamp;
        }
    }

    public static class ScoreKey implements Comparable<ScoreKey> {
        private final double score;
        private final long timestamp;
        private final String playerId;

        public ScoreKey(double score, long timestamp, String playerId) {
            this.score = score;
            this.timestamp = timestamp;
            this.playerId = playerId;
        }

        public double getScore() { return score; }
        public long getTimestamp() { return timestamp; }
        public String getPlayerId() { return playerId; }

        @Override
        public int compareTo(ScoreKey other) {
            if (Double.compare(other.score, this.score) != 0) {
                // Descending score order
                return Double.compare(other.score, this.score);
            }
            if (this.timestamp != other.timestamp) {
                // Ascending timestamp order (tie-breaker: earlier is better)
                return Long.compare(this.timestamp, other.timestamp);
            }
            return this.playerId.compareTo(other.playerId);
        }

        @Override
        public boolean equals(Object o) {
            if (this == o) return true;
            if (o == null || getClass() != o.getClass()) return false;
            ScoreKey scoreKey = (ScoreKey) o;
            return Double.compare(scoreKey.score, score) == 0 &&
                    timestamp == scoreKey.timestamp &&
                    playerId.equals(scoreKey.playerId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(score, timestamp, playerId);
        }
    }

    public static class LeaderboardEntry {
        private final String playerId;
        private final double score;
        private final int rank;

        public LeaderboardEntry(String playerId, double score, int rank) {
            this.playerId = playerId;
            this.score = score;
            this.rank = rank;
        }

        public String getPlayerId() { return playerId; }
        public double getScore() { return score; }
        public int getRank() { return rank; }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== GAME LEADERBOARD DEMO (JAVA) ===");
        ConcurrentLeaderboard leaderboard = new ConcurrentLeaderboard();
        
        // Update scores
        leaderboard.updateScore("ApexPredator", 9850);
        leaderboard.updateScore("ShadowSlayer", 8600);
        leaderboard.updateScore("CyberPunk", 8600); // Equal score, later timestamp (ranks lower)
        leaderboard.updateScore("PixelKing", 7200);
        
        System.out.println("Initial Top 3 Players:");
        for (ConcurrentLeaderboard.LeaderboardEntry entry : leaderboard.getTopK(3)) {
            System.out.println("Rank #" + entry.getRank() + ": " + entry.getPlayerId() + " - Score: " + entry.getScore());
        }
        
        System.out.println("\\nRank of CyberPunk: " + leaderboard.getRank("CyberPunk"));
        System.out.println("Rank of ShadowSlayer: " + leaderboard.getRank("ShadowSlayer"));
        int rankBefore = leaderboard.getRank("ShadowSlayer");
        leaderboard.updateScore("ShadowSlayer", 8600);
        System.out.println("Repeat submit keeps ShadowSlayer rank: " + (leaderboard.getRank("ShadowSlayer") == rankBefore));
        
        System.out.println("\\nRetrieving window around ShadowSlayer (Radius 1):");
        for (ConcurrentLeaderboard.LeaderboardEntry entry : leaderboard.getWindow("ShadowSlayer", 1)) {
            System.out.println("Rank #" + entry.getRank() + ": " + entry.getPlayerId() + " - Score: " + entry.getScore());
        }
        
        System.out.println("\\nUpdating CyberPunk score to 9900...");
        leaderboard.updateScore("CyberPunk", 9900);
        System.out.println("New Top 3 Players:");
        for (ConcurrentLeaderboard.LeaderboardEntry entry : leaderboard.getTopK(3)) {
            System.out.println("Rank #" + entry.getRank() + ": " + entry.getPlayerId() + " - Score: " + entry.getScore());
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface LeaderboardEntry {
  playerId: string;
  score: number;
  rank: number;
}

export class ScoreKey {
  constructor(
    public score: number,
    public timestamp: number,
    public playerId: string
  ) {}

  public compareTo(other: ScoreKey): number {
    if (other.score !== this.score) {
      return other.score - this.score; // Descending score
    }
    if (this.timestamp !== other.timestamp) {
      return this.timestamp - other.timestamp; // Ascending timestamp (earlier first)
    }
    return this.playerId.localeCompare(other.playerId);
  }
}

export class SkipListLeaderboard {
  private playerMap = new Map<string, { score: number; timestamp: number }>();
  private sortedKeys: ScoreKey[] = [];

  public updateScore(playerId: string, score: number): void {
    const now = Date.now();
    const existing = this.playerMap.get(playerId);
    // A repeat submit of the same score keeps the original timestamp, so the tie-break is not lost
    if (existing && existing.score === score) return;
    
    if (existing) {
      // Remove old key
      this.sortedKeys = this.sortedKeys.filter(
        k => !(k.playerId === playerId && k.score === existing.score && k.timestamp === existing.timestamp)
      );
    }
    
    this.playerMap.set(playerId, { score, timestamp: now });
    const newKey = new ScoreKey(score, now, playerId);
    
    // Binary search finds the slot in O(log n), but splice then shifts O(n) elements, so an update is O(n)
    let low = 0;
    let high = this.sortedKeys.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (newKey.compareTo(this.sortedKeys[mid]) < 0) {
        high = mid;
      } else {
        low = mid + 1;
      }
    }
    this.sortedKeys.splice(low, 0, newKey);
  }

  public getRank(playerId: string): number {
    const existing = this.playerMap.get(playerId);
    if (!existing) return -1;
    
    const index = this.sortedKeys.findIndex(
      k => k.playerId === playerId && k.score === existing.score && k.timestamp === existing.timestamp
    );
    return index !== -1 ? index + 1 : -1;
  }

  public getTopK(k: number): LeaderboardEntry[] {
    return this.sortedKeys.slice(0, k).map((key, idx) => ({
      playerId: key.playerId,
      score: key.score,
      rank: idx + 1,
    }));
  }

  public getWindow(playerId: string, n: number): LeaderboardEntry[] {
    const existing = this.playerMap.get(playerId);
    if (!existing) return [];
    
    const index = this.sortedKeys.findIndex(
      k => k.playerId === playerId && k.score === existing.score && k.timestamp === existing.timestamp
    );
    if (index === -1) return [];
    
    const start = Math.max(0, index - n);
    const end = Math.min(this.sortedKeys.length - 1, index + n);
    
    const windowEntries: LeaderboardEntry[] = [];
    for (let i = start; i <= end; i++) {
      windowEntries.push({
        playerId: this.sortedKeys[i].playerId,
        score: this.sortedKeys[i].score,
        rank: i + 1,
      });
    }
    return windowEntries;
  }
}

export function runDemo(): void {
  console.log("=== GAME LEADERBOARD DEMO (TYPESCRIPT) ===");
  const leaderboard = new SkipListLeaderboard();
  
  leaderboard.updateScore("ApexPredator", 9850);
  leaderboard.updateScore("ShadowSlayer", 8600);
  leaderboard.updateScore("CyberPunk", 8600); // Equal score, later timestamp (ranks lower)
  leaderboard.updateScore("PixelKing", 7200);
  
  console.log("Initial Top 3 Players:");
  leaderboard.getTopK(3).forEach(entry => {
    console.log("Rank #" + entry.rank + ": " + entry.playerId + " - Score: " + entry.score);
  });
  
  console.log("\\nRank of CyberPunk: " + leaderboard.getRank("CyberPunk"));
  console.log("Rank of ShadowSlayer: " + leaderboard.getRank("ShadowSlayer"));
  const rankBefore = leaderboard.getRank("ShadowSlayer");
  leaderboard.updateScore("ShadowSlayer", 8600);
  console.log("Repeat submit keeps ShadowSlayer rank: " + (leaderboard.getRank("ShadowSlayer") === rankBefore));
  
  console.log("\\nRetrieving window around ShadowSlayer (Radius 1):");
  leaderboard.getWindow("ShadowSlayer", 1).forEach(entry => {
    console.log("Rank #" + entry.rank + ": " + entry.playerId + " - Score: " + entry.score);
  });
  
  console.log("\\nUpdating CyberPunk score to 9900...");
  leaderboard.updateScore("CyberPunk", 9900);
  console.log("New Top 3 Players:");
  leaderboard.getTopK(3).forEach(entry => {
    console.log("Rank #" + entry.rank + ": " + entry.playerId + " - Score: " + entry.score);
  });
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import bisect
from typing import List, Dict, Any

class ScoreKey:
    def __init__(self, score: float, timestamp: int, player_id: str):
        self.score = score
        self.timestamp = timestamp
        self.player_id = player_id

    # Custom comparative functions to sort: DESC score, then ASC timestamp, then ASC player_id
    def __lt__(self, other: 'ScoreKey') -> bool:
        if self.score != other.score:
            return self.score > other.score  # Reversed for descending order
        if self.timestamp != other.timestamp:
            return self.timestamp < other.timestamp
        return self.player_id < other.player_id

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, ScoreKey):
            return False
        return (self.score == other.score and 
                self.timestamp == other.timestamp and 
                self.player_id == other.player_id)

class Leaderboard:
    def __init__(self):
        self.player_map = {}  # player_id -> (score, timestamp)
        self.sorted_keys = []  # List[ScoreKey] (maintained in sorted order)

    def update_score(self, player_id: str, score: float):
        now = int(time.time() * 1000)
        if player_id in self.player_map:
            old_score, old_ts = self.player_map[player_id]
            # A repeat submit of the same score keeps the original timestamp, so the tie-break is not lost
            if old_score == score:
                return
            old_key = ScoreKey(old_score, old_ts, player_id)
            # Remove old key
            for idx, k in enumerate(self.sorted_keys):
                if k == old_key:
                    self.sorted_keys.pop(idx)
                    break
        
        self.player_map[player_id] = (score, now)
        new_key = ScoreKey(score, now, player_id)
        
        # bisect finds the slot in O(log n), but the list insert shifts O(n) elements, so an update is O(n)
        bisect.insort(self.sorted_keys, new_key)

    def get_rank(self, player_id: str) -> int:
        if player_id not in self.player_map:
            return -1
        score, ts = self.player_map[player_id]
        key = ScoreKey(score, ts, player_id)
        
        for idx, k in enumerate(self.sorted_keys):
            if k == key:
                return idx + 1
        return -1

    def get_top_k(self, k: int) -> List[Dict[str, Any]]:
        return [
            {
                "player_id": key.player_id,
                "score": key.score,
                "rank": idx + 1
            }
            for idx, key in enumerate(self.sorted_keys[:k])
        ]

    def get_window(self, player_id: str, n: int) -> List[Dict[str, Any]]:
        if player_id not in self.player_map:
            return []
        score, ts = self.player_map[player_id]
        key = ScoreKey(score, ts, player_id)
        
        target_idx = -1
        for idx, k in enumerate(self.sorted_keys):
            if k == key:
                target_idx = idx
                break
                
        if target_idx == -1:
            return []
            
        start = max(0, target_idx - n)
        end = min(len(self.sorted_keys) - 1, target_idx + n)
        
        window = []
        for i in range(start, end + 1):
            k = self.sorted_keys[i]
            window.append({
                "player_id": k.player_id,
                "score": k.score,
                "rank": i + 1
            })
        return window

if __name__ == '__main__':
    print("=== GAME LEADERBOARD DEMO (PYTHON) ===")
    leaderboard = Leaderboard()
    
    leaderboard.update_score("ApexPredator", 9850)
    leaderboard.update_score("ShadowSlayer", 8600)
    leaderboard.update_score("CyberPunk", 8600)  # Equal score, later timestamp (ranks lower)
    leaderboard.update_score("PixelKing", 7200)
    
    print("Initial Top 3 Players:")
    for entry in leaderboard.get_top_k(3):
        print("Rank #" + str(entry["rank"]) + ": " + entry["player_id"] + " - Score: " + str(entry["score"]))
        
    print("\\nRank of CyberPunk: " + str(leaderboard.get_rank("CyberPunk")))
    print("Rank of ShadowSlayer: " + str(leaderboard.get_rank("ShadowSlayer")))
    rank_before = leaderboard.get_rank("ShadowSlayer")
    leaderboard.update_score("ShadowSlayer", 8600)
    print("Repeat submit keeps ShadowSlayer rank: " + str(leaderboard.get_rank("ShadowSlayer") == rank_before).lower())
    
    print("\\nRetrieving window around ShadowSlayer (Radius 1):")
    for entry in leaderboard.get_window("ShadowSlayer", 1):
        print("Rank #" + str(entry["rank"]) + ": " + entry["player_id"] + " - Score: " + str(entry["score"]))
        
    print("\\nUpdating CyberPunk score to 9900...")
    leaderboard.update_score("CyberPunk", 9900)
    print("New Top 3 Players:")
    for entry in leaderboard.get_top_k(3):
        print("Rank #" + str(entry["rank"]) + ": " + entry["player_id"] + " - Score: " + str(entry["score"]))
`;

export const content: ProblemContent = {
  slug: "96-leaderboard-games",
  quickCard: {
    kind: "lld",
    entities: [
      "ConcurrentLeaderboard",
      "PlayerScore",
      "ScoreKey",
      "LeaderboardEntry",
    ],
    patterns: [
      { pattern: "Composite Key", where: "`ScoreKey` orders by score descending, then earlier timestamp, then player id, giving a total order." },
      { pattern: "Skip list index", where: "`ConcurrentSkipListSet<ScoreKey>` keeps rank order with logarithmic inserts and removes." },
      { pattern: "Dual index", where: "`playerMap` answers one player's score in O(1) while `sortedScores` holds rank order, and `updateScore()` changes both under one lock." },
    ],
    keyIdea: "Run two indexes and update them together. A hash map from player to current score answers lookups in O(1), and a sorted set of composite keys holds rank order. An update reads the old value, removes the stale key, inserts the new key, then overwrites the map.",
    hazard: "The map and the sorted set drifting apart, which yields wrong ranks. `updateScore()` is `synchronized` and removes the old `ScoreKey` before adding the new one, so a stale key never survives.",
    extensions: [
      "Make `getRank()` truly O(log n) by storing subtree sizes in the skip list nodes.",
      "Swap the comparator through a Strategy for lowest-time-wins boards.",
      "Back the board with a Redis sorted set once one process cannot hold every player.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Some boards are lowest time wins. What do you touch?",
        answer: "The ordering lives only in ScoreKey.compareTo, where the score comparison is written as other against this for descending order. For a time board I would pass a comparator into ConcurrentLeaderboard and give ScoreKey a comparator based constructor, or hold two key classes behind one interface. updateScore, getRank and getTopK stay unchanged because they only rely on the sorted set. The cost is that a board's comparator must never change after players exist, otherwise the stored keys no longer sit in the right order and remove calls silently miss.",
        level: "senior",
      },
      {
        question: "Why does updateScore remove the old key before it changes the PlayerScore?",
        answer: "The old ScoreKey is rebuilt from existing.getScore and existing.getTimestamp, and the sorted set finds it through compareTo. If setScore ran first, the rebuilt key would hold the new values and remove would miss, leaving a ghost key that no map entry can ever delete. So the order is remove old key, setScore, add new key. The whole thing sits inside the synchronized method so no other writer can interleave between those steps.",
        level: "senior",
      },
      {
        question: "getTopK takes no lock. What can a caller see while updateScore runs?",
        answer: "updateScore removes the old key and later adds the new one, and the skip list iterator is weakly consistent. A concurrent getTopK can briefly miss the player or catch the player at both positions. getWindow copies the set and then searches it, so it can return an empty list if the key vanished between steps. I would take the same lock for reads, or use a read write lock, or publish an immutable snapshot after each update. The cost of the snapshot is a copy per write, which is poor for a hot board.",
        level: "staff",
      },
      {
        question: "getRank is O(n). How would you make it O(log n) and what does it cost?",
        answer: "getRank calls sortedScores.headSet(key).size(), which walks every higher key because ConcurrentSkipListSet stores no subtree sizes. I would replace the set with an order statistic structure, either a skip list with span counts per link or a balanced tree with size per node, keyed by ScoreKey. Then rank is a sum of sizes along the search path. The cost is a hand written structure, and the concurrent version is hard, so it would live behind the existing synchronized methods and give up lock free reads.",
        level: "staff",
      },
      {
        question: "A player posts the same score again. What happens to their rank?",
        answer: "Nothing changes. updateScore returns early when existing.getScore equals the new score, so the stored timestamp and the ScoreKey stay as they were and the player keeps the tie break they earned. A real change still takes a fresh timestamp, so a player who drops and later returns to a score queues behind others who reached it first. Two updates in one millisecond tie on time and fall back to playerId, so a test needs an injected clock to make timestamps exact.",
        level: "senior",
      },
      {
        question: "How do you test the tie break and the no ghost key rule?",
        answer: "For the tie break, give ShadowSlayer and CyberPunk the same score with different timestamps from an injected clock, and assert getRank puts the earlier one first, then check the same pair with equal timestamps falls back to playerId. For the ghost key rule, run eight threads over ten player ids with many updates each, join, and assert getTopK returns exactly ten distinct ids. Removing synchronized from updateScore makes that assertion fail, so it exercises the real guard.",
        level: "senior",
      },
      {
        question: "Concurrent games add points to a total. What breaks in updateScore?",
        answer: "updateScore stores whatever absolute score it is given, so a caller who reads the total and sends back total plus points can lose an update when two callers do it together. The lock protects the index pair, not the read modify write that happens outside it. I would add an addPoints method inside ConcurrentLeaderboard that reads existing.getScore and writes the sum under the same monitor. The cost is a second write path that must share all the key handling, so it should call a private method that updateScore also uses.",
        level: "staff",
      },
      {
        question: "The board must serve many game servers. Why not just keep this class and add more nodes?",
        answer: "Each node would hold its own playerMap and sortedScores, so two servers disagree on rank, and the synchronized monitor protects only one JVM. The class does not shard, since rank needs a global order. I would move the data into a shared sorted store where adding a score and incrementing are atomic on the server, and keep ConcurrentLeaderboard as the in process model for tests and for a per region cache. The cost is a network round trip per update and rank that is eventually consistent for cached reads.",
        level: "staff",
      },
    ],
  },
  title: "Game Leaderboard (Skip List)",
  order: 96,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Dynamic Rank Updates</strong>: Support score changes for any player with efficient <code>O(log n)</code> updates, reflecting instantly on rank listings.</li>
              <li><strong>Efficient Top-K Queries</strong>: Maintain sorted indexes to retrieve the top <code>K</code> players in <code>O(K)</code> time without sorting the entire dataset.</li>
              <li><strong>Tie-Breaking Timestamp Logic</strong>: If multiple players hold identical scores, the player who reached the score <strong>first</strong> is prioritized with the higher rank.</li>
              <li><strong>Nearby-Rank Window Queries</strong>: Retrieve a slice of the leaderboard centered on a target player (e.g., the target player plus the <code>N</code> ranks above and <code>N</code> ranks below).</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Leaderboard Skip List Architecture",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A concurrent leaderboard pairs a hash map from player to current score with a sorted skip-list set of composite score keys, letting the Java blueprint update in logarithmic time and read the top K in O(K). Rank and window lookups scan the set, so they are linear. The result is returned as leaderboard entries. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Game Leaderboard  ·  UML Class Diagram
========================================================================================================================

                                   ┌────────────────────────────────────────────────────────────┐
                                   │                   ConcurrentLeaderboard                    │
                                   ├────────────────────────────────────────────────────────────┤
                                   │ - playerMap: ConcurrentHashMap<String, PlayerScore>        │
                                   │ - sortedScores: ConcurrentSkipListSet<ScoreKey>            │
                                   ├────────────────────────────────────────────────────────────┤
                                   │ + updateScore(playerId, score)  «AHA update both indexes»  │
                                   │ + getRank(id)  getTopK(k)  getWindow(id, n)                │
                                   └──────────────────────────────┬─────────────────────────────┘
                                                                  │
                    ┌─────────────────────────────────────────────┴─┬───────────────────────────────────────────┐
                    │ O(1) lookup                                   │ sorted order                              │ returns
                    ▼                                               ▼                                           ▼
  ┌───────────────────────────────────┐      ┌────────────────────────────────────────────┐      ┌─────────────────────────────┐
  │            PlayerScore            │      │                  ScoreKey                  │      │      LeaderboardEntry       │
  ├───────────────────────────────────┤      ├────────────────────────────────────────────┤      ├─────────────────────────────┤
  │ - playerId: String                │      │ - score: double  timestamp: long           │      │ - playerId: String          │
  │ - score: double  timestamp: long  │      │ - playerId: String                         │      │ - score: double  rank: int  │
  ├───────────────────────────────────┤      ├────────────────────────────────────────────┤      └─────────────────────────────┘
  │ + setScore(score, timestamp)      │      │ + compareTo(other)  «AHA composite order»  │
  └───────────────────────────────────┘      └────────────────────────────────────────────┘

  AHA: TWO indexes, one update. Map gives O(1) 'what is X's score'; sorted set gives rank order. updateScore() fixes BOTH:
       read old -> remove old key from sorted set -> insert new key -> overwrite map. Drift between them = wrong ranks.
  Composite key = score DESC, then timestamp ASC (earlier wins ties), then id. Total order => stable, reproducible ranks.
  top-K reads the front K (O(K)). Rank and window find the player by scanning (O(n)) here, and a size-augmented skip list would make rank O(log n).

  Legend:   ──▶ association    composite key = (score, ts, id)    skip list = probabilistic O(log n) index
`} />
          <ul>
            <li><strong>ConcurrentLeaderboard</strong>: Owns the two indexes and exposes updateScore, getRank, getTopK, and getWindow.</li>
            <li><strong>PlayerScore and ScoreKey</strong>: The hash-map value for O(1) lookup, and the sorted composite key that encodes score, timestamp, and id ordering.</li>
            <li><strong>LeaderboardEntry</strong>: The denormalized result carrying player, score, and computed rank.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Dual Index, Composite Key Ordering & Window Slicing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A leaderboard must answer two very different questions quickly: where does one player stand, and who are the top players. A single structure cannot do both well, so the design keeps two indexes that are updated together.</p>
          <h3>The Dual Index</h3>
          <p>A hash map from player id to current score gives O(1) access to any player's latest value, while a sorted set of score keys keeps everyone in rank order. The aha moment is that an update must touch both: read the old value from the map, remove its stale key from the sorted set, then insert the new key and overwrite the map. Keeping the two in lockstep is what lets rank queries stay correct after every score change.</p>
          <h3>Composite Key Ordering</h3>
          <p>Ties are not left to chance. The sort key compares by score descending first, then by timestamp ascending so the player who reached a score earlier ranks higher, and finally by player id to guarantee a total order. Because the comparator is deterministic and total, no two entries ever compare equal by accident, which keeps the sorted structure stable and ranks reproducible.</p>
          <h3>Top-K And Window Slicing</h3>
          <p>With entries already in order, top-K is just reading the first K from the front in O(K). A nearby-rank window finds the target's index, then slices N entries on each side, clamping at the ends of the board. The blueprint finds the player with a linear scan. A production implementation augments skip-list nodes with subtree sizes so both the rank count and the window offset resolve in logarithmic time instead.</p>
          <h3>What Each Operation Costs In The Blueprint</h3>
          <ul>
            <li><strong>Java</strong>: <code>updateScore()</code> is <code>O(log n)</code> because the skip list removes and inserts in logarithmic time. <code>getTopK()</code> is <code>O(K)</code>. <code>getRank()</code> is <code>O(n)</code> because <code>headSet(key).size()</code> walks every higher ranked key, and <code>getWindow()</code> is <code>O(n)</code> because it copies the whole set into a list before searching it.</li>
            <li><strong>TypeScript and Python</strong>: the sorted array or list is found by binary search in <code>O(log n)</code>, but removing the old key and inserting the new one both shift elements, so an update is <code>O(n)</code>. <code>getRank()</code> and <code>getWindow()</code> scan for the player and are <code>O(n)</code>, while the top K is <code>O(K)</code>.</li>
          </ul>
          <p>Java has no cheap logarithmic rank for this structure, since <code>ConcurrentSkipListSet</code> stores no subtree sizes. Getting there means writing an order-statistic skip list or a balanced tree with size counts, which is an extension and not part of the blueprint.</p>
          <ol>
            <li>On update, remove the old key, insert the new key, and refresh the map.</li>
            <li>Order by score descending, then earliest timestamp, then id.</li>
            <li>Read the front K entries for top-K in O(K).</li>
            <li>Locate the player, then slice N neighbors on each side for the window.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Composite Key Pattern</strong>: Bundles multiple sorting metrics (score, timestamp, playerId) into a single comparable key to enforce deterministic natural sorting.</li>
            <li><strong>Index Multi-Leveling (Skip List)</strong>: In the Java blueprint, <code>ConcurrentSkipListSet</code> uses probabilistic node heights to build skip links, which finds, inserts and removes keys in logarithmic time. The TypeScript and Python blueprints use a sorted array or list instead.</li>
            <li><strong>Order-Statistic Tree Expansion (extension, not implemented)</strong>: Augmenting index nodes with subtree sizes would make rank retrieval an <code>O(log n)</code> operation. The blueprint does not do this, so <code>getRank()</code> counts the higher ranked keys in <code>O(n)</code>.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Score Update &amp; Re-indexing Workflow</h3>
          <ol>
            <li><strong>Lookup Player</strong>: Query <code>PlayerMap</code> to verify if the player has an existing score record. If the stored score equals the new one, return without touching either index so the original timestamp survives.</li>
            <li><strong>Index Invalidation</strong>: If present, extract the previous composite key and remove the matching node from the <code>SkipListIndex</code>.</li>
            <li><strong>Generate New Key</strong>: Record the changed score and capture the current timestamp. Instantiated as the new composite key.</li>
            <li><strong>Sorted Insertion</strong>: Traverse down skip list layers. Insert new node at random height and repair pointer tracks in <code>O(log n)</code>.</li>
            <li><strong>Rank Resolution</strong>: <code>getRank()</code> counts the keys that sort before the player's key. The blueprint walks them, so this step is <code>O(n)</code>. With subtree sizes stored in the nodes it would add up a few counts instead and take <code>O(log n)</code>.</li>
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
          <h3>Shared State And Who Touches It</h3>
          <p>
            The leaderboard owns two pieces of mutable state that must always agree. <code>playerMap</code> maps a player id to a <code>PlayerScore</code>, and <code>sortedScores</code> holds the <code>ScoreKey</code> values that define rank order. <code>updateScore()</code> writes both, and it also mutates the existing <code>PlayerScore</code> in place through <code>setScore()</code>. <code>getRank()</code>, <code>getTopK()</code> and <code>getWindow()</code> only read. The Java blueprint stores the two indexes in <code>ConcurrentHashMap</code> and <code>ConcurrentSkipListSet</code>, while the TypeScript and Python blueprints use a plain <code>Map</code> or <code>dict</code> plus a plain sorted array or list.
          </p>
          <h3>Races The Design Must Prevent</h3>
          <ul>
            <li><strong>Ghost key from a double update</strong>: two request threads post a new score for <code>CyberPunk</code> at the same moment. Both find the same old key, both remove it, and each inserts its own new key. The sorted set now holds two keys for one player, so the player appears twice in the top K while the map remembers only the last score.</li>
            <li><strong>Double first insert</strong>: two threads see no record for a brand new player. Each builds a <code>PlayerScore</code>, the second <code>put</code> overwrites the first, and both keys are still added, which leaves one key that no map entry can ever remove.</li>
            <li><strong>Stale position in the Python list</strong>: one thread finds the old key at some index while another thread inserts a key ahead of it. The first thread then pops that index and removes the wrong player, or a concurrent <code>insort</code> lands at a stale position and breaks the sort order.</li>
          </ul>
          <h3>The Guard Each Blueprint Uses</h3>
          <p>
            In Java, <code>updateScore()</code> and <code>getRank()</code> are declared <code>synchronized</code>, so they take the monitor of the leaderboard object and run one at a time. That turns remove old key, change score, and add new key into one critical section, which is exactly what stops the ghost key race. The concurrent collections are not what protects the pair of indexes. Each of their calls is thread safe on its own, but two safe calls in a row are still not atomic together, and the monitor is what makes them atomic. The cost is that every writer queues behind a single lock, so write throughput does not grow with core count.
          </p>
          <p>
            In TypeScript there is no lock because the code runs on one event loop thread and none of the methods contains an <code>await</code>, so each call finishes before the next one starts. The guard is free, but it is fragile. Making <code>updateScore()</code> async, or yielding between the <code>filter</code> and the <code>splice</code>, would let a reader see the half updated state. It also covers one process only, because Worker threads and extra Node processes each hold their own copy of the board.
          </p>
          <p>
            The Python blueprint has no lock at all. The GIL makes a single bytecode atomic, but <code>update_score()</code> is a scan, a <code>pop</code>, a dict write and an <code>insort</code> that calls the Python level <code>__lt__</code>, and the interpreter can switch threads between any of those steps. As written it is safe for one thread only. A production port wraps all four public methods in one <code>threading.RLock</code>, which is the Python equivalent of the Java <code>synchronized</code>.
          </p>
          <h3>What The Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Unlocked reads in Java</strong>: <code>getTopK()</code> and <code>getWindow()</code> take no lock, and the skip list iterator is weakly consistent. An update removes the old key before it adds the new one, so a concurrent top K can briefly miss the player, or see the player at both the old and the new position. <code>getWindow()</code> copies the set into a list and then searches it, so it can return an empty list or ranks that are off by one. A <code>getRank()</code> result and a <code>getTopK()</code> result are also separate snapshots and need not agree. The fix is to take the same lock on reads, use a read write lock so readers share it, or publish an immutable snapshot.</li>
            <li><strong>Absolute score overwrite</strong>: <code>updateScore()</code> stores whatever score it is given and the last writer wins. If a caller reads a total and sends back total plus points, two such callers lose one of the updates. A production system uses an atomic increment such as Redis <code>ZINCRBY</code>, or a version check that rejects a stale write.</li>
            <li><strong>One process only</strong>: two game servers each holding their own leaderboard will disagree. The production answer is a shared store such as a Redis sorted set, where <code>ZADD</code> and <code>ZINCRBY</code> are atomic on the server.</li>
            <li><strong>Timestamp precision</strong>: the tie-break timestamp is read inside the update from a millisecond wall clock. Two updates in the same millisecond tie and fall back to player id, and a clock adjustment can make a later update look earlier. A monotonic sequence number from the store is a safer tie-break.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>
            Start eight threads that each call <code>updateScore()</code> a thousand times across the same ten player ids, join them, and assert that <code>getTopK()</code> returns exactly ten entries with ten distinct ids. With <code>synchronized</code> removed from <code>updateScore()</code>, ghost keys leave more than ten entries. The same shape works in Python by asserting <code>len(sorted_keys) == len(player_map)</code> and that the list is still sorted, and shrinking <code>sys.setswitchinterval</code> to a tiny value makes the unguarded blueprint fail quickly.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating composite score keys, sorted skip lists, dynamic rank lookup, and sliding rank windows in Java, TypeScript, and Python.</p>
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
          <p>A leaderboard keeps a live sorted structure for fast rank, top-K, and window queries with deterministic tie-breaking, so it connects to ranking, aggregation, and metrics designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/100-search-ranking" className="content-internal-link">Search Ranking</Link> shares ordered top-K retrieval over scored items.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares high-throughput score updates and queries.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/82-tinder-advanced" className="content-internal-link">Tinder (Advanced)</Link> shares score-ranked candidate ordering.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the comparator for different ranking and tie-break rules.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns</Link> power sorted-set leaderboards at production scale.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator Types
interface SimPlayer {
  id: string;
  score: number;
  timestamp: number; // millisecond timestamp
  levelHeight: number; // skip list visual height (1 to 4)
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  const [players, setPlayers] = useState<SimPlayer[]>([
    { id: "ApexPredator", score: 9850, timestamp: 1716200000000, levelHeight: 4 },
    { id: "ShadowSlayer", score: 8600, timestamp: 1716201000000, levelHeight: 2 },
    { id: "CyberPunk", score: 8600, timestamp: 1716202000000, levelHeight: 1 }, // Equal score, later timestamp (ranks lower)
    { id: "PixelKing", score: 7200, timestamp: 1716200500000, levelHeight: 3 },
    { id: "SpeedRunner", score: 6500, timestamp: 1716203000000, levelHeight: 2 },
    { id: "Valkyrie", score: 5400, timestamp: 1716201500000, levelHeight: 1 }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Concurrent Skip List index initialized.", type: "info" },
    { time: "13:50:02", message: "Loaded 6 default player scores.", type: "info" }
  ]);

  // Input forms
  const [newPlayerId, setNewPlayerId] = useState("");
  const [newScore, setNewScore] = useState<number>(7000);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>("CyberPunk");
  const [windowSizeN, setWindowSizeN] = useState<number>(1);
  const [searchId, setSearchId] = useState<string>("");
  const [searchedRank, setSearchedRank] = useState<number | null>(null);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Sort function matching composite rules: Score DESC, Timestamp ASC, PlayerID ASC
  const sortedPlayers = useMemo(() => {
    return [...players].sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (a.timestamp !== b.timestamp) {
        return a.timestamp - b.timestamp;
      }
      return a.id.localeCompare(b.id);
    });
  }, [players]);

  const handleUpdateScore = (id: string, score: number) => {
    if (!id.trim()) {
      addLog("Invalid Player ID.", "warn");
      return;
    }

    const now = Date.now();
    const existing = players.find(p => p.id.toLowerCase() === id.toLowerCase());

    if (existing) {
      // Update score and refresh timestamp to simulate new record
      setPlayers(prev => prev.map(p => {
        if (p.id.toLowerCase() === id.toLowerCase()) {
          addLog(`Updated score of player '${p.id}' from ${p.score} to ${score}. Timestamp updated.`, "success");
          return { ...p, score, timestamp: now };
        }
        return p;
      }));
    } else {
      // Insert new player with random levelHeight for skip list visualization
      const randomHeight = Math.floor(Math.random() * 4) + 1;
      const newPlayer: SimPlayer = {
        id,
        score,
        timestamp: now,
        levelHeight: randomHeight
      };
      setPlayers(prev => [...prev, newPlayer]);
      addLog(`Registered new player '${id}' with score ${score} (Visual Skip List height: ${randomHeight}).`, "success");
    }
  };

  const handleSimulateActivity = () => {
    if (players.length === 0) return;

    // Choose a random player and bump their score
    const idx = Math.floor(Math.random() * players.length);
    const target = players[idx];
    const bumpAmount = Math.floor(Math.random() * 1200) + 300;
    const newScoreValue = target.score + bumpAmount;

    addLog(`🎲 Simulating tournament match: '${target.id}' scored a victory!`, "info");
    handleUpdateScore(target.id, newScoreValue);
  };

  const handleReset = () => {
    setPlayers([
      { id: "ApexPredator", score: 9850, timestamp: 1716200000000, levelHeight: 4 },
      { id: "ShadowSlayer", score: 8600, timestamp: 1716201000000, levelHeight: 2 },
      { id: "CyberPunk", score: 8600, timestamp: 1716202000000, levelHeight: 1 },
      { id: "PixelKing", score: 7200, timestamp: 1716200500000, levelHeight: 3 },
      { id: "SpeedRunner", score: 6500, timestamp: 1716203000000, levelHeight: 2 },
      { id: "Valkyrie", score: 5400, timestamp: 1716201500000, levelHeight: 1 }
    ]);
    setSelectedPlayerId("CyberPunk");
    setSearchedRank(null);
    setSearchId("");
    addLog("Leaderboard database reset to initial values.", "info");
  };

  // Window query calculation
  const windowResults = useMemo(() => {
    const idx = sortedPlayers.findIndex(p => p.id.toLowerCase() === selectedPlayerId.toLowerCase());
    if (idx === -1) return [];

    const start = Math.max(0, idx - windowSizeN);
    const end = Math.min(sortedPlayers.length - 1, idx + windowSizeN);

    const result = [];
    for (let i = start; i <= end; i++) {
      result.push({
        player: sortedPlayers[i],
        rank: i + 1,
        isTarget: i === idx
      });
    }
    return result;
  }, [sortedPlayers, selectedPlayerId, windowSizeN]);

  const handleSearchRank = () => {
    if (!searchId.trim()) return;
    const idx = sortedPlayers.findIndex(p => p.id.toLowerCase() === searchId.toLowerCase());
    if (idx === -1) {
      setSearchedRank(-1);
      addLog(`Search failed: player '${searchId}' not found.`, "warn");
    } else {
      setSearchedRank(idx + 1);
      addLog(`Resolved rank for player '${sortedPlayers[idx].id}': Rank #${idx + 1}.`, "info");
    }
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Header Panel */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#6366f1" }}>❖</span> Logarithmic Game Leaderboard Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Real-time score updates, composite tie-breakers, and visual multi-level index skip lists.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleSimulateActivity} style={{
            background: "linear-gradient(135deg, #6366f1, #4f46e5)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>🎲 Run Match Simulation</button>
          <button onClick={handleReset} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Data</button>
        </div>
      </div>

      {/* Visual Skip List Representation */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.95rem", color: "#6366f1", margin: "0 0 16px 0", fontWeight: 650 }}>📊 Skip List Multi-Level Index Visualizer</h3>

        {/* Render Skip List levels */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {[3, 2, 1, 0].map(level => {
            // Find nodes present at this level
            const levelNodes = sortedPlayers.filter(p => p.levelHeight > level);
            return (
              <div key={level} style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <div style={{
                  width: "70px",
                  fontSize: "0.75rem",
                  color: "#64748b",
                  fontWeight: "bold",
                  textTransform: "uppercase"
                }}>
                  Layer {level}
                </div>
                <div style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  overflowX: "auto",
                  padding: "4px 0"
                }}>
                  {/* Skip List Head Node pointer */}
                  <div style={{
                    background: "rgba(99, 102, 241, 0.15)",
                    border: "1px solid rgba(99, 102, 241, 0.4)",
                    padding: "3px 8px",
                    borderRadius: "4px",
                    fontSize: "0.7rem",
                    color: "#a5b4fc"
                  }}>
                    Head
                  </div>
                  <span style={{ color: "#475569" }}>──►</span>

                  {levelNodes.length === 0 ? (
                    <span style={{ fontSize: "0.7rem", color: "#475569", fontStyle: "italic" }}>Empty Track</span>
                  ) : (
                    levelNodes.map((p, idx) => (
                      <React.Fragment key={p.id}>
                        <div style={{
                          background: "rgba(255, 255, 255, 0.02)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "6px",
                          padding: "6px 10px",
                          fontSize: "0.75rem",
                          minWidth: "120px",
                          textAlign: "center"
                        }}>
                          <div style={{ fontWeight: "bold", color: "#f8fafc" }}>{p.id}</div>
                          <div style={{ fontSize: "0.65rem", color: "#6366f1", marginTop: "2px" }}>Score: {p.score}</div>
                        </div>
                        {idx < levelNodes.length - 1 && <span style={{ color: "#475569" }}>──────►</span>}
                      </React.Fragment>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p style={{ margin: "12px 0 0 0", fontSize: "0.75rem", color: "#64748b" }}>
          💡 Higher layers act as expressways, skipping redundant nodes to execute score index lookups in O(log n) time.
        </p>
      </div>

      {/* Split Control & Scoreboard Panel */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px", minHeight: "350px" }}>

        {/* Left Side: Scoreboard & Add Form */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Add / Update score form */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>📝 Dynamic Score Update Center</h3>
            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px", minWidth: "150px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Player ID:</label>
                <input
                  type="text"
                  placeholder="e.g. CyberPunk"
                  value={newPlayerId}
                  onChange={(e) => setNewPlayerId(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px", minWidth: "150px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>New Score Value:</label>
                <input
                  type="number"
                  value={newScore}
                  onChange={(e) => setNewScore(parseInt(e.target.value) || 0)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button
                  onClick={() => {
                    handleUpdateScore(newPlayerId, newScore);
                    setNewPlayerId("");
                  }}
                  style={{
                    background: "#10b981", border: "none", color: "#000", padding: "9px 16px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", fontSize: "0.8rem"
                  }}
                >
                  Commit Score
                </button>
              </div>
            </div>
          </div>

          {/* Active Scoreboard List */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>🏆 Active Leaderboard Scoreboard</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "0.5fr 2fr 1.2fr 1.5fr", padding: "0 10px 4px 10px", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "0.75rem", color: "#64748b" }}>
                <span>Rank</span>
                <span>Player ID</span>
                <span>Score</span>
                <span>Timestamp Tie-breaker</span>
              </div>
              {sortedPlayers.map((p, idx) => {
                const rank = idx + 1;
                const isSelectedInWindow = windowResults.some(wr => wr.player.id === p.id);
                return (
                  <div
                    key={p.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "0.5fr 2fr 1.2fr 1.5fr",
                      background: isSelectedInWindow ? "rgba(99, 102, 241, 0.08)" : "rgba(0,0,0,0.15)",
                      border: isSelectedInWindow ? "1px solid rgba(99, 102, 241, 0.3)" : "1px solid rgba(255,255,255,0.02)",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      fontSize: "0.8rem",
                      alignItems: "center",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <span style={{
                      fontWeight: "bold",
                      color: rank === 1 ? "#fbbf24" : rank === 2 ? "#94a3b8" : rank === 3 ? "#b45309" : "#fff"
                    }}>
                      #{rank}
                    </span>
                    <span style={{ fontWeight: 600 }}>{p.id}</span>
                    <span style={{ color: "#a5b4fc", fontWeight: "bold" }}>{p.score.toLocaleString()}</span>
                    <span style={{ fontSize: "0.7rem", color: "#64748b" }}>{new Date(p.timestamp).toLocaleTimeString()}</span>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

        {/* Right Side: Window Queries & Rank Search & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Nearby Rank Window Queries */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>🔍 Nearby-Rank Window Query</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px" }}>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Center Player:</span>
                  <select
                    value={selectedPlayerId}
                    onChange={(e) => setSelectedPlayerId(e.target.value)}
                    style={{
                      background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                    }}
                  >
                    {sortedPlayers.map(p => (
                      <option key={p.id} value={p.id}>{p.id}</option>
                    ))}
                  </select>
                </div>
                <div style={{ width: "90px", display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Radius (N):</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={windowSizeN}
                    onChange={(e) => setWindowSizeN(Math.max(1, parseInt(e.target.value) || 1))}
                    style={{
                      background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                    }}
                  />
                </div>
              </div>

              {/* Render Window Results */}
              <div style={{
                background: "rgba(0,0,0,0.2)",
                borderRadius: "8px",
                border: "1px solid rgba(255,255,255,0.04)",
                padding: "8px",
                display: "flex",
                flexDirection: "column",
                gap: "6px"
              }}>
                {windowResults.map(wr => (
                  <div
                    key={wr.player.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "6px 8px",
                      borderRadius: "4px",
                      background: wr.isTarget ? "rgba(99,102,241,0.2)" : "rgba(255,255,255,0.01)",
                      borderLeft: wr.isTarget ? "3px solid #6366f1" : "none",
                      fontSize: "0.75rem"
                    }}
                  >
                    <span>
                      <strong style={{ marginRight: "6px" }}>#{wr.rank}</strong>
                      {wr.player.id} {wr.isTarget && <span style={{ color: "#a5b4fc", fontSize: "0.65rem", marginLeft: "4px" }}>(Center Target)</span>}
                    </span>
                    <span style={{ fontWeight: "bold" }}>{wr.player.score.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Rank Query Search */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 10px 0", fontWeight: 650 }}>🎯 Rank Lookup</h3>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                placeholder="Search Player ID..."
                value={searchId}
                onChange={(e) => setSearchId(e.target.value)}
                style={{
                  flex: 1, background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 10px", borderRadius: "6px", fontSize: "0.75rem"
                }}
              />
              <button
                onClick={handleSearchRank}
                style={{
                  background: "#6366f1", border: "none", color: "#fff", padding: "6px 12px", borderRadius: "6px", fontSize: "0.75rem", cursor: "pointer", fontWeight: "bold"
                }}
              >
                Find Rank
              </button>
            </div>
            {searchedRank !== null && (
              <div style={{
                marginTop: "10px",
                padding: "8px 10px",
                background: searchedRank === -1 ? "rgba(239, 68, 68, 0.1)" : "rgba(16, 185, 129, 0.1)",
                border: searchedRank === -1 ? "1px solid rgba(239, 68, 68, 0.2)" : "1px solid rgba(16, 185, 129, 0.2)",
                borderRadius: "6px",
                fontSize: "0.75rem",
                textAlign: "center"
              }}>
                {searchedRank === -1 ? (
                  <span style={{ color: "#f87171" }}>❌ Player ID not found in index records.</span>
                ) : (
                  <span style={{ color: "#34d399", fontWeight: "bold" }}>👑 Target Rank Resolved: Rank #{searchedRank}!</span>
                )}
              </div>
            )}
          </div>

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "140px",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Index Traversal Console Logs</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#10b981" }}></span>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              fontFamily: "monospace",
              fontSize: "0.7rem"
            }}>
              {logs.map((log, i) => (
                <div key={i} style={{ color: log.type === "success" ? "#4ade80" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
