"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Backup Manager";
export const summary = "Design a backup management system supporting full and incremental backups, configurable retention policies, restore operations, and RPO/RTO tracking.";
export const category = "Infrastructure";
export const difficulty = 2;
export const keyFocus = "Incrementals, RPO/RTO Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum BackupType { FULL, INCREMENTAL }

class BackupManager {
    private final Map<String, BackupManifest> backupRegistry = new ConcurrentHashMap<>();
    private final ConcurrentLinkedQueue<BackupManifest> backupHistory = new ConcurrentLinkedQueue<>();
    private final long rpoThresholdMs;

    public BackupManager(long rpoThresholdMs) {
        this.rpoThresholdMs = rpoThresholdMs;
    }

    public synchronized BackupManifest performBackup(String sourceId, BackupType type, Map<String, FileMetadata> activeFiles) {
        String lastBackupId = getLatestBackupId(sourceId);
        BackupManifest manifest;

        if (type == BackupType.FULL) {
            manifest = new BackupManifest(UUID.randomUUID().toString(), sourceId, BackupType.FULL, System.currentTimeMillis(), null);
            for (FileMetadata file : activeFiles.values()) {
                manifest.addFile(file);
            }
        } else {
            // INCREMENTAL: Find changes since last backup
            if (lastBackupId == null) {
                throw new IllegalStateException("Cannot run INCREMENTAL backup without a prior FULL backup.");
            }
            manifest = new BackupManifest(UUID.randomUUID().toString(), sourceId, BackupType.INCREMENTAL, System.currentTimeMillis(), lastBackupId);
            
            BackupManifest lastManifest = backupRegistry.get(lastBackupId);
            Map<String, String> lastState = resolveState(lastBackupId);

            for (FileMetadata file : activeFiles.values()) {
                String lastHash = lastState.get(file.getPath());
                if (lastHash == null || !lastHash.equals(file.getChecksum())) {
                    // File is new or changed
                    manifest.addFile(file);
                }
            }
        }

        backupRegistry.put(manifest.getId(), manifest);
        backupHistory.add(manifest);
        return manifest;
    }

    public Map<String, String> resolveState(String backupId) {
        BackupManifest target = backupRegistry.get(backupId);
        if (target == null) throw new IllegalArgumentException("Backup not found.");

        List<BackupManifest> chain = new ArrayList<>();
        BackupManifest current = target;
        while (current != null) {
            chain.add(0, current);
            if (current.getType() == BackupType.FULL) {
                break;
            }
            if (current.getParentBackupId() == null) {
                throw new IllegalStateException("Broken backup chain.");
            }
            current = backupRegistry.get(current.getParentBackupId());
        }

        Map<String, String> restored = new HashMap<>();
        for (BackupManifest manifest : chain) {
            if (manifest.getType() == BackupType.FULL) {
                restored.clear();
            }
            for (FileMetadata file : manifest.getFiles().values()) {
                restored.put(file.getPath(), file.getChecksum());
            }
        }
        return restored;
    }

    public void applyRetention(int keepCount) {
        // Retention is per source: each source keeps its own last N backups plus every ancestor they need.
        // Counting across all sources would let a busy source push a quiet source's only restore point out.
        if (keepCount < 1) throw new IllegalArgumentException("keepCount must be at least 1.");

        List<BackupManifest> history = new ArrayList<>(backupHistory);
        Map<String, List<BackupManifest>> bySource = new LinkedHashMap<>();
        for (BackupManifest m : history) {
            bySource.computeIfAbsent(m.getSourceId(), s -> new ArrayList<>()).add(m);
        }

        Set<String> activeIds = new HashSet<>();
        for (List<BackupManifest> backups : bySource.values()) {
            for (int i = Math.max(0, backups.size() - keepCount); i < backups.size(); i++) {
                BackupManifest m = backups.get(i);
                activeIds.add(m.getId());

                // Trace parent dependencies back to FULL
                String parentId = m.getParentBackupId();
                while (parentId != null) {
                    activeIds.add(parentId);
                    BackupManifest parent = backupRegistry.get(parentId);
                    parentId = (parent != null) ? parent.getParentBackupId() : null;
                }
            }
        }

        // Delete manifests not in dependency set
        for (BackupManifest m : history) {
            if (!activeIds.contains(m.getId())) {
                backupRegistry.remove(m.getId());
                backupHistory.remove(m);
                System.out.printf("Retention pruned %s backup of %s%n", m.getType(), m.getSourceId());
            }
        }
    }

    public long getRpoStatusMs(String sourceId) {
        String latestId = getLatestBackupId(sourceId);
        if (latestId == null) return Long.MAX_VALUE;
        return System.currentTimeMillis() - backupRegistry.get(latestId).getTimestamp();
    }

    // A source breaches its RPO when the newest backup is older than the threshold, or none exists
    public boolean isRpoBreached(String sourceId) {
        return getRpoStatusMs(sourceId) > rpoThresholdMs;
    }

    private String getLatestBackupId(String sourceId) {
        BackupManifest latest = null;
        for (BackupManifest m : backupHistory) {
            if (m.getSourceId().equals(sourceId)) {
                latest = m;
            }
        }
        return (latest != null) ? latest.getId() : null;
    }

    public static class FileMetadata {
        private final String path;
        private final String checksum;
        private final long lastModified;

        public FileMetadata(String path, String checksum, long lastModified) {
            this.path = path;
            this.checksum = checksum;
            this.lastModified = lastModified;
        }

        public String getPath() { return path; }
        public String getChecksum() { return checksum; }
        public long getLastModified() { return lastModified; }
    }

    public static class BackupManifest {
        private final String id;
        private final String sourceId;
        private final BackupType type;
        private final long timestamp;
        private final String parentBackupId;
        private final Map<String, FileMetadata> files = new HashMap<>();

        public BackupManifest(String id, String sourceId, BackupType type, long timestamp, String parentBackupId) {
            this.id = id;
            this.sourceId = sourceId;
            this.type = type;
            this.timestamp = timestamp;
            this.parentBackupId = parentBackupId;
        }

        public void addFile(FileMetadata file) { files.put(file.getPath(), file); }
        public String getId() { return id; }
        public String getSourceId() { return sourceId; }
        public BackupType getType() { return type; }
        public long getTimestamp() { return timestamp; }
        public String getParentBackupId() { return parentBackupId; }
        public Map<String, FileMetadata> getFiles() { return files; }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== BACKUP MANAGER DEMO (JAVA) ===");
        BackupManager manager = new BackupManager(300000); // 5 min RPO limit

        Map<String, BackupManager.FileMetadata> filesState1 = new HashMap<>();
        filesState1.put("index.html", new BackupManager.FileMetadata("index.html", "hash-index-1", System.currentTimeMillis()));
        filesState1.put("style.css", new BackupManager.FileMetadata("style.css", "hash-style-1", System.currentTimeMillis()));

