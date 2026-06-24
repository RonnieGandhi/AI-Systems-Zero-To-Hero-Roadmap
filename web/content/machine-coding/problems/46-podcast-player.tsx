import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
            if (listenHistory.containsKey(ep.getId())) {
                resumePos = listenHistory.get(ep.getId()).getLastPositionSec();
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
    console.log(\`[PLAYER] Seek to: \${newPos}s / \key \${player.currentEpisode.durationSec}s\`);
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
    const resumePos = this.listenHistory.get(ep.id)?.lastPositionSec || 0;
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
            if ep.id in self.listen_history:
                resume_pos = self.listen_history[ep.id].last_position_sec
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

    download_manager.shutdown()
`;

export const content: ProblemContent = {
  slug: "46-podcast-player",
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
              <li><strong>PlayState Transition Engines</strong>: Manage player states (IDLE, PLAYING, PAUSED, BUFFERING) using a clean State design pattern interface.</li>
              <li><strong>Listen History Tracking</strong>: Save user playback progress for each episode to enable resuming where they left off.</li>
              <li><strong>Variable Playback Speed Controllers</strong>: Support custom playback speed settings (0.5×–3×) dynamically.</li>
              <li><strong>Offline Queue Managers</strong>: Queue and download episodes in the background using parallel multi-threaded worker pools.</li>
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
          <p>Structural layout showing relationships between players, state machines, and listen histories:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                       Podcast                        │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - title: String                                      │
  │ - author: String                                     │
  │ - episodes: List<Episode>                            │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── contains ──► (Many) Episodes

  ┌──────────────────────────────────────────────────────┐
  │                    PlayerContext                     │
  ├──────────────────────────────────────────────────────┤
  │ - state: PlayerStateController                       │
  │ - currentEpisode: Episode                            │
  │ - currentPositionSec: int                            │
  │ - playbackSpeed: double                              │
  │ - listenHistory: Map<String, PlaybackProgress>       │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                       Episode                        │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - title: String                                      │
  │ - audioUrl: String                                   │
  │ - durationSec: int                                   │
  │ - downloadStatus: DownloadStatus                     │
  │ - lock: ReentrantLock                                │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                   PlaybackProgress                   │
  ├──────────────────────────────────────────────────────┤
  │ - episodeId: String                                  │
  │ - lastPositionSec: int                               │
  │ - completed: boolean                                 │
  │ - lastUpdated: long                                  │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                   DownloadManager                    │
  ├──────────────────────────────────────────────────────┤
  │ - executor: ExecutorService                          │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                PlayerStateController                 │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: IdleState, PlayingState, PausedState

`
          } />
          <ul>
            <li><strong>State Trackers</strong>: <code>Player</code> manages current playback states, media speeds, and timestamps.</li>
            <li><strong>Episode Metadata</strong>: <code>Episode</code> keeps track of download statuses, durations, and audio URLs.</li>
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
            <li><strong>State Pattern (Player States)</strong>:
              Encapsulating player state transitions (IDLE, PLAYING, PAUSED) isolates playback logic from state validation, satisfying the Open-Closed Principle.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Player</code> handles audio controls; <code>DownloadManager</code> manages offline downloads; <code>PlaybackProgress</code> records listen metrics.
            </li>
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
          <h3>Playback & State Changes</h3>
          <ol>
            <li>User selects an episode: <code>play(episodeId)</code>.</li>
            <li>Look up the last played position in the user's <code>ListenHistory</code>.</li>
            <li>Transition the player state to PLAYING.</li>
            <li>Update play timestamps as progress is made.</li>
            <li>If progress reaches 90% or more, mark the episode as fully complete.</li>
            <li>On pause, save the current position in the user's history and transition the player state to PAUSED.</li>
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
            When users stream and manage history across multiple devices concurrently:
          </p>
          <ul>
            <li><strong>Synchronized State Transitions</strong>: Synchronize player state transitions using thread locks (`ReentrantLock`) to prevent race conditions from concurrent playback commands.</li>
            <li><strong>Thread-Safe Map Storage</strong>: Store user history in thread-safe maps (e.g., <code>ConcurrentHashMap</code>) to allow safe parallel reads and writes.</li>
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
          <p>Clean reference designs demonstrating player state machines in Java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
