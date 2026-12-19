import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Podcast Player";
export const summary = "Design a podcast player supporting episode browsing, subscription management, playback with variable speed, download for offline, and listen history tracking.";
export const category = "Media";
export const difficulty = 3;
export const keyFocus = "State (Play/Pause), Playlists";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

enum PlayerState { IDLE, PLAYING, PAUSED, BUFFERING }
enum DownloadStatus { NOT_DOWNLOADED, DOWNLOADING, DOWNLOADED, FAILED }

// Episode model with offline status tracking
class Episode {
    private final String id;
    private final String title;
    private final String audioUrl;
    private final int durationSec;
    private DownloadStatus downloadStatus = DownloadStatus.NOT_DOWNLOADED;
    private final ReentrantLock lock = new ReentrantLock();

    public Episode(String id, String title, String audioUrl, int durationSec) {
        this.id = id;
        this.title = title;
        this.audioUrl = audioUrl;
        this.durationSec = durationSec;
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public String getAudioUrl() { return audioUrl; }
    public int getDurationSec() { return durationSec; }

    public DownloadStatus getDownloadStatus() {
        lock.lock();
        try {
            return downloadStatus;
        } finally {
            lock.unlock();
        }
    }

    public void setDownloadStatus(DownloadStatus status) {
        lock.lock();
        try {
            this.downloadStatus = status;
        } finally {
            lock.unlock();
        }
    }
}

// Podcast representing collections of episodes
class Podcast {
    private final String id;
    private final String title;
    private final String author;
    private final List<Episode> episodes = new CopyOnWriteArrayList<>();

    public Podcast(String id, String title, String author) {
        this.id = id;
        this.title = title;
        this.author = author;
    }

    public void addEpisode(Episode ep) {
        episodes.add(ep);
    }

    public String getId() { return id; }
    public String getTitle() { return title; }
    public String getAuthor() { return author; }
    public List<Episode> getEpisodes() { return episodes; }
}

// Track progress of episodes listened by user
class PlaybackProgress {
    private final String episodeId;
    private int lastPositionSec;
    private boolean completed;
    private final long lastUpdated;

    public PlaybackProgress(String episodeId, int lastPositionSec, boolean completed) {
        this.episodeId = episodeId;
        this.lastPositionSec = lastPositionSec;
        this.completed = completed;
        this.lastUpdated = System.currentTimeMillis();
    }

    public synchronized void updatePosition(int pos, int durationSec) {
        this.lastPositionSec = pos;
        if ((double) pos / durationSec >= 0.90) {
            this.completed = true;
        }
    }

    // Replaying a finished episode starts a fresh listen
    public synchronized void restart() {
        this.lastPositionSec = 0;
        this.completed = false;
    }

    public String getEpisodeId() { return episodeId; }
    public synchronized int getLastPositionSec() { return lastPositionSec; }
    public synchronized boolean isCompleted() { return completed; }
}

// Thread-safe download manager utilizing a background executor
class DownloadManager {
    private final ExecutorService executor = Executors.newFixedThreadPool(2);
    
    public void downloadEpisode(Episode episode) {
        episode.setDownloadStatus(DownloadStatus.DOWNLOADING);
        System.out.println("[DOWNLOAD] Starting background download: " + episode.getTitle());
        
        executor.submit(() -> {
            try {
                // Simulate network latency download
                Thread.sleep(1000);
                episode.setDownloadStatus(DownloadStatus.DOWNLOADED);
                System.out.println("[DOWNLOAD] Successfully downloaded episode offline: " + episode.getTitle());
            } catch (InterruptedException e) {
                episode.setDownloadStatus(DownloadStatus.FAILED);
                Thread.currentThread().interrupt();
            }
        });
    }

