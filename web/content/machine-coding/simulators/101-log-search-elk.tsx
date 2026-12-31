"use client";

import { useState } from "react";

// Stateful React Simulator Types
interface SimLogEvent {
  id: string;
  timestamp: number;
  level: "INFO" | "WARN" | "ERROR";
  message: string;
  service: string;
}

interface SimSegment {
  id: string;
  startTime: number;
  endTime: number;
  tier: "HOT" | "WARM" | "COLD" | "PURGED";
  logs: SimLogEvent[];
  invertedIndex: Record<string, string[]>; // token -> logId[]
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  const [segments, setSegments] = useState<SimSegment[]>([
    {
      id: "idx-1",
      startTime: Date.now() - 360000, // 6 mins ago
      endTime: Date.now() - 240000,
      tier: "COLD",
      logs: [
        { id: "log-1", timestamp: Date.now() - 320000, level: "INFO", message: "gateway server startup success", service: "gateway" },
        { id: "log-2", timestamp: Date.now() - 300000, level: "ERROR", message: "database pool exhausted exception", service: "auth-service" }
      ],
      invertedIndex: {
        "gateway": ["log-1"], "server": ["log-1"], "startup": ["log-1"], "success": ["log-1"],
        "database": ["log-2"], "pool": ["log-2"], "exhausted": ["log-2"], "exception": ["log-2"]
      }
    },
    {
      id: "idx-2",
      startTime: Date.now() - 240000, // 4 mins ago
      endTime: Date.now() - 120000,
      tier: "WARM",
      logs: [
        { id: "log-3", timestamp: Date.now() - 200000, level: "WARN", message: "high cpu loading on checkout checkout-service", service: "checkout" }
      ],
      invertedIndex: {
        "high": ["log-3"], "cpu": ["log-3"], "loading": ["log-3"], "checkout": ["log-3"]
      }
    },
    {
      id: "idx-3",
      startTime: Date.now() - 120000, // 2 mins ago
      endTime: Date.now() + 60000,
      tier: "HOT",
      logs: [
        { id: "log-4", timestamp: Date.now() - 40000, level: "INFO", message: "user login successful for alice", service: "auth-service" }
      ],
      invertedIndex: {
        "user": ["log-4"], "login": ["log-4"], "successful": ["log-4"], "alice": ["log-4"]
      }
    }
  ]);

  const [searchKeyword, setSearchKeyword] = useState("database");
  const [searchedLogs, setSearchedLogs] = useState<SimLogEvent[]>([]);
  const [queryExecutionTime, setQueryExecutionTime] = useState<number | null>(null);

  // Ingest states
  const [inputLevel, setInputLevel] = useState<"INFO" | "WARN" | "ERROR">("INFO");
  const [inputService, setInputService] = useState("gateway");
  const [inputMsg, setInputMsg] = useState("");