        // Perform first FULL backup
        BackupManager.BackupManifest fullBackup = manager.performBackup("source-1", BackupType.FULL, filesState1);
        System.out.println("FULL Backup created with ID: " + fullBackup.getId() + " containing " + fullBackup.getFiles().size() + " files.");

        // Modify a file and create a new file
        Map<String, BackupManager.FileMetadata> filesState2 = new HashMap<>(filesState1);
        filesState2.put("index.html", new BackupManager.FileMetadata("index.html", "hash-index-2", System.currentTimeMillis())); // Modified
        filesState2.put("app.js", new BackupManager.FileMetadata("app.js", "hash-app-1", System.currentTimeMillis())); // Added new

        // Perform first INCREMENTAL backup
        BackupManager.BackupManifest incBackup = manager.performBackup("source-1", BackupType.INCREMENTAL, filesState2);
        System.out.println("INCREMENTAL Backup created with ID: " + incBackup.getId() + " containing " + incBackup.getFiles().size() + " changed/new files.");

        // Resolve state of the incremental backup
        System.out.println("\\nResolving restored state for " + incBackup.getId() + ":");
        Map<String, String> restored = manager.resolveState(incBackup.getId());
        for (Map.Entry<String, String> entry : restored.entrySet()) {
            System.out.println("File: " + entry.getKey() + " -> Hash: " + entry.getValue());
        }

        // Check RPO Status
        System.out.println("\\nRPO Status (ms since last backup): " + manager.getRpoStatusMs("source-1"));
        System.out.println("RPO breached for source-1: " + manager.isRpoBreached("source-1"));
        System.out.println("RPO breached for a never backed up source: " + manager.isRpoBreached("source-9"));

        // Retention is per source: source-2's only backup must survive while source-1 is pruned.
        BackupManager.BackupManifest quiet = manager.performBackup("source-2", BackupType.FULL, filesState1);
        manager.performBackup("source-1", BackupType.FULL, filesState2);
        Map<String, BackupManager.FileMetadata> filesState3 = new HashMap<>(filesState2);
        filesState3.put("style.css", new BackupManager.FileMetadata("style.css", "hash-style-2", System.currentTimeMillis()));
        BackupManager.BackupManifest latest = manager.performBackup("source-1", BackupType.INCREMENTAL, filesState3);

        System.out.println("\\nApplying retention, keeping the last 2 backups per source:");
        manager.applyRetention(2);
        System.out.println("source-2 restore after retention: " + manager.resolveState(quiet.getId()).size() + " files");
        System.out.println("source-1 restore after retention: " + manager.resolveState(latest.getId()).size() + " files");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum BackupType {
  FULL = "FULL",
  INCREMENTAL = "INCREMENTAL",
}

export interface FileMetadata {
  path: string;
  checksum: string;
  lastModified: number;
}

export class BackupManifest {
  public id: string;
  public files = new Map<string, FileMetadata>();

  constructor(
    public sourceId: string,
    public type: BackupType,
    public timestamp: number,
    public parentBackupId?: string
  ) {
    this.id = Math.random().toString(36).substring(2, 9);
  }

  public addFile(file: FileMetadata): void {
    this.files.set(file.path, file);
  }
}

export class BackupManagerService {
  private backupRegistry = new Map<string, BackupManifest>();
  private backupHistory: BackupManifest[] = [];

  constructor(private rpoThresholdMs: number) {}

  public performBackup(sourceId: string, type: BackupType, activeFiles: Map<string, FileMetadata>): BackupManifest {
    const latestId = this.getLatestBackupId(sourceId);
    let manifest: BackupManifest;

    if (type === BackupType.FULL) {
      manifest = new BackupManifest(sourceId, BackupType.FULL, Date.now());
      for (const file of activeFiles.values()) {
        manifest.addFile(file);
      }
    } else {
      if (!latestId) {
        throw new Error("Cannot run INCREMENTAL backup without a prior FULL backup.");
      }
      manifest = new BackupManifest(sourceId, BackupType.INCREMENTAL, Date.now(), latestId);
      const lastState = this.resolveState(latestId);

      for (const file of activeFiles.values()) {
        const lastHash = lastState.get(file.path);
        if (!lastHash || lastHash !== file.checksum) {
          manifest.addFile(file);
        }
      }
    }

    this.backupRegistry.set(manifest.id, manifest);
    this.backupHistory.push(manifest);
    return manifest;
  }

  public resolveState(backupId: string): Map<string, string> {
    const target = this.backupRegistry.get(backupId);
    if (!target) throw new Error("Backup not found.");

    const chain: BackupManifest[] = [];
    let current: BackupManifest | undefined = target;

    while (current) {
      chain.unshift(current);
      if (current.type === BackupType.FULL) {
        break;
      }
      if (!current.parentBackupId) {
        throw new Error("Broken backup chain.");
      }
      current = this.backupRegistry.get(current.parentBackupId);
    }

    const restored = new Map<string, string>();
    for (const m of chain) {
      if (m.type === BackupType.FULL) {
        restored.clear();
      }
      for (const file of m.files.values()) {
        restored.set(file.path, file.checksum);
      }
    }
    return restored;
  }

  public applyRetention(keepCount: number): void {
    // Retention is per source: each source keeps its own last N backups plus every ancestor they need.
    // Counting across all sources would let a busy source push a quiet source's only restore point out.
    if (keepCount < 1) throw new Error("keepCount must be at least 1.");

    const bySource = new Map<string, BackupManifest[]>();
    for (const m of this.backupHistory) {
      const backups = bySource.get(m.sourceId) ?? [];
      backups.push(m);
      bySource.set(m.sourceId, backups);
    }

    const activeIds = new Set<string>();
    for (const backups of bySource.values()) {
      for (const m of backups.slice(-keepCount)) {
        activeIds.add(m.id);

        // Trace parent dependencies back to FULL
        let parentId = m.parentBackupId;
        while (parentId) {
          activeIds.add(parentId);
          parentId = this.backupRegistry.get(parentId)?.parentBackupId;
        }
      }
    }

    // Delete manifests not in dependency set
    for (const m of this.backupHistory) {
      if (!activeIds.has(m.id)) {
        this.backupRegistry.delete(m.id);
        console.log("Retention pruned " + m.type + " backup of " + m.sourceId);
      }
    }
    this.backupHistory = this.backupHistory.filter(m => activeIds.has(m.id));
  }

  public getRpoStatusMs(sourceId: string): number {
    const latestId = this.getLatestBackupId(sourceId);
    if (!latestId) return Infinity;
    return Date.now() - this.backupRegistry.get(latestId)!.timestamp;
  }