    public void shutdown() {
        executor.shutdown();
    }
}

// State Pattern: Decoupling player states and commands
interface PlayerStateController {
    void play(PlayerContext player, Episode ep, int position);
    void pause(PlayerContext player);
    void seek(PlayerContext player, int seconds);
}

class IdleState implements PlayerStateController {
    @Override
    public void play(PlayerContext player, Episode ep, int position) {
        player.setCurrentEpisode(ep);
        player.setCurrentPositionSec(position);
        player.setState(new PlayingState());
        System.out.println("[PLAYER] Transition to PLAYING: " + ep.getTitle() + " from " + position + "s");
    }
    @Override public void pause(PlayerContext player) { System.out.println("[PLAYER] Cannot pause. Currently idle."); }
    @Override public void seek(PlayerContext player, int seconds) { System.out.println("[PLAYER] Cannot seek. Currently idle."); }
}

class PlayingState implements PlayerStateController {
    @Override
    public void play(PlayerContext player, Episode ep, int position) {
        System.out.println("[PLAYER] Changing play target to: " + ep.getTitle());
        player.setCurrentEpisode(ep);
        player.setCurrentPositionSec(position);
    }
    @Override
    public void pause(PlayerContext player) {
        player.setState(new PausedState());
        System.out.println("[PLAYER] Transition to PAUSED at position: " + player.getCurrentPositionSec() + "s");
    }
    @Override
    public void seek(PlayerContext player, int seconds) {
        int duration = player.getCurrentEpisode().getDurationSec();
        int newPos = Math.max(0, Math.min(duration, seconds));
        player.setCurrentPositionSec(newPos);
        System.out.println("[PLAYER] Seek to: " + newPos + "s / " + duration + "s");
    }
}

class PausedState implements PlayerStateController {
    @Override
    public void play(PlayerContext player, Episode ep, int position) {
        player.setCurrentEpisode(ep);
        player.setCurrentPositionSec(position);
        player.setState(new PlayingState());
        System.out.println("[PLAYER] Resume PLAYING: " + ep.getTitle());
    }
    @Override public void pause(PlayerContext player) { System.out.println("[PLAYER] Player already paused."); }
    @Override
    public void seek(PlayerContext player, int seconds) {
        int newPos = Math.max(0, Math.min(player.getCurrentEpisode().getDurationSec(), seconds));
        player.setCurrentPositionSec(newPos);
        System.out.println("[PLAYER] Seek (while paused) to: " + newPos + "s");
    }
}

// Main Player Context containing state transitions
class PlayerContext {
    private PlayerStateController state = new IdleState();
    private Episode currentEpisode = null;
    private int currentPositionSec = 0;
    private double playbackSpeed = 1.0;
    private final Map<String, PlaybackProgress> listenHistory = new ConcurrentHashMap<>();
    private final ReentrantLock lock = new ReentrantLock();

    public void setState(PlayerStateController state) {
        this.lock.lock();
        try {
            this.state = state;
        } finally {
            this.lock.unlock();
        }
    }

    public Episode getCurrentEpisode() { return currentEpisode; }
    public void setCurrentEpisode(Episode ep) { this.currentEpisode = ep; }
    public int getCurrentPositionSec() { return currentPositionSec; }
    public void setCurrentPositionSec(int pos) {
        this.currentPositionSec = pos;
        if (currentEpisode != null) {
            PlaybackProgress progress = listenHistory.computeIfAbsent(
                currentEpisode.getId(), k -> new PlaybackProgress(currentEpisode.getId(), 0, false)
            );
            progress.updatePosition(pos, currentEpisode.getDurationSec());
        }
    }

    public void setPlaybackSpeed(double speed) {
        this.lock.lock();
        try {
            this.playbackSpeed = speed;
            System.out.println("[PLAYER] Set Playback Speed to: " + speed + "x");
        } finally {
            this.lock.unlock();
        }
    }

    public void play(Episode ep) {
        this.lock.lock();
        try {
            int resumePos = 0;
            PlaybackProgress saved = listenHistory.get(ep.getId());
            if (saved != null && saved.isCompleted()) {
                saved.restart();
                System.out.println("[PLAYER] Episode was finished. Restarting from 0s");
            } else if (saved != null) {
                resumePos = saved.getLastPositionSec();
                System.out.println("[PLAYER] Resume request found last progress position: " + resumePos + "s");
            }
            state.play(this, ep, resumePos);
        } finally {
            this.lock.unlock();
        }
    }

    public void pause() {
        this.lock.lock();
        try {
            state.pause(this);
        } finally {
            this.lock.unlock();
        }
    }

    public void seek(int seconds) {
        this.lock.lock();
        try {
            state.seek(this, seconds);
        } finally {
            this.lock.unlock();
        }
    }