  const [consoleLogs, setConsoleLogs] = useState<ConsoleLog[]>([
    { time: "13:50:00", message: "ELK Cluster online. Rotator interval target set to 2 minutes.", type: "info" },
    { time: "13:50:02", message: "Indices loaded: HOT (Fast SSD), WARM (Storage HDD), COLD (Archive S3).", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setConsoleLogs(prev => [{ time, message, type }, ...prev]);
  };

  const handleIngest = () => {
    if (!inputMsg.trim()) {
      addLog("Log message cannot be empty.", "warn");
      return;
    }

    const now = Date.now();
    const newLog: SimLogEvent = {
      id: "log-" + Math.floor(100 + Math.random() * 900),
      timestamp: now,
      level: inputLevel,
      message: inputMsg.trim(),
      service: inputService
    };

    setSegments(prev => {
      const matchIndex = prev.findIndex(s => s.tier === "HOT");
      if (matchIndex === -1) return prev;

      const updated = [...prev];
      const hotSeg = { ...updated[matchIndex] };
      hotSeg.logs = [...hotSeg.logs, newLog];

      // Re-index inverted keywords
      const words = newLog.message.toLowerCase().split(/\s+/);
      const newIndex = { ...hotSeg.invertedIndex };
      words.forEach(w => {
        if (!newIndex[w]) newIndex[w] = [];
        newIndex[w] = [...newIndex[w], newLog.id];
      });
      hotSeg.invertedIndex = newIndex;

      updated[matchIndex] = hotSeg;
      return updated;
    });

    addLog(`Ingested ${inputLevel} log to HOT segment [idx-3]: "${inputMsg.trim()}"`, "success");
    setInputMsg("");
  };

  const handleRotateIndex = () => {
    const now = Date.now();
    const rotationInterval = 120000; // 2 min simulated

    setSegments(prev => {
      // 1. Seal current hot
      const updated = prev.map(s => {
        if (s.tier === "HOT") {
          return { ...s, tier: "WARM" as any };
        }
        return s;
      });

      // 2. Add next hot segment
      const nextId = `idx-${prev.length + 1}`;
      const nextSeg: SimSegment = {
        id: nextId,
        startTime: now,
        endTime: now + rotationInterval,
        tier: "HOT",
        logs: [],
        invertedIndex: {}
      };

      addLog(`🚨 Time boundary triggered: rotating index. Sealed [idx-${prev.length}]. Created fresh HOT [${nextId}].`, "warn");
      return [...updated, nextSeg];
    });

    handleAgeTiers();
  };

  const handleAgeTiers = () => {
    setSegments(prev => {
      return prev.map(s => {
        if (s.tier === "HOT") return s;
        // Age up
        if (s.tier === "WARM") {
          addLog(`Index Segment [${s.id}] migrated: WARM (HDD) ──► COLD (S3 Bucket Archive).`, "info");
          return { ...s, tier: "COLD" as any };
        }
        if (s.tier === "COLD") {
          addLog(`Index Segment [${s.id}] age exceeded retention threshold. PURGED.`, "warn");
          return { ...s, tier: "PURGED" as any };
        }
        return s;
      });
    });
  };

  const handleQuery = () => {
    if (!searchKeyword.trim()) return;

    addLog(`Scanning index segments for keyword: "${searchKeyword.trim()}"...`, "info");

    const tStart = performance.now();
    const matches: SimLogEvent[] = [];
    let queryLatency = 0;

    segments.forEach(seg => {
      if (seg.tier === "PURGED") return;
      const matchedIds = seg.invertedIndex[searchKeyword.toLowerCase()] || [];
      if (matchedIds.length > 0) {
        const segLogs = seg.logs.filter(l => matchedIds.includes(l.id));
        matches.push(...segLogs);

        // Add tier based simulated query delay to demonstrate LLD metrics
        if (seg.tier === "HOT") queryLatency += 1.5;
        if (seg.tier === "WARM") queryLatency += 12.0;
        if (seg.tier === "COLD") queryLatency += 95.0;
      }
    });

    const tEnd = performance.now();
    setSearchedLogs(matches);
    setQueryExecutionTime(Number((queryLatency || (tEnd - tStart)).toFixed(2)));
    addLog(`✓ Query matched ${matches.length} logs. Latency: ${queryLatency.toFixed(1)}ms.`, "success");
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

      {/* Top Header Banner */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#34d399" }}>❖</span> ELK-style Index Segment Rotator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Time-based index sealings, inverted keyword maps, and hot-warm-cold storage migrations.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleRotateIndex} style={{
            background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#000", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>⚙️ Rotate Index Segment</button>
          <button onClick={handleAgeTiers} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>⏳ Age Segments (+1m)</button>
        </div>
      </div>

      {/* Storage Tier visual map */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.95rem", color: "#34d399", margin: "0 0 16px 0", fontWeight: 650 }}>🛠 Storage Tiers Pipeline (SSD ──► HDD ──► Object Archive)</h3>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "20px" }}>

          {/* HOT Lane */}
          <div style={{ background: "rgba(16, 185, 129, 0.02)", border: "1px dashed rgba(16, 185, 129, 0.3)", borderRadius: "8px", padding: "12px", minHeight: "130px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", fontWeight: "bold", color: "#10b981" }}>
              <span>🔥 HOT Tier (Fast SSD)</span>
              <span>&lt;5ms</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "12px" }}>
              {segments.filter(s => s.tier === "HOT").map(s => (
                <div key={s.id} style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(16,185,129,0.3)", borderRadius: "6px", padding: "8px", fontSize: "0.75rem" }}>
                  <div style={{ fontWeight: "bold" }}>{s.id} (Writing)</div>
                  <div style={{ fontSize: "0.65rem", color: "#64748b" }}>{s.logs.length} logs captured</div>
                </div>
              ))}
            </div>
          </div>

          {/* WARM Lane */}
          <div style={{ background: "rgba(245, 158, 11, 0.02)", border: "1px dashed rgba(245, 158, 11, 0.3)", borderRadius: "8px", padding: "12px", minHeight: "130px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", fontWeight: "bold", color: "#f59e0b" }}>
              <span>📦 WARM Tier (Storage HDD)</span>
              <span>~25ms</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "12px" }}>
              {segments.filter(s => s.tier === "WARM").map(s => (
                <div key={s.id} style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(245,158,11,0.3)", borderRadius: "6px", padding: "8px", fontSize: "0.75rem" }}>
                  <div style={{ fontWeight: "bold" }}>{s.id} (Sealed)</div>
                  <div style={{ fontSize: "0.65rem", color: "#64748b" }}>{s.logs.length} logs cached</div>
                </div>
              ))}
            </div>
          </div>

          {/* COLD Lane */}
          <div style={{ background: "rgba(99, 102, 241, 0.02)", border: "1px dashed rgba(99, 102, 241, 0.3)", borderRadius: "8px", padding: "12px", minHeight: "130px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", fontWeight: "bold", color: "#6366f1" }}>
              <span>❄️ COLD Tier (Cloud S3)</span>
              <span>~200ms</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "12px" }}>
              {segments.filter(s => s.tier === "COLD").map(s => (
                <div key={s.id} style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(99,102,241,0.3)", borderRadius: "6px", padding: "8px", fontSize: "0.75rem" }}>
                  <div style={{ fontWeight: "bold" }}>{s.id} (Archived)</div>
                  <div style={{ fontSize: "0.65rem", color: "#64748b" }}>{s.logs.length} logs zipped</div>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* Ingestion & Search Panel */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Log Search engine */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Query console */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>🔍 Log Search &amp; Inverted Index Query</h3>
            <div style={{ display: "flex", gap: "8px", marginBottom: "12px" }}>
              <input
                type="text"
                placeholder="Search matching token (e.g. database, gateway, loading)..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                style={{
                  flex: 1, background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px 12px", borderRadius: "8px", fontSize: "0.8rem"
                }}
              />
              <button onClick={handleQuery} style={{
                background: "#6366f1", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontWeight: "bold", fontSize: "0.8rem", cursor: "pointer"
              }}>Scan Index</button>
            </div>

            {/* Query Results */}
            {queryExecutionTime !== null && (
              <div style={{
                background: "rgba(0,0,0,0.2)",
                borderRadius: "8px",
                border: "1px solid rgba(255,255,255,0.04)",
                padding: "10px",
                maxHeight: "180px",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "6px"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.65rem", color: "#64748b", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px", marginBottom: "4px" }}>
                  <span>Matches: {searchedLogs.length} events</span>
                  <span>Query latency: {queryExecutionTime}ms</span>
                </div>
                {searchedLogs.length === 0 ? (
                  <div style={{ fontStyle: "italic", fontSize: "0.75rem", color: "#64748b", textAlign: "center", padding: "10px" }}>No logs match the target keyword.</div>
                ) : (
                  searchedLogs.map((log, idx) => (
                    <div key={idx} style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.75rem",
                      padding: "4px 6px",
                      background: "rgba(255,255,255,0.01)",
                      borderLeft: log.level === "ERROR" ? "3px solid #ef4444" : log.level === "WARN" ? "#fbbf24" : "3px solid #10b981",
                      borderRadius: "4px"
                    }}>
                      <span>
                        <strong style={{
                          color: log.level === "ERROR" ? "#ef4444" : log.level === "WARN" ? "#fbbf24" : "#10b981",
                          marginRight: "6px"
                        }}>[{log.level}]</strong>
                        {log.message}
                      </span>
                      <span style={{ fontSize: "0.65rem", color: "#64748b" }}>{log.service}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Inverted Index Tooltip Inspector */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 10px 0", fontWeight: 650 }}>📖 Segment Inverted Index Dictionary Inspector</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              {segments.filter(s => s.tier !== "PURGED").map(s => (
                <div key={s.id} style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.04)", borderRadius: "8px", padding: "8px", fontSize: "0.75rem" }}>
                  <div style={{ fontWeight: "bold", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "3px", marginBottom: "5px", color: "#a5b4fc" }}>
                    Segment {s.id} Inverted Index
                  </div>
                  <div style={{ maxHeight: "80px", overflowY: "auto", fontFamily: "monospace", fontSize: "0.65rem", color: "#94a3b8" }}>
                    {Object.entries(s.invertedIndex).map(([token, ids]) => (
                      <div key={token}>
                        "{token}" ──► [{ids.join(", ")}]
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Side: Log Ingestion Form & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Ingestion Center */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 4px 0", fontWeight: 650 }}>📥 Log Ingest pipeline</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Log Level:</span>
                <select value={inputLevel} onChange={(e) => setInputLevel(e.target.value as any)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }}>
                  <option value="INFO">INFO</option>
                  <option value="WARN">WARN</option>
                  <option value="ERROR">ERROR</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Service Origin:</span>
                <select value={inputService} onChange={(e) => setInputService(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }}>
                  <option value="gateway">gateway</option>
                  <option value="auth-service">auth-service</option>
                  <option value="payment-service">payment-service</option>
                  <option value="checkout">checkout-service</option>
                </select>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Payload message:</span>
              <input
                type="text"
                placeholder="e.g. connection timeout on gateway proxy"
                value={inputMsg}
                onChange={(e) => setInputMsg(e.target.value)}
                style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px", fontSize: "0.75rem"
                }}
              />
            </div>

            <button onClick={handleIngest} style={{
              background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#000", padding: "8px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
            }}>Ingest Event</button>
          </div>

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "12px",
            height: "170px",
            display: "flex",
            flexDirection: "column",
            gap: "8px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>ELK Rotator Audits &amp; Ingestion Logs</span>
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
              {consoleLogs.map((log, i) => (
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