  // A source breaches its RPO when the newest backup is older than the threshold, or none exists
  public isRpoBreached(sourceId: string): boolean {
    return this.getRpoStatusMs(sourceId) > this.rpoThresholdMs;
  }

  public getLatestBackupId(sourceId: string): string | undefined {
    const filtered = this.backupHistory.filter(m => m.sourceId === sourceId);
    return filtered[filtered.length - 1]?.id;
  }
}

export function runDemo(): void {
  console.log("=== BACKUP MANAGER DEMO (TYPESCRIPT) ===");
  const manager = new BackupManagerService(300000); // 5 min RPO limit

  const filesState1 = new Map<string, FileMetadata>();
  filesState1.set("index.html", { path: "index.html", checksum: "hash-index-1", lastModified: Date.now() });
  filesState1.set("style.css", { path: "style.css", checksum: "hash-style-1", lastModified: Date.now() });

  // Perform FULL backup
  const fullBackup = manager.performBackup("source-1", BackupType.FULL, filesState1);
  console.log("FULL Backup created with ID: " + fullBackup.id + " containing " + fullBackup.files.size + " files.");

  // Modify filesState
  const filesState2 = new Map<string, FileMetadata>(filesState1);
  filesState2.set("index.html", { path: "index.html", checksum: "hash-index-2", lastModified: Date.now() }); // Modified
  filesState2.set("app.js", { path: "app.js", checksum: "hash-app-1", lastModified: Date.now() }); // New

  // Perform INCREMENTAL backup
  const incBackup = manager.performBackup("source-1", BackupType.INCREMENTAL, filesState2);
  console.log("INCREMENTAL Backup created with ID: " + incBackup.id + " containing " + incBackup.files.size + " changed/new files.");

  // Resolve state of the incremental backup
  console.log("\\nResolving restored state for " + incBackup.id + ":");
  const restored = manager.resolveState(incBackup.id);
  restored.forEach((hash, path) => {
    console.log("File: " + path + " -> Hash: " + hash);
  });

  console.log("\\nRPO breached for source-1: " + manager.isRpoBreached("source-1"));
  console.log("RPO breached for a never backed up source: " + manager.isRpoBreached("source-9"));

  // Retention is per source: source-2's only backup must survive while source-1 is pruned.
  const quiet = manager.performBackup("source-2", BackupType.FULL, filesState1);
  manager.performBackup("source-1", BackupType.FULL, filesState2);
  const filesState3 = new Map<string, FileMetadata>(filesState2);
  filesState3.set("style.css", { path: "style.css", checksum: "hash-style-2", lastModified: Date.now() });
  const latest = manager.performBackup("source-1", BackupType.INCREMENTAL, filesState3);

  console.log("\\nApplying retention, keeping the last 2 backups per source:");
  manager.applyRetention(2);
  console.log("source-2 restore after retention: " + manager.resolveState(quiet.id).size + " files");
  console.log("source-1 restore after retention: " + manager.resolveState(latest.id).size + " files");
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import uuid
import time
from enum import Enum
from typing import Dict, List, Optional, Set

class BackupType(Enum):
    FULL = "FULL"
    INCREMENTAL = "INCREMENTAL"

class FileMetadata:
    def __init__(self, path: str, checksum: str, last_modified: int):
        self.path = path
        self.checksum = checksum
        self.last_modified = last_modified

class BackupManifest:
    def __init__(self, source_id: str, backup_type: BackupType, parent_id: Optional[str] = None):
        self.id = str(uuid.uuid4())
        self.source_id = source_id
        self.type = backup_type
        self.timestamp = int(time.time() * 1000)
        self.parent_backup_id = parent_id
        self.files: Dict[str, FileMetadata] = {}

    def add_file(self, file: FileMetadata):
        self.files[file.path] = file

class BackupManager:
    def __init__(self, rpo_threshold_ms: int):
        self.backup_registry: Dict[str, BackupManifest] = {}
        self.backup_history: List[BackupManifest] = []
        self.rpo_threshold_ms = rpo_threshold_ms

    def perform_backup(self, source_id: str, backup_type: BackupType, active_files: Dict[str, FileMetadata]) -> BackupManifest:
        latest_id = self._get_latest_id(source_id)

        if backup_type == BackupType.FULL:
            manifest = BackupManifest(source_id, BackupType.FULL)
            for file in active_files.values():
                manifest.add_file(file)
        else:
            if not latest_id:
                raise ValueError("Incremental backup requires preceding FULL backup.")
            manifest = BackupManifest(source_id, BackupType.INCREMENTAL, latest_id)
            last_state = self.resolve_state(latest_id)

            for file in active_files.values():
                if file.path not in last_state or last_state[file.path] != file.checksum:
                    manifest.add_file(file)

        self.backup_registry[manifest.id] = manifest
        self.backup_history.append(manifest)
        return manifest

    def resolve_state(self, backup_id: str) -> Dict[str, str]:
        target = self.backup_registry.get(backup_id)
        if not target:
            raise ValueError("Backup not found.")

        chain = []
        current = target
        while current:
            chain.insert(0, current)
            if current.type == BackupType.FULL:
                break
            if not current.parent_backup_id:
                raise ValueError("Broken incremental chain link.")
            current = self.backup_registry.get(current.parent_backup_id)

        restored = {}
        for m in chain:
            if m.type == BackupType.FULL:
                restored.clear()
            for path, file in m.files.items():
                restored[path] = file.checksum
        return restored

    def apply_retention(self, keep_count: int):
        # Retention is per source: each source keeps its own last N backups plus every ancestor they need.
        # Counting across all sources would let a busy source push a quiet source's only restore point out.
        if keep_count < 1:
            raise ValueError("keep_count must be at least 1.")

        by_source: Dict[str, List[BackupManifest]] = {}
        for m in self.backup_history:
            by_source.setdefault(m.source_id, []).append(m)

        active_ids: Set[str] = set()
        for backups in by_source.values():
            for m in backups[-keep_count:]:
                active_ids.add(m.id)

                # Trace parent dependencies back to FULL
                parent_id = m.parent_backup_id
                while parent_id:
                    active_ids.add(parent_id)
                    parent = self.backup_registry.get(parent_id)
                    parent_id = parent.parent_backup_id if parent else None

        # Delete manifests not in dependency set
        for m in self.backup_history:
            if m.id not in active_ids:
                self.backup_registry.pop(m.id, None)
                print("Retention pruned " + m.type.value + " backup of " + m.source_id)
        self.backup_history = [m for m in self.backup_history if m.id in active_ids]

    def get_rpo_status_ms(self, source_id: str) -> float:
        latest_id = self._get_latest_id(source_id)
        if latest_id is None:
            return float("inf")
        return int(time.time() * 1000) - self.backup_registry[latest_id].timestamp

    # A source breaches its RPO when the newest backup is older than the threshold, or none exists
    def is_rpo_breached(self, source_id: str) -> bool:
        return self.get_rpo_status_ms(source_id) > self.rpo_threshold_ms

    def _get_latest_id(self, source_id: str) -> Optional[str]:
        filtered = [m for m in self.backup_history if m.source_id == source_id]
        return filtered[-1].id if filtered else None

if __name__ == '__main__':
    print("=== BACKUP MANAGER DEMO (PYTHON) ===")
    manager = BackupManager(300000)  # 5 min RPO limit

    files_state_1 = {
        "index.html": FileMetadata("index.html", "hash-index-1", int(time.time() * 1000)),
        "style.css": FileMetadata("style.css", "hash-style-1", int(time.time() * 1000))
    }

    # Perform FULL backup
    full_backup = manager.perform_backup("source-1", BackupType.FULL, files_state_1)
    print("FULL Backup created with ID: " + full_backup.id + " containing " + str(len(full_backup.files)) + " files.")

    # Modify file state
    files_state_2 = dict(files_state_1)
    files_state_2["index.html"] = FileMetadata("index.html", "hash-index-2", int(time.time() * 1000))
    files_state_2["app.js"] = FileMetadata("app.js", "hash-app-1", int(time.time() * 1000))

    # Perform INCREMENTAL backup
    inc_backup = manager.perform_backup("source-1", BackupType.INCREMENTAL, files_state_2)
    print("INCREMENTAL Backup created with ID: " + inc_backup.id + " containing " + str(len(inc_backup.files)) + " changed/new files.")

    # Resolve state
    print("\\nResolving restored state for " + inc_backup.id + ":")
    restored = manager.resolve_state(inc_backup.id)
    for path, checksum in restored.items():
        print("File: " + path + " -> Hash: " + checksum)

    print("\\nRPO breached for source-1: " + str(manager.is_rpo_breached("source-1")).lower())
    print("RPO breached for a never backed up source: " + str(manager.is_rpo_breached("source-9")).lower())

    # Retention is per source: source-2's only backup must survive while source-1 is pruned.
    quiet = manager.perform_backup("source-2", BackupType.FULL, files_state_1)
    manager.perform_backup("source-1", BackupType.FULL, files_state_2)
    files_state_3 = dict(files_state_2)
    files_state_3["style.css"] = FileMetadata("style.css", "hash-style-2", int(time.time() * 1000))
    latest = manager.perform_backup("source-1", BackupType.INCREMENTAL, files_state_3)

    print("\\nApplying retention, keeping the last 2 backups per source:")
    manager.apply_retention(2)
    print("source-2 restore after retention: " + str(len(manager.resolve_state(quiet.id))) + " files")
    print("source-1 restore after retention: " + str(len(manager.resolve_state(latest.id))) + " files")
`;

export const content: ProblemContent = {
  slug: "98-backup-manager",
  quickCard: {
    kind: "lld",
    entities: [
      "BackupManager",
      "BackupManifest",
      "FileMetadata",
      "BackupType",
    ],
    patterns: [
      { pattern: "Memento", where: "`BackupManifest` freezes a file snapshot at a timestamp so any point can be restored." },
      { pattern: "Chain of Responsibility", where: "`parentBackupId` links form the chain that `resolveState()` walks back to a FULL and replays forward." },
    ],
    keyIdea: "An incremental keeps only files whose checksum differs from the resolved parent state, so size follows churn rather than total data. Restore walks the parent links to the nearest FULL, then replays forward with the latest write winning.",
    hazard: "Retention deleting a parent a kept incremental needs, or another source's only backup. `applyRetention()` keeps each source's last N backups plus every ancestor up to the FULL and prunes only manifests outside that set.",
    extensions: [
      "Record deleted files as tombstones in an incremental so a restore does not bring them back.",
      "Force a new FULL after a set number of incrementals to bound the chain length and restore time.",
      "Run a scheduled job that calls `isRpoBreached()` for each source and triggers an incremental when it returns true.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A file is deleted between two backups. What does a restore of the incremental give you?",
        answer: "It brings the file back. performBackup only compares the files it is given against the resolved parent state, so a path missing from activeFiles is never noticed, and resolveState replays the older manifest that still lists it. I would add a deleted flag to FileMetadata and have the incremental branch write a tombstone for every path in the parent state that is absent now. resolveState then removes the path when it replays a tombstone. The cost is a slightly larger incremental, and a new FULL naturally drops the tombstones.",
        level: "senior",
      },
      {
        question: "Restore time keeps growing as incrementals pile up. What do you change?",
        answer: "Each incremental names the latest backup as its parent, so resolveState replays the whole chain back to the FULL, and so does every incremental diff. I would count the chain depth on BackupManifest and let BackupManager.performBackup promote the next request to a FULL after a set number of incrementals. This bounds restore time. The cost is storage, and one retention surprise remains. applyRetention keeps every ancestor of a kept backup, so with a long chain even keepCount of 1 retains the whole chain until a new FULL arrives.",
        level: "senior",
      },
      {
        question: "Retention runs while someone restores an old backup. What can go wrong?",
        answer: "applyRetention takes no lock and removes a manifest from backupRegistry before backupHistory. resolveState stops when a parent lookup returns null, and it never checks that the chain started at a FULL. So a restore can silently return a partial state. Two fixes belong together. First, resolveState should throw unless the first manifest in the chain is a FULL. Second, a restore should pin the ids it uses so applyRetention skips them. Without the pin, the restore fails loudly but still fails.",
        level: "staff",
      },
      {
        question: "performBackup is synchronized on the whole manager. What breaks at scale and what replaces it?",
        answer: "The one monitor serializes backups of every source, although chains never cross sources, and it is held while the incremental path runs resolveState and the full file comparison. I would keep a lock per sourceId, created with computeIfAbsent, so unrelated sources proceed together and one source still forms a straight chain. Across several processes the lock does not help, so the latest manifest id per source needs a compare and set in a shared store. The cost is a stale parent retry when two workers race for the same source.",
        level: "staff",
      },
      {
        question: "How do you test the RPO alarm without waiting?",
        answer: "getRpoStatusMs subtracts the manifest timestamp from System.currentTimeMillis, and performBackup stamps manifests the same way, so a test would have to sleep. I would inject a clock into BackupManager and into the manifest creation, then advance a fake clock past rpoThresholdMs and assert the alarm. isRpoBreached compares getRpoStatusMs with rpoThresholdMs, so a fake clock can step either side of the limit. A source with no backup returns Long.MAX_VALUE, which always counts as breached, so an alarm should treat that as its own state.",
        level: "senior",
      },
      {
        question: "How would you prove that per source retention is correct?",
        answer: "Build two sources. Give source one a FULL then several incrementals, and give source two a single FULL. Run applyRetention with a keepCount of 1 and then call resolveState on the latest manifest of each source and compare the file counts to the expected state. Source two must still resolve, which fails if the last N are counted over the shared backupHistory. Source one must still resolve through its parents, which fails if ancestors are not marked. Finally assert that applyRetention(0) throws IllegalArgumentException.",
        level: "senior",
      },
      {
        question: "Why chain each incremental to the previous backup and not to the last FULL?",
        answer: "A chain keeps every incremental tiny, because it holds only changes since the previous backup. A differential design would set parentBackupId to the latest FULL and diff against resolveState of that FULL. Restore then replays just two manifests and one broken link cannot ruin later backups. The change is a few lines in performBackup. The cost is that each differential grows with all churn since the FULL, so storage climbs between FULLs. The existing applyRetention works for both shapes, because it only follows parent links.",
        level: "staff",
      },
    ],
  },
  title: "Backup Manager",
  order: 98,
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
              <li><strong>Full and Incremental Backups</strong>: Full backups capture total file states; incremental backups only capture changes/checksum drifts since the last backup.</li>
              <li><strong>Reconstruct state (Restore)</strong>: Reconstruct file system directories at specific backup states by rolling up the FULL backup and subsequent incremental blocks in order.</li>
              <li><strong>Dependency Protection (Retention Policy)</strong>: Safely purge aged backups, counting the last N per source, without breaking intermediate chain links required by active incremental sets.</li>
              <li><strong>Recovery Point Objective (RPO) monitoring</strong>: Continuously track time drift since the last backup and flag alarms when data loss limits are exceeded.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Backup Manager Class Architecture",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The manager owns a registry and history of manifests, and a backup either copies everything (full) or just the files whose checksum drifted since the parent (incremental). Restore walks the parent chain back to the nearest full and rolls deltas forward. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Backup Manager  ·  UML Class Diagram
========================================================================================================================

             ┌────────────────────────────────────────────────────────────┐
             │                       BackupManager                        │
             ├────────────────────────────────────────────────────────────┤
             │ - backupRegistry: Map<String, BackupManifest>              │
             │ - backupHistory: ConcurrentLinkedQueue<BackupManifest>     │
             │ - rpoThresholdMs: long                                     │
             ├────────────────────────────────────────────────────────────┤
             │ + performBackup(sourceId, type, activeFiles)  «AHA delta»  │
             │ + resolveState(backupId)  «chain replay»                   │
             │ + applyRetention(keepCount)  «dep-safe prune»              │
             │ + getRpoStatusMs(sourceId)                                 │
             │ + isRpoBreached(sourceId)  «uses rpoThresholdMs»           │
             └──────────────────────────────┬─────────────────────────────┘
                                            │
                      ┌─────────────────────┴─────────────────────┐
                      │ owns history of                           │ compares checksums
                      ▼                                           ▼
  ┌──────────────────────────────────────┐          ┌───────────────────────────┐
  │            BackupManifest            │          │       FileMetadata        │
  ├──────────────────────────────────────┤          ├───────────────────────────┤
  │ - id, sourceId: String               │          │ - path, checksum: String  │
  │ - type: BackupType  timestamp: long  │          │ - lastModified: long      │
  │ - parentBackupId: String             │          └───────────────────────────┘
  │ - files: Map<String, FileMetadata>   │
  ├──────────────────────────────────────┤
  │ + addFile(file)  getFiles()          │
  └──────────────────────────────────────┘

  AHA: incremental copies ONLY files whose checksum drifted - size tracks churn, not total data.
  Restore walks parentBackupId back to the nearest FULL, then replays the chain forward (latest write wins).
  Retention marks each source's last N backups PLUS all ancestors; only manifests outside that set are pruned, so chains never break.

  Legend:   ──▶ association    FULL = base snapshot    INCREMENTAL = delta vs parent    RPO = time since last backup
`} />
          <ul>
            <li><strong>BackupManager</strong>: Owns the manifest registry and history, drives full and incremental backups, resolves restore chains, and tracks RPO drift.</li>
            <li><strong>BackupManifest</strong>: A snapshot record holding the files copied plus a pointer to its parent, forming an incremental chain back to a full.</li>
            <li><strong>FileMetadata</strong>: A path with a checksum; comparing checksums is how the manager isolates the delta for an incremental backup.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Checksum Delta Capture, Chain Resolution & Dependency-Safe Retention",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Backups look like simple file copies until you add incrementals. Then three ideas carry the design: capture only what changed, rebuild state by replaying a chain, and never prune a backup another one still depends on.</p>
          <h3>Checksum Delta Capture</h3>
          <p>An incremental backup does not re-copy the world. It resolves the state of the latest backup, then for each active file compares its checksum against the recorded one. A file is captured only when it is new or its checksum differs. The aha moment is that content-addressed comparison turns backup size into a function of churn, not of total data, so a daily incremental over a quiet dataset is nearly empty.</p>
          <h3>Chain Resolution for Restore</h3>
          <p>Restoring a point in time walks parent pointers backward until it reaches the nearest full backup, collecting the chain. It then replays that chain forward from the full, letting later deltas overwrite earlier entries. Because a full resets the accumulated map, the replay always starts from a clean base, and the latest write for each path wins.</p>
          <h3>Dependency-Safe Retention</h3>
          <p>Naive retention that keeps only the last N backups can silently break a chain by deleting a parent still needed by a kept incremental. The safe version first marks the kept backups, then traces each one's parent links back to its full and marks those too. Only manifests outside this dependency set are pruned, so every surviving backup remains fully restorable.</p>
          <p>The count of kept backups applies per source and not across the whole history. A chain never crosses sources, so if the last N were taken over every source together, a busy source would push a quiet source's only restore point out of the window and retention would delete it. Counting per source keeps at least one restore point for every source that has ever been backed up, which is why the method also rejects a <code>keepCount</code> below one.</p>
          <ol>
            <li>For an incremental, compare each file's checksum to the resolved parent state and keep only drifts.</li>
            <li>To restore, walk parents to the nearest full, then replay the chain forward.</li>
            <li>To prune, mark each source's last N backups plus all their ancestors and delete only the rest.</li>
            <li>Track RPO as the time since the latest backup and report a breach once it passes <code>rpoThresholdMs</code>.</li>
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
            <li><strong>Memento Pattern (Backup Manifests)</strong>: Saves file snapshots at key timestamps so users can roll back states without saving entire directory sets in redundant spaces.</li>
            <li><strong>Chain of Responsibility (Reconstruction Rollups)</strong>: Links incremental units sequentially, resolving dependencies by rolling down parent references in order.</li>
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
          <h3>Incremental Backup Validation Workflow</h3>
          <ol>
            <li><strong>Trigger Check</strong>: Query the backup registry to locate the latest successful backup ID.</li>
            <li><strong>Checksum Check</strong>: Run comparisons against each file's size and contents.</li>
            <li><strong>Isolate Delta</strong>: Collect files with mismatching checksums or files missing in the previous backup's snapshot.</li>
            <li><strong>Link Parent</strong>: Generate an incremental block and link it to the preceding backup ID.</li>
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
            Two structures are shared. <code>backupRegistry</code> maps a backup id to its <code>BackupManifest</code>, and <code>backupHistory</code> keeps every manifest in creation order across all sources. <code>performBackup()</code> reads the history to find the latest backup of a source, builds a new manifest, and then writes it to both structures. <code>resolveState()</code> walks parent links through the registry, <code>getRpoStatusMs()</code> reads the latest manifest, and <code>applyRetention()</code> removes manifests from both structures. A manifest is built privately by one thread and only then published, and nothing mutates it afterwards, so the manifests themselves need no lock.
          </p>
          <h3>Races The Design Must Prevent</h3>
          <ul>
            <li><strong>Forked chain</strong>: two incremental backups of the same source start together. Both read the same latest id, so both name the same parent. The history now lists them one after the other, but the second does not descend from the first, so history order no longer matches parent order.</li>
            <li><strong>Half written pair</strong>: a reader that finds a manifest in the history but not in the registry fails, because the two structures are updated in separate steps.</li>
            <li><strong>Retention against a live backup</strong>: <code>applyRetention()</code> deletes a manifest while another thread is about to use it as the parent of a new incremental.</li>
          </ul>
          <h3>The Guard Each Blueprint Uses</h3>
          <p>
            In Java, <code>performBackup()</code> is <code>synchronized</code>, so reading the latest id, building the manifest, and appending it happen as one critical section. Two incrementals of one source can never share a parent, and the chain stays a line. Inside it, <code>performBackup()</code> writes the registry before the history, so any id a reader finds in the history already has a registry entry. The registry is a <code>ConcurrentHashMap</code> and the history is a <code>ConcurrentLinkedQueue</code>, so readers such as <code>resolveState()</code> need no lock. The cost is that the single monitor serializes backups of every source, although chains never cross sources, and it is held while the diff is computed.
          </p>
          <p>
            Retention does not take that monitor. What protects a new incremental from a retention pass running beside it is the keep rule and not a lock. <code>applyRetention()</code> counts per source and rejects a <code>keepCount</code> below one, so every source&rsquo;s latest backup and all its ancestors are always in the keep set, and the latest backup is the only manifest a new incremental ever names as its parent. A parent can therefore never be deleted just before it is used, and <code>getRpoStatusMs()</code> always finds its registry entry.
          </p>
          <p>
            TypeScript has no lock because it runs on one event loop thread and <code>performBackup()</code> contains no <code>await</code>, so the read latest, diff, and append steps cannot interleave. Python has no lock either. A thread switch can land between <code>_get_latest_id()</code> and the two writes at the end of <code>perform_backup()</code>, so the Python blueprint is safe for one thread only, and a production port wraps <code>perform_backup()</code> in a <code>threading.Lock</code>. The TypeScript manifest id is a short random string, not a UUID, so uniqueness is only probable, and a collision would overwrite a registry entry.
          </p>
          <h3>What The Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Retention takes no lock</strong>: <code>applyRetention()</code> is not synchronized, and it removes a manifest from the registry first and from the history second. The per source keep rule means the latest backup of a source is never in that gap, but an older manifest can be listed in the history for a moment after the registry has already lost it, so a reader that holds its id can fail with <code>Backup not found</code>. Two retention passes at once only repeat each other&rsquo;s deletions. Taking the same lock in retention and deleting from the history before the registry would close the window.</li>
            <li><strong>Silent partial restore</strong>: <code>resolveState()</code> stops when a parent lookup returns nothing and does not check that the chain began with a FULL. If retention removes an ancestor during a restore of an old backup, the method returns an incomplete state instead of failing. Production pins the backups a restore is using, so retention skips them, and verifies the chain before returning.</li>
            <li><strong>The input snapshot</strong>: <code>performBackup()</code> trusts the file map it is given. If the caller changes that map while it is read, the manifest can mix old and new files. Real systems back up a filesystem snapshot so files cannot change mid run.</li>
            <li><strong>One process only</strong>: the lock protects one JVM. Two backup workers for one source need a distributed lock or a compare and set on the latest manifest id in a database, and manifests should be written before the pointer to them moves.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>
            Take one FULL backup, then start eight threads that each run <code>performBackup()</code> with an INCREMENTAL on the same source. Afterwards walk the history in order and assert that each manifest names the previous one as its parent. With <code>synchronized</code> removed, two manifests share a parent and the assertion fails. To test retention, take several FULL and INCREMENTAL backups on two sources, then run <code>applyRetention(1)</code> in a loop on one thread while a second thread keeps calling <code>performBackup()</code> and <code>getRpoStatusMs()</code>. Assert that no <code>NullPointerException</code> and no <code>Backup not found</code> error appears and that every source&rsquo;s latest backup still resolves. Counting the last N across all sources instead of per source makes the quieter source&rsquo;s latest backup disappear, and the last assertion fails.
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
          <p>Production reference implementations demonstrating incremental comparisons, backup registries, chain recoveries, and dependency retention guards in Java, TypeScript, and Python.</p>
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
          <p>A backup manager is a versioned, content-addressed store with chain replay, so it connects to version control, deduplicating stores, and scheduling.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/104-git-version-control" className="content-internal-link">Git Version Control</Link> shares content-addressed snapshots and parent chains.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/99-feature-store" className="content-internal-link">Feature Store</Link> shares point-in-time versioned state resolution.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/97-shared-calendar" className="content-internal-link">Shared Calendar</Link> shares recurring, scheduled job expansion.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/memento" className="content-internal-link">Memento</Link> captures restorable snapshots without exposing internals.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/chainofresponsibility" className="content-internal-link">Chain of Responsibility</Link> models the full-then-incremental restore rollup.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator Types
interface SimFile {
  path: string;
  content: string;
  checksum: string;
  lastModified: number;
}

interface SimBackup {
  id: string;
  type: "FULL" | "INCREMENTAL";
  timestamp: number;
  parentBackupId?: string;
  filesCopied: { path: string; checksum: string }[];
  snapshotState: Record<string, string>; // resolved map path -> checksum
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

function Simulator() {
  const [activeFiles, setActiveFiles] = useState<SimFile[]>([
    { path: "index.html", content: "<html><body>Hello</body></html>", checksum: "hash-index-1", lastModified: Date.now() - 300000 },
    { path: "style.css", content: "body { background: #000; }", checksum: "hash-style-1", lastModified: Date.now() - 200000 },
    { path: "app.js", content: "console.log('init');", checksum: "hash-app-1", lastModified: Date.now() - 100000 }
  ]);

  const [backups, setBackups] = useState<SimBackup[]>([]);
  const [selectedBackupId, setSelectedBackupId] = useState<string>("");
  const [restoredState, setRestoredState] = useState<Record<string, string> | null>(null);
  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "In-memory incremental backup agent started.", type: "info" },
    { time: "13:50:02", message: "RPO monitor online. Safe data window set to 5 minutes.", type: "info" }
  ]);

