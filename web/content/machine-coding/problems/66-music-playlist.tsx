import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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
            boolean wasCurrent = (node == current);
            if (wasCurrent) {
                current = getNextNodeLogical();
                if (current == node) current = null; // sole song wrapped onto itself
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

            // Re-sync the shuffle index with the surviving current song
            if (shuffleMode == ShuffleMode.SHUFFLE) {
                if (shuffleOrder.isEmpty()) {
                    shuffleIndex = -1;
                    current = null;
                } else if (current != null) {
                    shuffleIndex = shuffleOrder.indexOf(current.song.getId());
                } else {
                    shuffleIndex = -1;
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

        shuffleIndex = 0;
        if (current != null) {
            // Current song leads the order so every other song stays ahead of the cursor
            Collections.swap(shuffleOrder, 0, shuffleOrder.indexOf(current.song.getId()));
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
        System.out.println("Shuffle next returned a song: " + (manager.next() != null));

        System.out.println("Removing Stairway to Heaven (s3)...");
        manager.removeSong("3");
        System.out.println("New Playlist Order: " + manager.getOrderedPlaylist());

        PlaylistManager mid = new PlaylistManager();
        mid.addSong(new Song("a", "A", "X", 100));
        mid.addSong(new Song("b", "B", "X", 100));
        mid.addSong(new Song("c", "C", "X", 100));
        mid.next();
        mid.toggleShuffle();
        int reachable = 0;
        while (mid.next() != null) reachable++;
        System.out.println("Reachable after shuffle from the middle: " + reachable);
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
        if (this.current === node) this.current = null; // sole song wrapped onto itself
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
        } else if (this.current) {
          this.shuffleIndex = this.shuffleOrder.indexOf(this.current.song.id);
        } else {
          this.shuffleIndex = -1;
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

    this.shuffleIndex = 0;
    if (this.current) {
      // Current song leads the order so every other song stays ahead of the cursor
      const at = this.shuffleOrder.indexOf(this.current.song.id);
      [this.shuffleOrder[0], this.shuffleOrder[at]] = [this.shuffleOrder[at], this.shuffleOrder[0]];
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

  const mid = new PlaylistManager();
  await mid.addSong({ id: "a", title: "A", artist: "X", durationSeconds: 100 });
  await mid.addSong({ id: "b", title: "B", artist: "X", durationSeconds: 100 });
  await mid.addSong({ id: "c", title: "C", artist: "X", durationSeconds: 100 });
  await mid.next();
  await mid.toggleShuffle();
  let reachable = 0;
  while ((await mid.next()) !== null) reachable++;
  console.log(\`Reachable after shuffle from the middle: \${reachable}\`);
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
                if self.current is node:
                    self.current = None  # sole song wrapped onto itself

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
                elif self.current:
                    self.shuffle_index = self.shuffle_order.index(self.current.song.id)
                else:
                    self.shuffle_index = -1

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

        self.shuffle_index = 0
        if self.current:
            # Current song leads the order so every other song stays ahead of the cursor
            at = self.shuffle_order.index(self.current.song.id)
            self.shuffle_order[0], self.shuffle_order[at] = self.shuffle_order[at], self.shuffle_order[0]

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

    mid = PlaylistManager()
    for sid in ("a", "b", "c"):
        mid.add_song(Song(sid, sid.upper(), "X", 100))
    mid.next()
    mid.toggle_shuffle()
    reachable = 0
    while mid.next() is not None:
        reachable += 1
    print(f"Reachable after shuffle from the middle: {reachable}")
    print("=== END OF PYTHON PLAYLIST DEMO ===")
`;

export const content: ProblemContent = {
  slug: "66-music-playlist",
  quickCard: {
    kind: "lld",
    entities: [
      "PlaylistManager",
      "PlaylistNode",
      "Song",
      "RepeatMode",
      "ShuffleMode",
    ],
    patterns: [
      { pattern: "Indexed linked list", where: "`nodeMap` finds a `PlaylistNode` in O(1) and the doubly linked list relinks it without shifting." },
      { pattern: "Enum state machine", where: "`RepeatMode` and `ShuffleMode` decide what `next()` and `prev()` mean over one stored order." },
      { pattern: "Single Responsibility", where: "`Song` is plain data while `PlaylistManager` owns list layout and navigation rules." },
    ],
    keyIdea: "Pair a hash map from song id to node with a doubly linked list, so lookup is O(1) and a move relinks only two neighbors. Repeat and shuffle are a policy layer, so shuffle walks a Fisher-Yates id permutation and never rearranges the list.",
    hazard: "Removing the currently playing node leaves `current` dangling. `removeSong()` advances `current` as `next()` would before unlinking, clears it if the sole song wrapped onto itself, re-syncs `shuffleIndex`, and fixes `head` and `tail`.",
    extensions: [
      "Add undo and redo for removes and moves by storing each edit as a command.",
      "Add a play-next insert right after `current` using `nodeMap` and a relink.",
      "Let several playlists share one `Song` catalog, each with its own `PlaylistManager`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A user turns shuffle on in the middle of a playlist. Will every song still be played?",
        answer: "Yes, because generateShuffleOrder now moves the current song to position zero after the shuffle and sets shuffleIndex to zero. Every other id sits ahead of the cursor, so next() reaches all of them even with repeat NONE. The cost is that songs played before shuffle was turned on are not reachable through prev() until the order wraps with repeat ALL. Keeping a played history list would let prev() step back through them.",
        level: "senior",
      },
      {
        question: "A song is added with addSong while shuffle is on. When will it play?",
        answer: "Last. addSong appends the id to the end of shuffleOrder, so the new song waits behind every song already queued, which feels non random. I would insert it at a random slot after shuffleIndex, using a random index between shuffleIndex plus one and the list size. The linked list part stays an O(1) tail append. The shuffleOrder insert is an ArrayList insert and costs O(n), which is acceptable for a playlist but worth saying out loud.",
        level: "senior",
      },
      {
        question: "Product wants a Play Next button. Which class changes and what must stay consistent?",
        answer: "Only PlaylistManager. Add insertAfterCurrent under the same lock. It creates a PlaylistNode, puts it into nodeMap, and relinks it between current and current.next, fixing tail if current was the tail. In shuffle mode the id must also go into shuffleOrder at shuffleIndex plus one, or the song would be in the list but never reached by next(). If current is null, fall back to the tail append used by addSong.",
        level: "senior",
      },
      {
        question: "How do you test removeSong on the playing song deterministically, since shuffle is random?",
        answer: "Collections.shuffle in generateShuffleOrder uses a fresh random source, so I would pass a Random through the constructor and seed it in tests. Then the permutation is fixed and I can assert exact next songs. I would cover removing the current song at head, in the middle and at tail, the sole song case where current becomes null, and the shuffle case where shuffleIndex must equal the position of the surviving current id after shuffleOrder.remove.",
        level: "senior",
      },
      {
        question: "With 200 thousand songs and shuffle on, removeSong is no longer constant time. Why, and how would you fix it?",
        answer: "shuffleOrder is an ArrayList of ids. shuffleOrder.remove(songId) scans and shifts, and the follow up indexOf(current) scans again, so each removal is linear. Because getNextNodeLogical already reads nodeMap.get on every id, I would not remove from shuffleOrder at all. Leave the stale id and skip entries whose node is gone, and compact the list when stale entries pass half. Then shuffleIndex never shifts. The cost is a loop in next() and extra memory until compaction.",
        level: "staff",
      },
      {
        question: "Why a doubly linked list plus nodeMap and not just an ArrayList with an index for current?",
        answer: "For a few hundred songs an ArrayList is simpler and fast enough. The list pays off for big playlists with frequent drag and drop, because moveBefore touches only neighbor pointers. It also keeps current as a node reference, so a move or remove elsewhere cannot make a stored index point at the wrong song. The costs are a node plus a hash entry per song, no random access by position, and getOrderedPlaylist walking every node.",
        level: "staff",
      },
      {
        question: "Two people share one playlist, each listening on their own device. What in PlaylistManager is wrong for that?",
        answer: "It mixes the shared order with one listener's cursor. head, tail and nodeMap are the playlist, but current, shuffleIndex, shuffleOrder, repeatMode and shuffleMode belong to a listener. Two listeners would fight over next(). I would split a Playlist class for the list and a PlaybackSession per listener holding the cursor and modes, with removeSong notifying sessions so they advance past a deleted current node. Across several processes the node pointers become stored ids and each move is a small transaction.",
        level: "staff",
      },
    ],
  },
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
              <li><strong>Constant-time O(1) Operations</strong>: Supports adding, removing, and re-linking list nodes in constant time using combined DLL and Map indexing. While shuffle is on, removal also scans <code>shuffleOrder</code>, which is linear.</li>
              <li><strong>Repeat Playback State Machine</strong>: Handles standard traversal variants (none, single-track repeat, and full-list wrapping repeat).</li>
              <li><strong>Non-destructive Shuffle</strong>: Integrates shuffle mode using a permutation of song ids and an index, allowing quick toggles without touching the base DLL order.</li>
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
          <p>The manager pairs a doubly linked list with a hash map from song id to node. The list gives ordered traversal and constant-time re-linking, while the map gives constant-time lookup so any operation starts at the right node without a scan. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Music Playlist Manager  ·  UML Class Diagram
================================================================================================================

   ┌──────────────────────────────────────────────────┐
   │                 PlaylistManager                  │
   ├──────────────────────────────────────────────────┤
   │ - head, tail, current: PlaylistNode              │
   │ - nodeMap: Map<String, PlaylistNode>             │
   │ - lock: ReentrantLock                            │
   │ - repeatMode: RepeatMode                         │
   │ - shuffleMode: ShuffleMode                       │
   │ - shuffleOrder: List<String>  shuffleIndex: int  │
   ├──────────────────────────────────────────────────┤
   │ + addSong(s)  + removeSong(id)                   │
   │ + moveBefore(id, target)  «AHA O(1) relink»      │
   │ + next()  + prev()  «AHA mode-driven»            │
   │ + toggleShuffle()  «Fisher-Yates»                │
   └─────────────────────────┬────────────────────────┘
                             │
              ┌──────────────┴───────────────┬───────────────────────────┬──────────────────────┐
              │ links (DLL)                  │ indexes                   │ repeat               │ shuffle
              ▼                              ▼                           ▼                      ▼
  ┌───────────────────────┐     ┌─────────────────────────┐     ┌─────────────────┐     ┌───────────────┐
  │     PlaylistNode      │     │          Song           │     │     «enum»      │     │    «enum»     │
  ├───────────────────────┤     ├─────────────────────────┤     │   RepeatMode    │     │  ShuffleMode  │
  │ - song: Song          │     │ - id, title, artist     │     ├─────────────────┤     ├───────────────┤
  │ - prev: PlaylistNode  │     │ - durationSeconds: int  │     │ NONE, ONE, ALL  │     │ OFF, SHUFFLE  │
  │ - next: PlaylistNode  │     └─────────────────────────┘     └─────────────────┘     └───────────────┘
  └───────────────────────┘

  nodeMap: songId ──▶ PlaylistNode (O(1) find)   ·   DLL: node ⇄ prev/next (O(1) relink)
  PlaylistNode ── wraps ──▶ Song

  AHA: MAP gives O(1) find, DLL gives O(1) relink -> drag-and-drop reorder touches only 2 neighbors.
  Deleting the CURRENT node advances the pointer first (no dangling). Repeat/shuffle are a POLICY layer over
  one stored order: shuffle walks a Fisher-Yates permutation by index, so toggling it off restores order intact.

  Legend:   ──▶ links/indexes    ⇄ doubly-linked    «enum» playback modes
`} />
          <ul>
            <li><strong>PlaylistNode</strong>: Holds references to its previous and next nodes alongside the <code>Song</code>.</li>
            <li><strong>Map plus list</strong>: <code>nodeMap</code> turns a song id into its node in O(1), so add, remove, and move avoid any linear search.</li>
            <li><strong>Mode state</strong>: Repeat and shuffle fields decide what next and prev mean without altering the underlying list order.</li>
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
            <li><strong>Enum State Machine</strong>: Navigation rules in <code>next()</code> and <code>prev()</code> branch on the <code>RepeatMode</code> and <code>ShuffleMode</code> enums. This is a lightweight state machine rather than separate state classes.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples the track model (<code>Song</code>) from list navigation rules and layout (<code>PlaylistManager</code>).</li>
            <li><strong>Command Pattern (not implemented)</strong>: Undo and redo for edits is listed as an extension, and the blueprint contains no command objects.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Map-Indexed Linked List & Mode-Driven Traversal",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A playlist must reorder instantly and skip correctly under four combinations of repeat and shuffle. The design rests on one data-structure pairing and one clean split of concerns.</p>
          <h3>Why A Map Plus A Linked List</h3>
          <p>A linked list alone gives O(1) insertion and deletion but O(n) lookup to find the node to delete, while an array gives O(1) lookup but O(n) shifts on reorder. The aha moment is combining them: a hash map from song id to node provides the pointer in O(1), and the doubly linked list then unlinks or relinks that node by touching only its two neighbors. Drag-and-drop reordering therefore costs a few pointer updates regardless of playlist length.</p>
          <h3>Removing The Playing Node Safely</h3>
          <p>Deleting the currently playing node is the subtle case. The manager first advances the current pointer using the same logic that next would use, then unlinks the old node, so playback continues seamlessly rather than dangling on a freed node. If the only song wrapped onto itself, current is cleared, and in shuffle mode the index is re-synced to the surviving current song.</p>
          <h3>Traversal Is A Separate Policy Layer</h3>
          <p>The list stores order once, and repeat and shuffle only reinterpret how to step through it. Repeat-one returns the same node, repeat-all wraps head to tail, and shuffle walks a precomputed Fisher-Yates permutation by index instead of following next pointers. Keeping the permutation separate means toggling shuffle off restores the original order untouched, because the underlying list was never rearranged.</p>
          <ol>
            <li>Look up the target node in the map in O(1).</li>
            <li>Insert, remove, or move by relinking only neighbor pointers.</li>
            <li>When deleting the current node, advance the pointer first.</li>
            <li>Let repeat and shuffle reinterpret traversal over the same list.</li>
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
            Skips, removals and moves all rewrite shared pointers, so each language serializes them with one lock.
          </p>
          <ul>
            <li><strong>Java</strong>: One <code>ReentrantLock</code> wraps every public method, including reads such as <code>getCurrentlyPlaying()</code> and <code>getOrderedPlaylist()</code>. The lock covers the list pointers, <code>nodeMap</code>, the repeat and shuffle modes and the shuffle permutation together, so a removal can never interleave with a skip.</li>
            <li><strong>TypeScript</strong>: An <code>AsyncMutex</code> queues callers so each operation runs to completion before the next starts.</li>
            <li><strong>Python</strong>: A single <code>RLock</code> guards the same state.</li>
            <li><strong>Limits</strong>: The blueprint uses no volatile fields or lock-free reads, and a real audio thread would call <code>next()</code> through the same locked API.</li>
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
          <p>Production reference implementations demonstrating doubly linked lists, O(1) removals, re-linking, and playlist traversal states in Java, TypeScript, and Python.</p>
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
          <p>A playlist manager is a linked-list plus state-machine problem, so it connects to other ordered-collection and traversal designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory KV Store</Link> shares the map-plus-linked-list pairing used in LRU caches.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/46-podcast-player" className="content-internal-link">Podcast Player</Link> shares playback state and track navigation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/65-image-gallery" className="content-internal-link">Image Gallery</Link> shares ordered media collection management.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> is the fuller form of the enum-driven repeat and shuffle modes used here.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> is the natural extension for reversible playlist edits.</li>
          </ul>
        </div>
      ),
    },
  ],
};
