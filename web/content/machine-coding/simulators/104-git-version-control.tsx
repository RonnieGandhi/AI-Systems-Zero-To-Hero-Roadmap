"use client";

import React, { useMemo, useState } from "react";

// Stateful Git Simulator
interface SimGitObject {
  hash: string;
  type: "blob" | "tree" | "commit";
  label: string;
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "error" | "commit";
}

export default function Simulator() {
  const [odb, setOdb] = useState<Record<string, SimGitObject>>({});
  const [index, setIndex] = useState<Record<string, string>>({}); // filename -> hash
  const [branches, setBranches] = useState<Record<string, string | null>>({ main: null });
  const [head, setHead] = useState<string>("main");

  const [filename, setFilename] = useState("hello.txt");
  const [filecontent, setFilecontent] = useState("Hello World!");
  const [commitMsg, setCommitMsg] = useState("Initial commit");

  const [logs, setLogs] = useState<ConsoleLog[]>([
    { time: new Date().toTimeString().split(" ")[0], message: "Initialized empty Git repository.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "error" | "commit" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const generateHash = (prefix: string) => `${prefix}_${Math.random().toString(36).substring(2, 8)}`;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!filename.trim()) return addLog("Filename required.", "error");

    const hash = generateHash("blob");
    const newBlob: SimGitObject = { hash, type: "blob", label: `Blob: ${filecontent.substring(0, 15)}...` };

    setOdb(prev => ({ ...prev, [hash]: newBlob }));
    setIndex(prev => ({ ...prev, [filename]: hash }));
    addLog(`Staged '${filename}' (hash: ${hash}).`, "success");
    setFilename(`file_${Math.floor(Math.random() * 100)}.txt`);
  };

  const handleCommit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.keys(index).length === 0) return addLog("Nothing to commit.", "error");
    if (!commitMsg.trim()) return addLog("Commit message required.", "error");

    const treeHash = generateHash("tree");
    const newTree: SimGitObject = { hash: treeHash, type: "tree", label: `Tree (${Object.keys(index).length} entries)` };

    const parentHash = branches[head] || null;
    const commitHash = generateHash("commit");
    const newCommit: SimGitObject = { hash: commitHash, type: "commit", label: `Commit: ${commitMsg}` };

    (newCommit as any).parentHash = parentHash;
    (newCommit as any).treeHash = treeHash;

    setOdb(prev => ({ ...prev, [treeHash]: newTree, [commitHash]: newCommit }));
    setBranches(prev => ({ ...prev, [head]: commitHash }));
    addLog(`Committed [${commitHash}]: ${commitMsg}`, "commit");
    setCommitMsg("");
  };

  const commitHistory = useMemo(() => {
    const history: SimGitObject[] = [];
    let curr = branches[head];
    while (curr && odb[curr]) {
      history.push(odb[curr]);
      curr = (odb[curr] as any).parentHash;
    }
    return history;
  }, [branches, head, odb]);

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
      <div>
        <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ color: "#a5b4fc" }}>⚙️</span> Git Version Control Simulator
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
          Simulate staging files, creating commit objects, and building the DAG history.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left Column: Actions */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Add Form */}
          <form onSubmit={handleAdd} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>➕ git add &lt;file&gt;</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Filename:</span>
              <input value={filename} onChange={(e) => setFilename(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Content:</span>
              <input value={filecontent} onChange={(e) => setFilecontent(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <button type="submit" style={{
              background: "rgba(99, 102, 241, 0.15)", border: "1px solid rgba(99, 102, 241, 0.4)", color: "#a5b4fc", padding: "8px", borderRadius: "8px", cursor: "pointer", fontWeight: "bold", fontSize: "0.8rem", marginTop: "4px"
            }}>Stage File</button>
          </form>

          {/* Commit Form */}
          <form onSubmit={handleCommit} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>💾 git commit -m</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Message:</span>
              <input value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} style={{
                background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
              }} />
            </div>
            <button type="submit" style={{
              background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", color: "#34d399", padding: "8px", borderRadius: "8px", cursor: "pointer", fontWeight: "bold", fontSize: "0.8rem", marginTop: "4px"
            }}>Commit Staged Files</button>
          </form>

        </div>

        {/* Right Column: States & History */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          <div style={{
            background: "rgba(255, 255, 255, 0.02)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "12px", padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📦 Staging Area (Index)</h3>
            {Object.keys(index).length === 0 ? (
              <div style={{ color: "#64748b", fontSize: "0.8rem", fontStyle: "italic" }}>No files staged.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {Object.entries(index).map(([path, hash]) => (
                  <div key={path} style={{ display: "flex", justifyContent: "space-between", background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: "6px", fontSize: "0.8rem" }}>
                    <span style={{ color: "#e2e8f0" }}>{path}</span>
                    <span style={{ color: "#94a3b8", fontFamily: "monospace" }}>{hash}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{
            background: "rgba(255, 255, 255, 0.02)", border: "1px solid rgba(255, 255, 255, 0.06)", borderRadius: "12px", padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📜 git log (HEAD -› {head})</h3>
            {commitHistory.length === 0 ? (
              <div style={{ color: "#64748b", fontSize: "0.8rem", fontStyle: "italic" }}>No commits yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", position: "relative" }}>
                <div style={{ position: "absolute", left: "11px", top: "10px", bottom: "10px", width: "2px", background: "rgba(99, 102, 241, 0.3)", zIndex: 0 }} />
                {commitHistory.map((c, i) => (
                  <div key={c.hash} style={{ display: "flex", gap: "12px", position: "relative", zIndex: 1 }}>
                    <div style={{ width: "24px", height: "24px", borderRadius: "50%", background: i === 0 ? "#4f46e5" : "#1e1b4b", border: "2px solid #6366f1", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} />
                    <div style={{ background: "rgba(0,0,0,0.3)", padding: "10px", borderRadius: "8px", flex: 1, border: "1px solid rgba(255,255,255,0.05)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#e2e8f0" }}>{c.label}</span>
                        <span style={{ color: "#fbbf24", fontFamily: "monospace", fontSize: "0.75rem" }}>{c.hash}</span>
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Tree: {(c as any).treeHash}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Logs Terminal */}
      <div style={{ background: "#000", borderRadius: "12px", padding: "16px", border: "1px solid rgba(255,255,255,0.1)", display: "flex", flexDirection: "column", gap: "8px", maxHeight: "150px", overflowY: "auto", fontFamily: "monospace", fontSize: "0.75rem" }}>
        {logs.map((log, i) => (
          <div key={i} style={{ color: log.type === "error" ? "#ef4444" : log.type === "success" ? "#34d399" : log.type === "commit" ? "#fbbf24" : "#94a3b8" }}>
            <span style={{ color: "#64748b", marginRight: "8px" }}>[{log.time}]</span>
            {log.message}
          </div>
        ))}
      </div>
    </div>
  );
}