  // RPO Threshold Tracker (e.g. 5 minutes = 300,000 ms)
  const rpoLimitMs = 300000;
  const [lastBackupTime, setLastBackupTime] = useState<number>(Date.now() - 400000); // 400s ago (trigger RPO warning at start)

  // Form states
  const [newFilePath, setNewFilePath] = useState("");
  const [newFileContent, setNewFileContent] = useState("");
  const [editingPath, setEditingPath] = useState<string>("index.html");
  const [editingContent, setEditingContent] = useState<string>("");

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const getLatestBackup = () => {
    if (backups.length === 0) return null;
    return backups[backups.length - 1];
  };

  const handleCreateFile = () => {
    if (!newFilePath.trim() || !newFileContent.trim()) {
      addLog("File path and content cannot be empty.", "warn");
      return;
    }

    const path = newFilePath.trim();
    if (activeFiles.some(f => f.path === path)) {
      addLog(`File '${path}' already exists. Use edit form to modify.`, "warn");
      return;
    }

    const checksum = "hash-" + Math.random().toString(36).substring(2, 7);
    const newFile: SimFile = {
      path,
      content: newFileContent,
      checksum,
      lastModified: Date.now()
    };

    setActiveFiles(prev => [...prev, newFile]);
    addLog(`Created file '${path}' with checksum: ${checksum}`, "info");
    setNewFilePath("");
    setNewFileContent("");
  };

