import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "Music Playlist Manager";
export const summary = "Design a music playlist data structure supporting O(1) add, remove, move, and next/prev navigation using a doubly linked list, with shuffle mode and repeat variants.";
export const category = "Media";
export const difficulty = 2;
export const keyFocus = "Doubly Linked List Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;

class Song {
    private final String id;
    private final String title;
    private final String artist;
    private final int durationSeconds;

    public Song(String id, String title, String artist, int durationSeconds) {
        this.id = id;
        this.title = title;
        this.artist = artist;
        this.durationSeconds = durationSeconds;
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public String getArtist() { return artist; }
    public int getDurationSeconds() { return durationSeconds; }

    @Override
    public String toString() {
        return title + " - " + artist;
    }
}

class PlaylistNode {
    Song song;
    PlaylistNode prev;
    PlaylistNode next;

    public PlaylistNode(Song song) {
        this.song = song;
    }
}

enum RepeatMode {
    NONE, ONE, ALL
}

enum ShuffleMode {
    OFF, SHUFFLE
}

class PlaylistManager {
    private PlaylistNode head;
    private PlaylistNode tail;
    private PlaylistNode current;
    private final Map<String, PlaylistNode> nodeMap = new HashMap<>();
    private final ReentrantLock lock = new ReentrantLock();

    private RepeatMode repeatMode = RepeatMode.NONE;
    private ShuffleMode shuffleMode = ShuffleMode.OFF;
    private final List<String> shuffleOrder = new ArrayList<>();
    private int shuffleIndex = -1;

    // O(1) Add to end
    public void addSong(Song song) {
        lock.lock();
        try {
            if (nodeMap.containsKey(song.getId())) {
                throw new IllegalArgumentException("Song already exists in playlist.");
            }

            PlaylistNode newNode = new PlaylistNode(song);
            nodeMap.put(song.getId(), newNode);

            if (head == null) {
                head = newNode;
                tail = newNode;
                current = newNode; // Set pointer if first song
            } else {
                tail.next = newNode;
                newNode.prev = tail;
                tail = newNode;
            }

            if (shuffleMode == ShuffleMode.SHUFFLE) {
                shuffleOrder.add(song.getId());
            }
        } finally {
            lock.unlock();
        }
    }

    // O(1) Delete node
    public void removeSong(String songId) {
        lock.lock();
        try {
            PlaylistNode node = nodeMap.get(songId);
            if (node == null) return;

            // If removing the currently playing node, advance current pointer
            if (node == current) {
                current = getNextNodeLogical();
            }

            // Unlink node
            if (node.prev != null) {
                node.prev.next = node.next;
            } else {
                head = node.next; // Head removed
            }

            if (node.next != null) {
                node.next.prev = node.prev;
            } else {
                tail = node.prev; // Tail removed
            }

            nodeMap.remove(songId);
            shuffleOrder.remove(songId);

            // Adjust shuffle index
            if (shuffleMode == ShuffleMode.SHUFFLE) {
                if (shuffleOrder.isEmpty()) {
                    shuffleIndex = -1;
                    current = null;
                } else {
                    shuffleIndex = Math.min(shuffleIndex, shuffleOrder.size() - 1);
                }
            }
        } finally {
            lock.unlock();
        }
    }

    // O(1) Move node to a different position
    public void moveBefore(String songIdToMove, String targetSongId) {
        lock.lock();
        try {
            if (songIdToMove.equals(targetSongId)) return;

            PlaylistNode toMove = nodeMap.get(songIdToMove);
            PlaylistNode target = nodeMap.get(targetSongId);

            if (toMove == null || target == null) {
                throw new IllegalArgumentException("Song node parameters not found.");
            }

            // 1. Unlink toMove from its current position
            if (toMove.prev != null) {
                toMove.prev.next = toMove.next;
            } else {
                head = toMove.next;
            }

            if (toMove.next != null) {
                toMove.next.prev = toMove.prev;
            } else {
                tail = toMove.prev;
            }

            // 2. Link toMove before target
            PlaylistNode prevOfTarget = target.prev;

            toMove.next = target;
            target.prev = toMove;
            toMove.prev = prevOfTarget;

            if (prevOfTarget != null) {
                prevOfTarget.next = toMove;
            } else {
                head = toMove; // target was head
            }
        } finally {
            lock.unlock();
        }
    }

