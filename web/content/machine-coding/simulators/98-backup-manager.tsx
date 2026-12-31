"use client";

import { useState } from "react";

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

export default function Simulator() {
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