    public PlaybackProgress getProgress(String epId) {
        return listenHistory.get(epId);
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== INITIALIZING PODCAST APP ===");
        DownloadManager downloadManager = new DownloadManager();
        PlayerContext player = new PlayerContext();

        // Seed Podcast and Episode Data
        Podcast techPodcast = new Podcast("p1", "System Design Talk", "Alex");
        Episode ep1 = new Episode("e1", "Introduction to Microservices", "http://audio.com/ep1.mp3", 600); // 10 min
        Episode ep2 = new Episode("e2", "Understanding Kafka Shards", "http://audio.com/ep2.mp3", 900);      // 15 min
        techPodcast.addEpisode(ep1);
        techPodcast.addEpisode(ep2);

        System.out.println("\\n=== 1. OFFLINE DOWNLOAD SIMULATION ===");
        downloadManager.downloadEpisode(ep1);
        
        // Wait for background download completion
        Thread.sleep(1500);
        System.out.println("Episode 1 Download Status: " + ep1.getDownloadStatus());

        System.out.println("\\n=== 2. PLAYBACK & STATE MACHINE SIMULATION ===");
        // Start play ep1
        player.play(ep1);
        
        // Seek to 150 seconds
        player.seek(150);
        
        // Set speed
        player.setPlaybackSpeed(1.5);
        
        // Pause playback
        player.pause();
        
        System.out.println("\\n=== 3. RESUMPTION & PROGRESS CHECKS ===");
        // Re-play ep1 to ensure it resumes from 150s
        player.play(ep1);
        
        // Advance and complete (mark finished above 90% threshold)
        player.seek(560); // 560s / 600s = 93.3%
        player.pause();

        PlaybackProgress progress = player.getProgress("e1");
        System.out.println("Episode 1 Played Progress Location: " + progress.getLastPositionSec() + "s");
        System.out.println("Episode 1 Completed? " + progress.isCompleted());

        // Replaying a finished episode restarts from zero and clears the flag
        player.play(ep1);
        System.out.println("Replay after completion: position " + progress.getLastPositionSec() + "s | Completed? " + progress.isCompleted());

        downloadManager.shutdown();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum PlayerState { IDLE = "IDLE", PLAYING = "PLAYING", PAUSED = "PAUSED", BUFFERING = "BUFFERING" }
export enum DownloadStatus { NOT_DOWNLOADED = "NOT_DOWNLOADED", DOWNLOADING = "DOWNLOADING", DOWNLOADED = "DOWNLOADED", FAILED = "FAILED" }

export class Episode {
  public downloadStatus = DownloadStatus.NOT_DOWNLOADED;
  constructor(
    public readonly id: string,
    public readonly title: string,
    public readonly audioUrl: string,
    public readonly durationSec: number
  ) {}
}

export class Podcast {
  public episodes: Episode[] = [];
  constructor(
    public readonly id: string,
    public readonly title: string,
    public readonly author: string
  ) {}

  public addEpisode(ep: Episode) {
    this.episodes.push(ep);
  }
}

export class PlaybackProgress {
  public completed = false;
  constructor(
    public readonly episodeId: string,
    public lastPositionSec: number
  ) {}

  public updatePosition(pos: number, durationSec: number) {
    this.lastPositionSec = pos;
    if (pos / durationSec >= 0.9) {
      this.completed = true;
    }
  }

  // Replaying a finished episode starts a fresh listen
  public restart(): void {
    this.lastPositionSec = 0;
    this.completed = false;
  }
}

export class DownloadManager {
  public downloadEpisode(episode: Episode): Promise<void> {
    episode.downloadStatus = DownloadStatus.DOWNLOADING;
    console.log(\`[DOWNLOAD] Started background task for episode: \${episode.title}\`);
    return new Promise((resolve) => {
      setTimeout(() => {
        episode.downloadStatus = DownloadStatus.DOWNLOADED;
        console.log(\`[DOWNLOAD] Finished downloading: \${episode.title}\`);
        resolve();
      }, 1000);
    });
  }
}

// State Pattern Interfaces
export interface PlayerStateController {
  play(player: Player, ep: Episode, pos: number): void;
  pause(player: Player): void;
  seek(player: Player, seconds: number): void;
}

export class IdleState implements PlayerStateController {
  play(player: Player, ep: Episode, pos: number): void {
    player.currentEpisode = ep;
    player.currentPositionSec = pos;
    player.setControllerState(new PlayingState());
    console.log(\`[PLAYER] State: PLAYING. Target: \${ep.title} | Resuming: \${pos}s\`);
  }
  pause(): void { console.log("[PLAYER] Idle. Cannot pause."); }
  seek(): void { console.log("[PLAYER] Idle. Cannot seek."); }
}

export class PlayingState implements PlayerStateController {
  play(player: Player, ep: Episode, pos: number): void {
    console.log(\`[PLAYER] Swapping to play: \${ep.title}\`);
    player.currentEpisode = ep;
    player.currentPositionSec = pos;
  }
  pause(player: Player): void {
    player.setControllerState(new PausedState());
    console.log(\`[PLAYER] State: PAUSED at \${player.currentPositionSec}s\`);
  }
  seek(player: Player, seconds: number): void {
    if (!player.currentEpisode) return;
    const newPos = Math.max(0, Math.min(player.currentEpisode.durationSec, seconds));
    player.currentPositionSec = newPos;
    console.log(\`[PLAYER] Seek to: \${newPos}s / \${player.currentEpisode.durationSec}s\`);
  }
}

export class PausedState implements PlayerStateController {
  play(player: Player, ep: Episode, pos: number): void {
    player.currentEpisode = ep;
    player.currentPositionSec = pos;
    player.setControllerState(new PlayingState());
    console.log(\`[PLAYER] Resumed PLAYING: \${ep.title}\`);
  }
  pause(): void { console.log("[PLAYER] Already paused."); }
  seek(player: Player, seconds: number): void {
    if (!player.currentEpisode) return;
    const newPos = Math.max(0, Math.min(player.currentEpisode.durationSec, seconds));
    player.currentPositionSec = newPos;
    console.log(\`[PLAYER] Seek (while paused) to: \${newPos}s\`);
  }
}

export class Player {
  private stateController: PlayerStateController = new IdleState();
  public currentEpisode: Episode | null = null;
  private _currentPositionSec = 0;
  public playbackSpeed = 1.0;
  private listenHistory = new Map<string, PlaybackProgress>();

  public get currentPositionSec(): number {
    return this._currentPositionSec;
  }

  public set currentPositionSec(pos: number) {
    this._currentPositionSec = pos;
    if (this.currentEpisode) {
      if (!this.listenHistory.has(this.currentEpisode.id)) {
        this.listenHistory.set(this.currentEpisode.id, new PlaybackProgress(this.currentEpisode.id, 0));
      }
      this.listenHistory.get(this.currentEpisode.id)!.updatePosition(pos, this.currentEpisode.durationSec);
    }
  }

  public setControllerState(state: PlayerStateController) {
    this.stateController = state;
  }

  public play(ep: Episode) {
    const saved = this.listenHistory.get(ep.id);
    let resumePos = 0;
    if (saved && saved.completed) {
      saved.restart();
      console.log("[PLAYER] Episode was finished. Restarting from 0s");
    } else if (saved) {
      resumePos = saved.lastPositionSec;
    }
    this.stateController.play(this, ep, resumePos);
  }

  public pause() {
    this.stateController.pause(this);
  }

  public seek(seconds: number) {
    this.stateController.seek(this, seconds);
  }

  public setPlaybackSpeed(speed: number) {
    this.playbackSpeed = speed;
    console.log(\`[PLAYER] Changed speed to \${speed}x\`);
  }

  public getProgress(epId: string): PlaybackProgress | undefined {
    return this.listenHistory.get(epId);
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export async function runDriver(): Promise<void> {
  console.log("=== INITIALIZING PODCAST APP ===");
  const downloadManager = new DownloadManager();
  const player = new Player();

  const techPodcast = new Podcast("p1", "System Design Talk", "Alex");
  const ep1 = new Episode("e1", "Introduction to Microservices", "http://audio.com/ep1.mp3", 600);
  const ep2 = new Episode("e2", "Understanding Kafka Shards", "http://audio.com/ep2.mp3", 900);
  techPodcast.addEpisode(ep1);
  techPodcast.addEpisode(ep2);

  console.log("\\n=== 1. OFFLINE DOWNLOAD SIMULATION ===");
  await downloadManager.downloadEpisode(ep1); // await background download completion
  console.log("Episode 1 Download Status: " + ep1.downloadStatus);

  console.log("\\n=== 2. PLAYBACK & STATE MACHINE SIMULATION ===");
  player.play(ep1);
  player.seek(150);
  player.setPlaybackSpeed(1.5);
  player.pause();

  console.log("\\n=== 3. RESUMPTION & PROGRESS CHECKS ===");
  player.play(ep1); // resumes from 150s
  player.seek(560); // past the 90% completion threshold
  player.pause();

  const progress = player.getProgress("e1");
  if (progress) {
    console.log("Episode 1 Played Progress Location: " + progress.lastPositionSec + "s");
    console.log("Episode 1 Completed? " + progress.completed);

    // Replaying a finished episode restarts from zero and clears the flag
    player.play(ep1);
    console.log("Replay after completion: position " + progress.lastPositionSec + "s | Completed? " + progress.completed);
  }
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
from enum import Enum
from threading import RLock
from typing import Optional

class PlayerState(Enum):
    IDLE = 1
    PLAYING = 2
    PAUSED = 3
    BUFFERING = 4

class DownloadStatus(Enum):
    NOT_DOWNLOADED = 1
    DOWNLOADING = 2
    DOWNLOADED = 3
    FAILED = 4

class Episode:
    def __init__(self, ep_id: str, title: str, audio_url: str, duration_sec: int):
        self.id = ep_id
        self.title = title
        self.audio_url = audio_url
        self.duration_sec = duration_sec
        self.download_status = DownloadStatus.NOT_DOWNLOADED
        self._lock = RLock()

    def set_download_status(self, status: DownloadStatus):
        with self._lock:
            self.download_status = status

    def get_download_status(self) -> DownloadStatus:
        with self._lock:
            return self.download_status

class Podcast:
    def __init__(self, podcast_id: str, title: str, author: str):
        self.id = podcast_id
        self.title = title
        self.author = author
        self.episodes = []

    def add_episode(self, ep: Episode):
        self.episodes.append(ep)

class PlaybackProgress:
    def __init__(self, episode_id: str):
        self.episode_id = episode_id
        self.last_position_sec = 0
        self.completed = False
        self.lock = RLock()

    def update_position(self, pos: int, duration_sec: int):
        with self.lock:
            self.last_position_sec = pos
            if pos / duration_sec >= 0.90:
                self.completed = True

    def is_completed(self) -> bool:
        with self.lock:
            return self.completed

    # Replaying a finished episode starts a fresh listen
    def restart(self):
        with self.lock:
            self.last_position_sec = 0
            self.completed = False

class PlayerStateController:
    def play(self, player, ep: Episode, pos: int):
        pass
    def pause(self, player):
        pass
    def seek(self, player, seconds: int):
        pass

class IdleState(PlayerStateController):
    def play(self, player, ep: Episode, pos: int):
        player.current_episode = ep
        player.current_position_sec = pos
        player.state = PlayingState()
        print(f"[PLAYER] Transitioned to PLAYING: {ep.title} from {pos}s")
    def pause(self, player):
        print("[PLAYER] Cannot pause while idle.")
    def seek(self, player, seconds: int):
        print("[PLAYER] Cannot seek while idle.")

class PlayingState(PlayerStateController):
    def play(self, player, ep: Episode, pos: int):
        print(f"[PLAYER] Swapping current audio target to: {ep.title}")
        player.current_episode = ep
        player.current_position_sec = pos
    def pause(self, player):
        player.state = PausedState()
        print(f"[PLAYER] Transitioned to PAUSED at {player.current_position_sec}s")
    def seek(self, player, seconds: int):
        new_pos = max(0, min(player.current_episode.duration_sec, seconds))
        player.current_position_sec = new_pos
        print(f"[PLAYER] Seeked to {new_pos}s / {player.current_episode.duration_sec}s")

class PausedState(PlayerStateController):
    def play(self, player, ep: Episode, pos: int):
        player.current_episode = ep
        player.current_position_sec = pos
        player.state = PlayingState()
        print(f"[PLAYER] Resumed PLAYING: {ep.title}")
    def pause(self, player):
        print("[PLAYER] Player already in paused state.")
    def seek(self, player, seconds: int):
        new_pos = max(0, min(player.current_episode.duration_sec, seconds))
        player.current_position_sec = new_pos
        print(f"[PLAYER] Seeked (paused) to {new_pos}s")

class DownloadManager:
    def __init__(self):
        import concurrent.futures
        self.executor = concurrent.futures.ThreadPoolExecutor(max_workers=2)

    def download_episode(self, episode: Episode):
        episode.set_download_status(DownloadStatus.DOWNLOADING)
        print(f"[DOWNLOAD] Starting background download: {episode.title}")
        
        def run_download():
            time.sleep(1.0)
            episode.set_download_status(DownloadStatus.DOWNLOADED)
            print(f"[DOWNLOAD] Successfully downloaded episode offline: {episode.title}")

        self.executor.submit(run_download)

    def shutdown(self):
        self.executor.shutdown(wait=True)

class PlayerContext:
    def __init__(self):
        self.state = IdleState()
        self.current_episode = None
        self._current_position_sec = 0
        self.playback_speed = 1.0
        self.listen_history = {}
        self.lock = RLock()

    @property
    def current_position_sec(self) -> int:
        return self._current_position_sec

    @current_position_sec.setter
    def current_position_sec(self, pos: int):
        with self.lock:
            self._current_position_sec = pos
            if self.current_episode:
                progress = self.listen_history.setdefault(self.current_episode.id, PlaybackProgress(self.current_episode.id))
                progress.update_position(pos, self.current_episode.duration_sec)

    def play(self, ep: Episode):
        with self.lock:
            resume_pos = 0
            saved = self.listen_history.get(ep.id)
            if saved and saved.is_completed():
                saved.restart()
                print("[PLAYER] Episode was finished. Restarting from 0s")
            elif saved:
                resume_pos = saved.last_position_sec
            self.state.play(self, ep, resume_pos)

    def pause(self):
        with self.lock:
            self.state.pause(self)

    def seek(self, seconds: int):
        with self.lock:
            self.state.seek(self, seconds)

    def set_playback_speed(self, speed: float):
        with self.lock:
            self.playback_speed = speed
            print(f"[PLAYER] Playback speed set to {speed}x")

    def get_progress(self, ep_id: str) -> Optional[PlaybackProgress]:
        with self.lock:
            return self.listen_history.get(ep_id)
if __name__ == "__main__":
    print("=== INITIALIZING PODCAST APP ===")
    download_manager = DownloadManager()
    player = PlayerContext()

    # Seed Podcast and Episode Data
    tech_podcast = Podcast("p1", "System Design Talk", "Alex")
    ep1 = Episode("e1", "Introduction to Microservices", "http://audio.com/ep1.mp3", 600)
    ep2 = Episode("e2", "Understanding Kafka Shards", "http://audio.com/ep2.mp3", 900)
    tech_podcast.add_episode(ep1)
    tech_podcast.add_episode(ep2)

    print("\\n=== 1. OFFLINE DOWNLOAD SIMULATION ===")
    download_manager.download_episode(ep1)
    
    # Wait for background download completion
    time.sleep(1.5)
    print(f"Episode 1 Download Status: {ep1.get_download_status().name}")

    print("\\n=== 2. PLAYBACK & STATE MACHINE SIMULATION ===")
    # Start play ep1
    player.play(ep1)
    
    # Seek to 150 seconds
    player.seek(150)
    
    # Set speed
    player.set_playback_speed(1.5)
    
    # Pause playback
    player.pause()
    
    print("\\n=== 3. RESUMPTION & PROGRESS CHECKS ===")
    # Re-play ep1 to ensure it resumes from 150s
    player.play(ep1)
    
    # Advance and complete (mark finished above 90% threshold)
    player.seek(560)
    player.pause()

    progress = player.get_progress("e1")
    print(f"Episode 1 Played Progress Location: {progress.last_position_sec}s")
    print(f"Episode 1 Completed? {progress.is_completed()}")

    # Replaying a finished episode restarts from zero and clears the flag
    player.play(ep1)
    print(f"Replay after completion: position {progress.last_position_sec}s | Completed? {progress.is_completed()}")

    download_manager.shutdown()
`;

export const content: ProblemContent = {
  slug: "46-podcast-player",
  quickCard: {
    kind: "lld",
    entities: [
      "PlayerContext",
      "PlayerStateController",
      "IdleState",
      "PlayingState",
      "PausedState",
      "PlaybackProgress",
      "DownloadManager",
      "Episode",
    ],
    patterns: [
      { pattern: "State", where: "`IdleState`, `PlayingState` and `PausedState` implement `PlayerStateController`, so pause while idle is a no-op by design, not an if-check." },
      { pattern: "Single Responsibility", where: "`PlayerContext` runs playback, `DownloadManager` fetches offline copies on a two-thread pool, `PlaybackProgress` records metrics." },
    ],
    keyIdea: "`PlayerContext` hands play, pause and seek to its current state object, which acts and swaps in the next state. Every position write also updates `PlaybackProgress`, so resume is a lookup and 90% or more flags the episode complete.",
    hazard: "Commands from several devices leave the player half-transitioned. `play()`, `pause()`, `seek()` and `setPlaybackSpeed()` all run under one `ReentrantLock`, and `listenHistory` is a `ConcurrentHashMap` for parallel reads and writes.",
    extensions: [
      "Add a buffering state that holds play and seek until the stream is ready, since the enum already has BUFFERING.",
      "Autoplay: when an episode completes, `PlayingState` loads the next unplayed `Episode` from its `Podcast`.",
      "Retry episodes marked `FAILED` by resubmitting them to the `DownloadManager` pool with backoff.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "You add a BUFFERING state. Which classes change and which stay the same?",
        answer: "Add a BufferingState that implements PlayerStateController, and have IdleState and PausedState hand over to it instead of PlayingState when the stream is not ready. PlayerContext does not change because it only delegates to the current state. The enum value already exists but is unused. The cost is that every state now needs a rule for seek and pause while buffering, and a callback must move BufferingState to PlayingState.",
        level: "senior",
      },
      {
        question: "A user finishes an episode and plays it again. What does the code do, and what does it still miss?",
        answer: "PlayerContext.play checks isCompleted on the saved PlaybackProgress. If it is true, play calls restart, which sets lastPositionSec to zero and clears the completed flag, and the episode starts from the beginning. A partly heard episode still resumes where it stopped. The gap is that a user who only wants the last minute again also restarts, so a resume prompt or a per episode completion count would be the next step.",
        level: "senior",
      },
      {
        question: "Two devices tap the same download button at the same time. What happens?",
        answer: "DownloadManager.downloadEpisode sets DOWNLOADING and submits a task without checking the old status. The setter on Episode is locked but it is not a compare and set. So both calls submit work and the episode downloads twice. Add a method on Episode that moves NOT_DOWNLOADED or FAILED to DOWNLOADING under its lock and returns whether it won, and submit only when it returns true.",
        level: "senior",
      },
      {
        question: "Why is State a better fit here than a switch on PlayerState inside PlayerContext?",
        answer: "A switch would put every rule for play, pause and seek in one class, and each new state would touch all of those methods. With PlayerStateController, IdleState simply prints that pause is not allowed, and PausedState owns its own seek. Adding a state is one new class. The cost is more small classes and that states are created with new each transition, which is cheap but could be shared instances.",
        level: "senior",
      },
      {
        question: "Progress is written on every position change. How do you test the 90 percent completion rule deterministically?",
        answer: "No clock is involved, so it is already deterministic. Build an Episode with durationSec 600, call play, then seek to 539 and assert isCompleted is false, then seek to 540 and assert true. Also test a durationSec of zero, because updatePosition divides by it and would give an infinite ratio. For downloads, replace the one second sleep in DownloadManager with an injected fake task so tests do not wait.",
        level: "staff",
      },
      {
        question: "Position is saved in memory only. How would you sync history across devices and what breaks?",
        answer: "Move listenHistory behind a store interface, and write PlaybackProgress with a timestamp and device id instead of only a position. Today lastUpdated is set once in the constructor and never refreshed, so it cannot resolve conflicts. Use last write wins per episode, and write on pause or every few seconds rather than each setCurrentPositionSec. The failure mode is a stale device overwriting newer progress, so ignore older timestamps.",
        level: "staff",
      },
      {
        question: "Commands arrive from many devices for one account. Does the single ReentrantLock still work?",
        answer: "It works for one PlayerContext, since play, pause, seek and setPlaybackSpeed run whole under the lock. But getCurrentEpisode and getCurrentPositionSec are unlocked, so a reader outside a command can see a new episode with an old position. With many devices, run one PlayerContext per account session and route commands through a single thread or queue, so ordering is defined and not decided by lock luck.",
        level: "staff",
      },
    ],
  },
  title: "Podcast Player",
  order: 46,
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
              <li><strong>PlayState Transition Engines</strong>: Manage the IDLE, PLAYING and PAUSED states through a State pattern interface. BUFFERING is declared in the enum but has no state class yet.</li>
              <li><strong>Listen History Tracking</strong>: Save user playback progress for each episode to enable resuming where they left off.</li>
              <li><strong>Variable Playback Speed Controllers</strong>: Store a playback speed setting that can change at any time. The blueprint does not validate the value or apply it to a clock.</li>
              <li><strong>Offline Queue Managers</strong>: Download episodes in the background on a worker pool of two threads in Java and Python, so extra requests wait in the executor queue. TypeScript simulates the same with a timer.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-World Audio Decoders/Codecs</strong>: Bypasses live MP3 decoding, hardware buffer tuning, and audio hardware integrations.</li>
              <li><strong>No Direct Podcast RSS Parsing</strong>: Bypasses real XML/RSS feed parsing from external podcast hosts.</li>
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
          <p>A podcast owns episodes. The player context holds the current state object, current episode, speed and a listen-history map. State classes define what play, pause and seek mean in each mode, while a download manager fetches episodes on a background pool. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Podcast Player  ·  UML Class Diagram
==============================================================================================================

                                    ┌─────────────────────────────────────────────────┐
                                    │                  PlayerContext                  │
                                    ├─────────────────────────────────────────────────┤
                                    │ - state: PlayerStateController                  │
                                    │ - currentEpisode: Episode                       │
                                    │ - currentPositionSec: int                       │
                                    │ - playbackSpeed: double                         │
                                    │ - listenHistory: Map<String, PlaybackProgress>  │
                                    │ - lock: ReentrantLock                           │
                                    ├─────────────────────────────────────────────────┤
                                    │ + play(ep)  «resume from history»               │
                                    │ + pause()  + seek(sec)                          │
                                    │ + setPlaybackSpeed(x)                           │
                                    └────────────────────────┬────────────────────────┘
                                                             │
                   ┌─────────────────────────────────────────┼──────────────────────────────────────────────┐
                   │ delegates-to                            │ plays                                        │ tracks
                   ▼                                         ▼                                              ▼
  ┌─────────────────────────────────┐      ┌───────────────────────────────────┐      ┌───────────────────────────────────────────┐
  │           «interface»           │      │              Episode              │      │             PlaybackProgress              │
  │      PlayerStateController      │      ├───────────────────────────────────┤      ├───────────────────────────────────────────┤
  ├─────────────────────────────────┤      │ - id, title, audioUrl: String     │      │ - episodeId: String                       │
  │ + play(ctx, ep, pos)            │      │ - durationSec: int                │      │ - lastPositionSec: int                    │
  │ + pause(ctx)  + seek(ctx, sec)  │      │ - downloadStatus: DownloadStatus  │      │ - completed: boolean                      │
  └────────────────△────────────────┘      └───────────────────────────────────┘      ├───────────────────────────────────────────┤
                   ┊                                                                  │ + updatePosition(pos, dur)  «>=90% done»  │
                   ┊                                                                  └───────────────────────────────────────────┘
        implements ┊
                   ┊
                   ┊
  ┌────────────────┴────────────────┐
  │            «states»             │
  │  Idle / Playing / Paused State  │
  ├─────────────────────────────────┤
  │ + play/pause/seek  «per-state»  │
  └─────────────────────────────────┘

  ┌──────────────────────────────┐        ┌──────────────────────────────────────┐
  │           Podcast            │        │           DownloadManager            │
  ├──────────────────────────────┤        ├──────────────────────────────────────┤
  │ - id, title, author: String  │        │ - executor: ExecutorService          │
  │ - episodes: List<Episode>    │        ├──────────────────────────────────────┤
  └──────────────────────────────┘        │ + downloadEpisode(ep)  «background»  │
                                          └──────────────────────────────────────┘

                  groups Episodes                             fetches Episodes

  AHA: play/pause/seek are delegated to the CURRENT state object -> 'pause while idle' is a no-op by
  design, not a conditional. Every position write updates PlaybackProgress so replays resume where you left off.

  Legend:   ◆── owns    ──▶ delegates/plays/tracks    △── implements state
`} />
          <ul>
            <li><strong>State-driven playback</strong>: The player delegates every command to its current <code>PlayerStateController</code>, so illegal actions like pausing while idle are handled per state, not with sprawling if-checks.</li>
            <li><strong>Resume memory</strong>: <code>PlaybackProgress</code> records the last position and completion per episode, letting playback resume exactly where the listener left off.</li>
            <li><strong>Background downloads</strong>: <code>DownloadManager</code> uses a worker pool so offline fetches never block playback or the UI thread.</li>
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
          <p>The player is a textbook State pattern, and each responsibility sits in its own class.</p>
          <ul>
            <li><strong>State Pattern (Player States)</strong>: <code>IdleState</code>, <code>PlayingState</code> and <code>PausedState</code> implement <code>PlayerStateController</code>, and <code>PlayerContext</code> forwards play, pause and seek to the current one. Adding a buffering state means adding a class, which satisfies the Open-Closed Principle.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>PlayerContext</code> handles audio controls, <code>DownloadManager</code> manages offline downloads and <code>PlaybackProgress</code> records listen metrics.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: The Playback State Machine & Resume Logic",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A media player looks simple from the outside but is a classic finite state machine underneath. The same button means different things depending on what the player is currently doing, and getting those transitions right is the whole problem.</p>
          <h3>Commands Are Interpreted By The Current State</h3>
          <p>Instead of one giant method full of conditionals, each state (idle, playing, paused) is its own object that knows how to handle play, pause, and seek. The aha moment is that the player delegates every command to its current state object, which performs the action and swaps in the next state. Pressing pause while idle only prints a message because the idle state defines it that way, so invalid transitions are ruled out by construction rather than by defensive checks.</p>
          <h3>Resume Is A Side Effect Of Position Tracking</h3>
          <p>Every position update writes to a per-episode progress record. When a listener replays an episode, the player reads that record and starts from the saved offset instead of zero. Once the position crosses a completion threshold, around ninety percent, the episode is flagged finished so the library can mark it played even if the final seconds are skipped.</p>
          <ol>
            <li>On play, look up saved progress and resume from the last position. If the episode was already completed, restart from zero and clear the completed flag.</li>
            <li>Delegate the command to the current state object.</li>
            <li>The state performs the action and transitions to the next state.</li>
            <li>Every position change updates progress and flags completion past the threshold.</li>
          </ol>
          <p>Because play, pause and seek each run under one lock, and the progress writes happen inside them, concurrent commands cannot leave the player half-transitioned.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Playback & State Changes</h3>
          <ol>
            <li>User selects an episode: <code>play(episode)</code>.</li>
            <li>Look up the last played position in <code>listenHistory</code>, defaulting to zero.</li>
            <li>Transition the player state to PLAYING.</li>
            <li>Every position change, including seeks, writes the new position to that episode's <code>PlaybackProgress</code>.</li>
            <li>If progress reaches 90% or more, mark the episode as fully complete.</li>
            <li>On pause, transition the player state to PAUSED. The position is already saved because it is written on every change.</li>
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
          <p>Commands can arrive from several devices at once, so each command must run as a whole and the history map must tolerate parallel access.</p>
          <ul>
            <li><strong>Serialised commands</strong>: In Java and Python, <code>play</code>, <code>pause</code>, <code>seek</code> and <code>setPlaybackSpeed</code> run under one reentrant lock (<code>ReentrantLock</code> or <code>RLock</code>). Reentrancy matters because the state objects call back into the context to write the position while the lock is held. TypeScript is single threaded and needs no lock.</li>
            <li><strong>History and progress</strong>: Java keeps <code>listenHistory</code> in a <code>ConcurrentHashMap</code>, and each <code>PlaybackProgress</code> uses <code>synchronized</code> methods (a lock in Python), so readers outside the player lock see consistent values.</li>
            <li><strong>Downloads</strong>: <code>Episode</code> guards its download status with its own lock, and <code>DownloadManager</code> runs two worker threads. Status is not compare-and-set, so requesting the same episode twice downloads it twice.</li>
            <li><strong>Known limitation</strong>: Getters such as <code>getCurrentEpisode</code> do not take the lock, which is fine because the library only calls them from inside locked commands.</li>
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
          <p>Clean reference designs demonstrating player state machines in Java, TypeScript, and Python.</p>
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
          <p>A podcast player is a state machine with background workers and progress tracking, so it connects to other state-driven and media-control designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link> is the canonical State-pattern finite state machine.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> shares explicit state transitions with per-state behavior.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> shares background worker-pool execution.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> drives play, pause, and seek behavior per mode.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates playback, downloads, and progress tracking.</li>
          </ul>
        </div>
      ),
    },
  ],
};