    public Song getCurrentlyPlaying() {
        lock.lock();
        try {
            return (current != null) ? current.song : null;
        } finally {
            lock.unlock();
        }
    }

    // Next track based on Repeat and Shuffle states
    public Song next() {
        lock.lock();
        try {
            if (current == null) return null;

            if (repeatMode == RepeatMode.ONE) {
                return current.song; // Repeat one: stay on current
            }

            PlaylistNode nextNode = getNextNodeLogical();
            if (nextNode != null) {
                current = nextNode;
                return current.song;
            }
            
            current = null; // Playlist ended
            return null;
        } finally {
            lock.unlock();
        }
    }

    // Previous track
    public Song prev() {
        lock.lock();
        try {
            if (current == null) return null;

            if (repeatMode == RepeatMode.ONE) {
                return current.song;
            }

            PlaylistNode prevNode = getPrevNodeLogical();
            if (prevNode != null) {
                current = prevNode;
                return current.song;
            }

            current = null;
            return null;
        } finally {
            lock.unlock();
        }
    }

    public void setRepeatMode(RepeatMode mode) {
        lock.lock();
        try {
            this.repeatMode = mode;
        } finally {
            lock.unlock();
        }
    }

    public void toggleShuffle() {
        lock.lock();
        try {
            if (shuffleMode == ShuffleMode.OFF) {
                shuffleMode = ShuffleMode.SHUFFLE;
                generateShuffleOrder();
            } else {
                shuffleMode = ShuffleMode.OFF;
                shuffleOrder.clear();
                shuffleIndex = -1;
            }
        } finally {
            lock.unlock();
        }
    }

    private PlaylistNode getNextNodeLogical() {
        if (shuffleMode == ShuffleMode.SHUFFLE) {
            if (shuffleOrder.isEmpty()) return null;
            
            shuffleIndex++;
            if (shuffleIndex >= shuffleOrder.size()) {
                if (repeatMode == RepeatMode.ALL) {
                    shuffleIndex = 0; // Wrap around permutation
                } else {
                    return null; // Stop
                }
            }
            return nodeMap.get(shuffleOrder.get(shuffleIndex));
        } else {
            if (current.next != null) {
                return current.next;
            } else if (repeatMode == RepeatMode.ALL) {
                return head; // Wrap around DLL
            }
            return null;
        }
    }

    private PlaylistNode getPrevNodeLogical() {
        if (shuffleMode == ShuffleMode.SHUFFLE) {
            if (shuffleOrder.isEmpty()) return null;

            shuffleIndex--;
            if (shuffleIndex < 0) {
                if (repeatMode == RepeatMode.ALL) {
                    shuffleIndex = shuffleOrder.size() - 1;
                } else {
                    return null;
                }
            }
            return nodeMap.get(shuffleOrder.get(shuffleIndex));
        } else {
            if (current.prev != null) {
                return current.prev;
            } else if (repeatMode == RepeatMode.ALL) {
                return tail;
            }
            return null;
        }
    }

    private void generateShuffleOrder() {
        shuffleOrder.clear();
        shuffleOrder.addAll(nodeMap.keySet());
        Collections.shuffle(shuffleOrder);

        if (current != null) {
            shuffleIndex = shuffleOrder.indexOf(current.song.getId());
        } else {
            shuffleIndex = 0;
        }
    }