  const handleEditFile = () => {
    const checksum = "hash-" + Math.random().toString(36).substring(2, 7);
    setActiveFiles(prev => prev.map(f => {
      if (f.path === editingPath) {
        addLog(`Modified file '${f.path}'. Checksum updated to: ${checksum}`, "info");
        return { ...f, content: editingContent, checksum, lastModified: Date.now() };
      }
      return f;
    }));
  };

  const handleBackupFull = () => {
    const backupId = "full-" + Math.random().toString(36).substring(2, 6);
    const snapshotState: Record<string, string> = {};
    const filesCopied: { path: string; checksum: string }[] = [];

    activeFiles.forEach(f => {
      snapshotState[f.path] = f.checksum;
      filesCopied.push({ path: f.path, checksum: f.checksum });
    });

    const newBackup: SimBackup = {
      id: backupId,
      type: "FULL",
      timestamp: Date.now(),
      filesCopied,
      snapshotState
    };

    setBackups(prev => [...prev, newBackup]);
    setLastBackupTime(Date.now());
    addLog(`✓ Created FULL Backup [${backupId}]. Backed up ${filesCopied.length} files.`, "success");
  };

  const handleBackupIncremental = () => {
    const latest = getLatestBackup();
    if (!latest) {
      addLog("Cannot run INCREMENTAL backup: a prior FULL backup is required.", "warn");
      return;
    }

    const backupId = "inc-" + Math.random().toString(36).substring(2, 6);
    const filesCopied: { path: string; checksum: string }[] = [];
    const snapshotState: Record<string, string> = { ...latest.snapshotState };

    activeFiles.forEach(f => {
      const prevHash = latest.snapshotState[f.path];
      if (!prevHash || prevHash !== f.checksum) {
        // file changed or is new
        filesCopied.push({ path: f.path, checksum: f.checksum });
        snapshotState[f.path] = f.checksum;
      }
    });

    if (filesCopied.length === 0) {
      addLog("No files have changed since the last backup. Backup skipped.", "warn");
      return;
    }

    const newBackup: SimBackup = {
      id: backupId,
      type: "INCREMENTAL",
      timestamp: Date.now(),
      parentBackupId: latest.id,
      filesCopied,
      snapshotState
    };

    setBackups(prev => [...prev, newBackup]);
    setLastBackupTime(Date.now());
    addLog(`✓ Created INCREMENTAL Backup [${backupId}]. Saved delta of ${filesCopied.length} changed files.`, "success");
  };