    public List<Song> getOrderedPlaylist() {
        lock.lock();
        try {
            List<Song> songs = new ArrayList<>();
            PlaylistNode runner = head;
            while (runner != null) {
                songs.add(runner.song);
                runner = runner.next;
            }
            return songs;
        } finally {
            lock.unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA MUSIC PLAYLIST DEMO ===");
        PlaylistManager manager = new PlaylistManager();

        Song s1 = new Song("1", "Bohemian Rhapsody", "Queen", 354);
        Song s2 = new Song("2", "Hotel California", "Eagles", 390);
        Song s3 = new Song("3", "Stairway to Heaven", "Led Zeppelin", 482);
        Song s4 = new Song("4", "Imagine", "John Lennon", 183);

        manager.addSong(s1);
        manager.addSong(s2);
        manager.addSong(s3);
        manager.addSong(s4);

        System.out.println("Playlist Order: " + manager.getOrderedPlaylist());
        System.out.println("Currently playing: " + manager.getCurrentlyPlaying());

        System.out.println("Skip next: " + manager.next());
        System.out.println("Skip next: " + manager.next());

        System.out.println("Moving Imagine (s4) before Bohemian Rhapsody (s1)...");
        manager.moveBefore("4", "1");
        System.out.println("New Playlist Order: " + manager.getOrderedPlaylist());

        System.out.println("Setting Repeat ALL and skipping next...");
        manager.setRepeatMode(RepeatMode.ALL);
        System.out.println("Skip next: " + manager.next());
        System.out.println("Skip next: " + manager.next());

        System.out.println("Toggling Shuffle...");
        manager.toggleShuffle();
        System.out.println("Skip next in shuffle: " + manager.next());

        System.out.println("Removing Stairway to Heaven (s3)...");
        manager.removeSong("3");
        System.out.println("New Playlist Order: " + manager.getOrderedPlaylist());
        System.out.println("=== END OF DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface Song {
  id: string;
  title: string;
  artist: string;
  durationSeconds: number;
}

export class PlaylistNode {
  public song: Song;
  public prev: PlaylistNode | null = null;
  public next: PlaylistNode | null = null;

  constructor(song: Song) {
    this.song = song;
  }
}

export enum RepeatMode {
  NONE = "NONE",
  ONE = "ONE",
  ALL = "ALL"
}

export enum ShuffleMode {
  OFF = "OFF",
  SHUFFLE = "SHUFFLE"
}

class AsyncMutex {
  private queue: (() => void)[] = [];
  private locked = false;

  public async acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const release = () => {
        if (this.queue.length > 0) {
          const next = this.queue.shift();
          if (next) next();
        } else {
          this.locked = false;
        }
      };

      if (this.locked) {
        this.queue.push(() => resolve(release));
      } else {
        this.locked = true;
        resolve(release);
      }
    });
  }
}

export class PlaylistManager {
  private head: PlaylistNode | null = null;
  private tail: PlaylistNode | null = null;
  private current: PlaylistNode | null = null;
  private nodeMap = new Map<string, PlaylistNode>();
  private mutex = new AsyncMutex();

  private repeatMode = RepeatMode.NONE;
  private shuffleMode = ShuffleMode.OFF;
  private shuffleOrder: string[] = [];
  private shuffleIndex = -1;

  public async addSong(song: Song): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      if (this.nodeMap.has(song.id)) {
        throw new Error("Song already exists in playlist.");
      }

      const newNode = new PlaylistNode(song);
      this.nodeMap.set(song.id, newNode);

      if (!this.head) {
        this.head = newNode;
        this.tail = newNode;
        this.current = newNode;
      } else {
        this.tail!.next = newNode;
        newNode.prev = this.tail;
        this.tail = newNode;
      }