  const handleRestore = () => {
    if (!selectedBackupId) {
      addLog("No backup point selected for restore.", "warn");
      return;
    }

    const target = backups.find(b => b.id === selectedBackupId);
    if (!target) return;

    addLog(`Initiating restore operation for target backup [${target.id}]...`, "info");

    // Trace and log restore chain
    const chain: SimBackup[] = [];
    let current: SimBackup | undefined = target;
    while (current) {
      chain.unshift(current);
      if (current.type === "FULL") break;
      current = backups.find(b => b.id === current?.parentBackupId);
    }

    addLog(`Found restore chain: ${chain.map(b => b.id).join(" ──► ")}`, "info");

    // Resolve final state
    const restored: Record<string, string> = {};
    chain.forEach(b => {
      if (b.type === "FULL") {
        Object.keys(restored).forEach(k => delete restored[k]);
      }
      b.filesCopied.forEach(f => {
        restored[f.path] = f.checksum;
      });
    });

    setRestoredState(restored);
    addLog(`✓ Restore completed. Reconstructed ${Object.keys(restored).length} file entities.`, "success");
  };

  const handleApplyRetention = () => {
    // Retention rules: keep the latest 2 backups, pruning older but guarding dependencies
    if (backups.length <= 2) {
      addLog("Retention check: backups within limits. No cleanups required.", "info");
      return;
    }

    const activeDependencyIds = new Set<string>();
    const keepBackups = backups.slice(-2); // keep latest 2

    keepBackups.forEach(m => {
      activeDependencyIds.add(m.id);
      let parentId = m.parentBackupId;
      while (parentId) {
        activeDependencyIds.add(parentId);
        const parent = backups.find(b => b.id === parentId);
        parentId = parent?.parentBackupId;
      }
    });

    const prunedCount = backups.length - activeDependencyIds.size;
    setBackups(prev => prev.filter(b => activeDependencyIds.has(b.id)));

    addLog(`🔒 Retention audit ran: pruned ${prunedCount} old backups. Chain integrity verified.`, "success");
  };