      if (this.shuffleMode === ShuffleMode.SHUFFLE) {
        this.shuffleOrder.push(song.id);
      }
    } finally {
      release();
    }
  }

  public async removeSong(songId: string): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const node = this.nodeMap.get(songId);
      if (!node) return;

      if (node === this.current) {
        this.current = this.getNextNodeLogical();
      }

      // Unlink DLL
      if (node.prev) {
        node.prev.next = node.next;
      } else {
        this.head = node.next;
      }

      if (node.next) {
        node.next.prev = node.prev;
      } else {
        this.tail = node.prev;
      }

      this.nodeMap.delete(songId);
      this.shuffleOrder = this.shuffleOrder.filter(id => id !== songId);

      if (this.shuffleMode === ShuffleMode.SHUFFLE) {
        if (this.shuffleOrder.length === 0) {
          this.shuffleIndex = -1;
          this.current = null;
        } else {
          this.shuffleIndex = Math.min(this.shuffleIndex, this.shuffleOrder.length - 1);
        }
      }
    } finally {
      release();
    }
  }

  public async moveBefore(songIdToMove: string, targetSongId: string): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      if (songIdToMove === targetSongId) return;

      const toMove = this.nodeMap.get(songIdToMove);
      const target = this.nodeMap.get(targetSongId);

      if (!toMove || !target) {
        throw new Error("Song parameters not found in list.");
      }

      // 1. Unlink toMove
      if (toMove.prev) {
        toMove.prev.next = toMove.next;
      } else {
        this.head = toMove.next;
      }

      if (toMove.next) {
        toMove.next.prev = toMove.prev;
      } else {
        this.tail = toMove.prev;
      }

      // 2. Insert toMove before target
      const prevOfTarget = target.prev;

      toMove.next = target;
      target.prev = toMove;
      toMove.prev = prevOfTarget;

      if (prevOfTarget) {
        prevOfTarget.next = toMove;
      } else {
        this.head = toMove;
      }
    } finally {
      release();
    }
  }

  public async getCurrentlyPlaying(): Promise<Song | null> {
    const release = await this.mutex.acquire();
    try {
      return this.current ? this.current.song : null;
    } finally {
      release();
    }
  }

  public async next(): Promise<Song | null> {
    const release = await this.mutex.acquire();
    try {
      if (!this.current) return null;

      if (this.repeatMode === RepeatMode.ONE) {
        return this.current.song;
      }

      const nextNode = this.getNextNodeLogical();
      if (nextNode) {
        this.current = nextNode;
        return this.current.song;
      }

      this.current = null;
      return null;
    } finally {
      release();
    }
  }

  public async prev(): Promise<Song | null> {
    const release = await this.mutex.acquire();
    try {
      if (!this.current) return null;

      if (this.repeatMode === RepeatMode.ONE) {
        return this.current.song;
      }

      const prevNode = this.getPrevNodeLogical();
      if (prevNode) {
        this.current = prevNode;
        return this.current.song;
      }

      this.current = null;
      return null;
    } finally {
      release();
    }
  }

  public async setRepeatMode(mode: RepeatMode): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      this.repeatMode = mode;
    } finally {
      release();
    }
  }

  public async toggleShuffle(): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      if (this.shuffleMode === ShuffleMode.OFF) {
        this.shuffleMode = ShuffleMode.SHUFFLE;
        this.generateShuffleOrder();
      } else {
        this.shuffleMode = ShuffleMode.OFF;
        this.shuffleOrder = [];
        this.shuffleIndex = -1;
      }
    } finally {
      release();
    }
  }

  private getNextNodeLogical(): PlaylistNode | null {
    if (this.shuffleMode === ShuffleMode.SHUFFLE) {
      if (this.shuffleOrder.length === 0) return null;

      this.shuffleIndex++;
      if (this.shuffleIndex >= this.shuffleOrder.length) {
        if (this.repeatMode === RepeatMode.ALL) {
          this.shuffleIndex = 0;
        } else {
          return null;
        }
      }
      return this.nodeMap.get(this.shuffleOrder[this.shuffleIndex]) || null;
    } else {
      if (this.current!.next) {
        return this.current!.next;
      } else if (this.repeatMode === RepeatMode.ALL) {
        return this.head;
      }
      return null;
    }
  }

  private getPrevNodeLogical(): PlaylistNode | null {
    if (this.shuffleMode === ShuffleMode.SHUFFLE) {
      if (this.shuffleOrder.length === 0) return null;

      this.shuffleIndex--;
      if (this.shuffleIndex < 0) {
        if (this.repeatMode === RepeatMode.ALL) {
          this.shuffleIndex = this.shuffleOrder.length - 1;
        } else {
          return null;
        }
      }
      return this.nodeMap.get(this.shuffleOrder[this.shuffleIndex]) || null;
    } else {
      if (this.current!.prev) {
        return this.current!.prev;
      } else if (this.repeatMode === RepeatMode.ALL) {
        return this.tail;
      }
      return null;
    }
  }

  private generateShuffleOrder(): void {
    this.shuffleOrder = Array.from(this.nodeMap.keys());
    for (let i = this.shuffleOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.shuffleOrder[i], this.shuffleOrder[j]] = [this.shuffleOrder[j], this.shuffleOrder[i]];
    }

    if (this.current) {
      this.shuffleIndex = this.shuffleOrder.indexOf(this.current.song.id);
    } else {
      this.shuffleIndex = 0;
    }
  }

  public async getOrderedPlaylist(): Promise<Song[]> {
    const release = await this.mutex.acquire();
    try {
      const list: Song[] = [];
      let runner = this.head;
      while (runner) {
        list.push(runner.song);
        runner = runner.next;
      }
      return list;
    } finally {
      release();
    }
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS PLAYLIST SYSTEM DEMO ===");
  const manager = new PlaylistManager();

  await manager.addSong({ id: "1", title: "Yellow Submarine", artist: "Beatles", durationSeconds: 158 });
  await manager.addSong({ id: "2", title: "Shape of You", artist: "Ed Sheeran", durationSeconds: 233 });

  const songs = await manager.getOrderedPlaylist();
  console.log(\`Songs: \${songs.map(s => s.title).join(", ")}\`);
  console.log("=== END OF TS PLAYLIST DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import random
import threading
from enum import Enum
from typing import Dict, List, Optional

class Song:
    def __init__(self, song_id: str, title: str, artist: str, duration_seconds: int):
        self.id = song_id
        self.title = title
        self.artist = artist
        self.duration_seconds = duration_seconds

    def __repr__(self) -> str:
        return f"{self.title} - {self.artist}"

class PlaylistNode:
    def __init__(self, song: Song):
        self.song = song
        self.prev: Optional[PlaylistNode] = None
        self.next: Optional[PlaylistNode] = None

class RepeatMode(Enum):
    NONE = "NONE"
    ONE = "ONE"
    ALL = "ALL"

class ShuffleMode(Enum):
    OFF = "OFF"
    SHUFFLE = "SHUFFLE"

class PlaylistManager:
    def __init__(self):
        self.head: Optional[PlaylistNode] = None
        self.tail: Optional[PlaylistNode] = None
        self.current: Optional[PlaylistNode] = None
        self.node_map: Dict[str, PlaylistNode] = {}
        self.lock = threading.RLock()

        self.repeat_mode = RepeatMode.NONE
        self.shuffle_mode = ShuffleMode.OFF
        self.shuffle_order: List[str] = []
        self.shuffle_index = -1

    def add_song(self, song: Song) -> None:
        with self.lock:
            if song.id in self.node_map:
                raise ValueError("Song already exists in playlist.")

            new_node = PlaylistNode(song)
            self.node_map[song.id] = new_node

            if not self.head:
                self.head = new_node
                self.tail = new_node
                self.current = new_node
            else:
                self.tail.next = new_node
                new_node.prev = self.tail
                self.tail = new_node

            if self.shuffle_mode == ShuffleMode.SHUFFLE:
                self.shuffle_order.append(song.id)

    def remove_song(self, song_id: str) -> None:
        with self.lock:
            node = self.node_map.get(song_id)
            if not node:
                return

            if node == self.current:
                self.current = self._get_next_node_logical()

            # Unlink DLL
            if node.prev:
                node.prev.next = node.next
            else:
                self.head = node.next

            if node.next:
                node.next.prev = node.prev
            else:
                self.tail = node.prev

            del self.node_map[song_id]
            if song_id in self.shuffle_order:
                self.shuffle_order.remove(song_id)

            if self.shuffle_mode == ShuffleMode.SHUFFLE:
                if not self.shuffle_order:
                    self.shuffle_index = -1
                    self.current = None
                else:
                    self.shuffle_index = min(self.shuffle_index, len(self.shuffle_order) - 1)

    def move_before(self, song_id_to_move: str, target_song_id: str) -> None:
        with self.lock:
            if song_id_to_move == target_song_id:
                return

            to_move = self.node_map.get(song_id_to_move)
            target = self.node_map.get(target_song_id)

            if not to_move or not target:
                raise ValueError("Song node parameters not found.")

            # 1. Unlink to_move
            if to_move.prev:
                to_move.prev.next = to_move.next
            else:
                self.head = to_move.next

            if to_move.next:
                to_move.next.prev = to_move.prev
            else:
                self.tail = to_move.prev

            # 2. Insert to_move before target
            prev_of_target = target.prev

            to_move.next = target
            target.prev = to_move
            to_move.prev = prev_of_target

            if prev_of_target:
                prev_of_target.next = to_move
            else:
                self.head = to_move

    def get_currently_playing(self) -> Optional[Song]:
        with self.lock:
            return self.current.song if self.current else None

    def next(self) -> Optional[Song]:
        with self.lock:
            if not self.current:
                return None

            if self.repeat_mode == RepeatMode.ONE:
                return self.current.song

            next_node = self._get_next_node_logical()
            if next_node:
                self.current = next_node
                return self.current.song

            self.current = None
            return None

    def prev(self) -> Optional[Song]:
        with self.lock:
            if not self.current:
                return None

            if self.repeat_mode == RepeatMode.ONE:
                return self.current.song

            prev_node = self._get_prev_node_logical()
            if prev_node:
                self.current = prev_node
                return self.current.song

            self.current = None
            return None

    def set_repeat_mode(self, mode: RepeatMode) -> None:
        with self.lock:
            self.repeat_mode = mode

    def toggle_shuffle(self) -> None:
        with self.lock:
            if self.shuffle_mode == ShuffleMode.OFF:
                self.shuffle_mode = ShuffleMode.SHUFFLE
                self._generate_shuffle_order()
            else:
                self.shuffle_mode = ShuffleMode.OFF
                self.shuffle_order = []
                self.shuffle_index = -1

    def _get_next_node_logical(self) -> Optional[PlaylistNode]:
        if self.shuffle_mode == ShuffleMode.SHUFFLE:
            if not self.shuffle_order:
                return None

            self.shuffle_index += 1
            if self.shuffle_index >= len(self.shuffle_order):
                if self.repeat_mode == RepeatMode.ALL:
                    self.shuffle_index = 0
                else:
                    return None
            return self.node_map.get(self.shuffle_order[self.shuffle_index])
        else:
            if self.current.next:
                return self.current.next
            elif self.repeat_mode == RepeatMode.ALL:
                return self.head
            return None

    def _get_prev_node_logical(self) -> Optional[PlaylistNode]:
        if self.shuffle_mode == ShuffleMode.SHUFFLE:
            if not self.shuffle_order:
                return None

            self.shuffle_index -= 1
            if self.shuffle_index < 0:
                if self.repeat_mode == RepeatMode.ALL:
                    self.shuffle_index = len(self.shuffle_order) - 1
                else:
                    return None
            return self.node_map.get(self.shuffle_order[self.shuffle_index])
        else:
            if self.current.prev:
                return self.current.prev
            elif self.repeat_mode == RepeatMode.ALL:
                return self.tail
            return None

    def _generate_shuffle_order(self) -> None:
        self.shuffle_order = list(self.node_map.keys())
        random.shuffle(self.shuffle_order)

        if self.current:
            self.shuffle_index = self.shuffle_order.index(self.current.song.id)
        else:
            self.shuffle_index = 0

    def get_ordered_playlist(self) -> List[Song]:
        with self.lock:
            songs = []
            runner = self.head
            while runner:
                songs.append(runner.song)
                runner = runner.next
            return songs

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON PLAYLIST DEMO ===")
    manager = PlaylistManager()
    
    manager.add_song(Song("1", "Yesterday", "Beatles", 123))
    manager.add_song(Song("2", "Time", "Pink Floyd", 401))
    
    print(f"Ordered playlist: {manager.get_ordered_playlist()}")
    print("=== END OF PYTHON PLAYLIST DEMO ===")
`;

export const content: ProblemContent = {
  slug: "66-music-playlist",
  title: "Music Playlist Manager",
  order: 66,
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
              <li><strong>Constant-time O(1) Operations</strong>: Supports adding, removing, and re-linking list nodes in constant time using combined DLL and Map indexing.</li>
              <li><strong>Repeat Playback State Machine</strong>: Handles standard traversal variants (None, Single-track repeat, Full-list wrapping repeat) smoothly.</li>
              <li><strong>Stateless Shuffle Controller</strong>: Integrates shuffle mode using pointer indices, allowing quick toggle actions without corrupting the base DLL hierarchy.</li>
              <li><strong>O(1) Track Movement API</strong>: Re-links pointers between target and destination nodes instantly to handle drag-and-drop operations efficiently.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Concrete Core Audio Decoders</strong>: Omits real-time audio playback engines, network stream buffers, and codecs.</li>
              <li><strong>GUI Elements & Waveform Graphics</strong>: Simulates active track indices instead of writing browser rendering code, player control interfaces, or volume sliders.</li>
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
          <p>Structural layout showing relationships between the Map indexer, DLL nodes, and playback pointers:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                   PlaylistManager                    │
  ├──────────────────────────────────────────────────────┤
  │ - head: PlaylistNode                                 │
  │ - tail: PlaylistNode                                 │
  │ - current: PlaylistNode                              │
  │ - nodeMap: Map<String, PlaylistNode>                 │
  │ - lock: ReentrantLock                                │
  │ - repeatMode: RepeatMode                             │
  │ - shuffleMode: ShuffleMode                           │
  │ - shuffleOrder: List<String>                         │
  │ - shuffleIndex: int                                  │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                         Song                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - title: String                                      │
  │ - artist: String                                     │
  │ - durationSeconds: int                               │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                     PlaylistNode                     │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

`
          } />
          <ul>
            <li><strong>PlaylistNode</strong>: Retains strong references to adjacent nodes (prev and next) alongside Song entity objects.</li>
            <li><strong>PlaylistManager</strong>: Manages DLL head/tail anchors, active node pointers, and lookup tables.</li>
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
            <li><strong>State Pattern / State Machine</strong>: Manages the active playlist navigation flow using explicit transition rules driven by active shuffle and repeat statuses.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples track entity models (Song) from list navigation rules and playlist layout tables (PlaylistManager).</li>
            <li><strong>Command Pattern (Extension Ready)</strong>: Simplifies undo/redo tracking for playlist adjustments (e.g. undoing a song deletion or movement) by encapsulating actions.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>O(1) Re-linking Pointers & Shuffle Indices</h3>
          <ol>
            <li><strong>O(1) Drag-and-Drop Node Movement</strong>:
              <ol type="a">
                <li>Query the Map index to retrieve references for the source node to move and the target destination node.</li>
                <li>Safely detach the source node from its current DLL position by connecting its neighbors directly. Update head/tail anchors if needed.</li>
                <li>Connect the source node's next pointer to the target node, and its prev pointer to the target node's prev node.</li>
                <li>Update target's neighbors to point to the inserted node, completing the constant-time operation.</li>
              </ol>
            </li>
            <li><strong>Nondestructive Shuffle Navigation</strong>:
              <ol type="a">
                <li>Fisher-Yates shuffle the song ID collection to build a random playlist order sequence.</li>
                <li>Identify the index of the currently playing track in the shuffled sequence, setting it as the starting shuffle index.</li>
                <li>Follow the shuffled sequence using the index pointer. When shuffling is disabled, resume standard DLL traversal from the active track.</li>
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
            Ensuring correct state transitions during parallel updates and skips:
          </p>
          <ul>
            <li><strong>Granular Synchronization & Locks</strong>: Thread-safety is achieved by locking operations using ReentrantLocks in Java, Mutex queuing in TypeScript, and RLocks in Python that change adjacent pointers (e.g. deletions or movements) to prevent playlist corruption.</li>
            <li><strong>Thread-Safe Playback State Updates</strong>: Volatile pointer markers prevent race conditions between active background audio players and user-driven playlist modifications.</li>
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
          <p>Production reference implementations demonstrating doubly linked lists, O(1) removals, re-linking, and playlist traversal states in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