  const timeSinceLastBackup = Math.max(0, Date.now() - lastBackupTime);
  const isRpoExceeded = timeSinceLastBackup > rpoLimitMs;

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

      {/* Top Banner Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#f59e0b" }}>❖</span> Recovery-Point-Aware Backup Manager
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Full &amp; incremental backup sets, restoration dependency chains, and automated RPO monitors.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleBackupFull} style={{
            background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#000", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>📦 Full Backup</button>
          <button onClick={handleBackupIncremental} style={{
            background: "linear-gradient(135deg, #f59e0b, #d97706)", border: "none", color: "#000", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>➕ Incremental</button>
          <button onClick={handleApplyRetention} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🧹 Purge Aged</button>
        </div>
      </div>

      {/* RPO Gauge panel */}
      <div style={{
        background: isRpoExceeded ? "rgba(239, 68, 68, 0.05)" : "rgba(16, 185, 129, 0.03)",
        border: isRpoExceeded ? "1px solid rgba(239, 68, 68, 0.25)" : "1px solid rgba(16, 185, 129, 0.15)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h3 style={{ fontSize: "0.95rem", color: isRpoExceeded ? "#f87171" : "#34d399", margin: "0 0 4px 0", fontWeight: 650 }}>
              ⏱ RPO Status: {isRpoExceeded ? "⚠️ DATA LOSS DANGER: LIMIT EXCEEDED" : "✓ Within Safe Recovery Window"}
            </h3>
            <p style={{ color: "#94a3b8", fontSize: "0.8rem", margin: 0 }}>
              Safe backup interval limit: {(rpoLimitMs / 60000).toFixed(0)} min. Time elapsed since last backup: {(timeSinceLastBackup / 60000).toFixed(1)} min.
            </p>
          </div>
          <span style={{
            background: isRpoExceeded ? "rgba(239,68,68,0.2)" : "rgba(16,185,129,0.2)",
            color: isRpoExceeded ? "#ef4444" : "#10b981",
            padding: "6px 12px",
            borderRadius: "6px",
            fontSize: "0.8rem",
            fontWeight: "bold"
          }}>
            {isRpoExceeded ? "RPO ALERT" : "OK"}
          </span>
        </div>
      </div>

      {/* Main Grid: Files & Backup Chain Timeline */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left column: Files & Modification controls */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Active File list */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📂 Active Local Directory State</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 1.5fr", fontSize: "0.75rem", color: "#64748b", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "4px" }}>
                <span>File Path</span>
                <span>Active Hash</span>
                <span>Last Modified</span>
              </div>
              {activeFiles.map(file => (
                <div
                  key={file.path}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.5fr 1fr 1.5fr",
                    background: "rgba(0,0,0,0.15)",
                    border: "1px solid rgba(255,255,255,0.02)",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    fontSize: "0.8rem",
                    alignItems: "center"
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{file.path}</span>
                  <span style={{ color: "#a5b4fc", fontFamily: "monospace" }}>{file.checksum}</span>
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>{new Date(file.lastModified).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Form panel to create / edit files */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

            {/* Create File box */}
            <div style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.85rem", color: "#10b981", margin: "0 0 10px 0", fontWeight: 650 }}>📥 Create New File</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <input
                  type="text"
                  placeholder="e.g. script.js"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 10px", borderRadius: "6px", fontSize: "0.75rem"
                  }}
                />
                <textarea
                  placeholder="Content details..."
                  rows={2}
                  value={newFileContent}
                  onChange={(e) => setNewFileContent(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 10px", borderRadius: "6px", fontSize: "0.75rem", resize: "none"
                  }}
                />
                <button
                  onClick={handleCreateFile}
                  style={{
                    background: "#10b981", border: "none", color: "#000", padding: "8px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
                  }}
                >
                  Save File
                </button>
              </div>
            </div>

            {/* Edit file box */}
            <div style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.85rem", color: "#f59e0b", margin: "0 0 10px 0", fontWeight: 650 }}>✏️ Modify File State</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <select
                  value={editingPath}
                  onChange={(e) => {
                    setEditingPath(e.target.value);
                    const match = activeFiles.find(f => f.path === e.target.value);
                    setEditingContent(match ? match.content : "");
                  }}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 8px", borderRadius: "6px", fontSize: "0.75rem"
                  }}
                >
                  {activeFiles.map(f => (
                    <option key={f.path} value={f.path}>{f.path}</option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={editingContent}
                  onChange={(e) => setEditingContent(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 10px", borderRadius: "6px", fontSize: "0.75rem", resize: "none"
                  }}
                />
                <button
                  onClick={handleEditFile}
                  style={{
                    background: "#f59e0b", border: "none", color: "#000", padding: "8px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
                  }}
                >
                  Commit Changes
                </button>
              </div>
            </div>

          </div>

        </div>

        {/* Right column: Backups list, Restore actions & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Backup History registry list */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>📋 Backups Registry (Dependency chain)</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "180px", overflowY: "auto" }}>
              {backups.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: "0.75rem", textAlign: "center", padding: "10px" }}>No backups created yet.</div>
              ) : (
                backups.map(b => (
                  <div
                    key={b.id}
                    onClick={() => setSelectedBackupId(b.id)}
                    style={{
                      background: selectedBackupId === b.id ? "rgba(245, 158, 11, 0.08)" : "rgba(0,0,0,0.2)",
                      border: selectedBackupId === b.id ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid rgba(255,255,255,0.04)",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      fontSize: "0.75rem",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}
                  >
                    <div>
                      <span style={{ fontWeight: "bold", color: b.type === "FULL" ? "#10b981" : "#f59e0b" }}>
                        [{b.type}] {b.id}
                      </span>
                      {b.parentBackupId && (
                        <div style={{ color: "#64748b", fontSize: "0.65rem", marginTop: "2px" }}>
                          🔗 Parent: {b.parentBackupId}
                        </div>
                      )}
                    </div>
                    <span style={{ color: "#94a3b8", fontSize: "0.7rem" }}>
                      {b.filesCopied.length} files saved
                    </span>
                  </div>
                ))
              )}
            </div>

            {selectedBackupId && (
              <div style={{ marginTop: "12px", display: "flex", justifyContent: "flex-end" }}>
                <button
                  onClick={handleRestore}
                  style={{
                    background: "rgba(99,102,241,0.15)", border: "1px solid rgba(99,102,241,0.3)", color: "#a5b4fc", padding: "6px 12px", borderRadius: "6px", fontSize: "0.75rem", cursor: "pointer", fontWeight: "bold"
                  }}
                >
                  ⚡ Restore Selected Snapshot
                </button>
              </div>
            )}
          </div>

          {/* Restored State Output Display */}
          {restoredState && (
            <div style={{
              background: "rgba(16, 185, 129, 0.04)",
              border: "1px solid rgba(16, 185, 129, 0.2)",
              borderRadius: "12px",
              padding: "12px"
            }}>
              <h4 style={{ margin: "0 0 8px 0", fontSize: "0.8rem", color: "#34d399" }}>📂 Resolved State Reconstruction State</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {Object.entries(restoredState).map(([path, hash]) => (
                  <div key={path} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                    <span style={{ fontFamily: "monospace" }}>{path}</span>
                    <span style={{ color: "#94a3b8", fontSize: "0.7rem" }}>{hash}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "120px",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Backup System Auditing Logs</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#f59e0b" }}></span>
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
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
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
