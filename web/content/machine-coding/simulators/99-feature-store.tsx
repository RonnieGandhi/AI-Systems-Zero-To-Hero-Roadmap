"use client";

import { useMemo, useState } from "react";

// Stateful React Simulator Types
interface SimFeatureRow {
  entityId: string;
  name: string;
  value: number;
  timestampUtc: string; // ISO string
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  const [offlineLedger, setOfflineLedger] = useState<SimFeatureRow[]>([
    { entityId: "User_9021", name: "fraud_score", value: 0.12, timestampUtc: "2026-05-20T10:00:00.000Z" },
    { entityId: "User_9021", name: "fraud_score", value: 0.45, timestampUtc: "2026-05-20T12:00:00.000Z" },
    { entityId: "User_9021", name: "fraud_score", value: 0.89, timestampUtc: "2026-05-20T14:00:00.000Z" },
    { entityId: "User_9021", name: "avg_transaction_val", value: 45.50, timestampUtc: "2026-05-20T09:00:00.000Z" },
    { entityId: "User_9021", name: "avg_transaction_val", value: 120.00, timestampUtc: "2026-05-20T11:00:00.000Z" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "CQRS ML Feature Store registry initialized.", type: "info" },
    { time: "13:50:02", message: "Point-in-time Joiner daemon running.", type: "info" }
  ]);

  // Online Store calculated from offline ledger (keeps newest timestamp)
  const onlineStore = useMemo(() => {
    const store: Record<string, Record<string, { value: number; timestamp: string }>> = {};
    offlineLedger.forEach(row => {
      if (!store[row.entityId]) {
        store[row.entityId] = {};
      }
      const existing = store[row.entityId][row.name];
      if (!existing || new Date(row.timestampUtc) >= new Date(existing.timestamp)) {
        store[row.entityId][row.name] = { value: row.value, timestamp: row.timestampUtc };
      }
    });
    return store;
  }, [offlineLedger]);

  // Form states
  const [inputEntity, setInputEntity] = useState("User_9021");
  const [inputName, setInputName] = useState("fraud_score");
  const [inputValue, setInputValue] = useState<number>(0.99);
  const [inputTimeStr, setInputTimeStr] = useState("13:00"); // HH:MM on 2026-05-20

  // Point-in-time Query parameters
  const [asOfTimeStr, setAsOfTimeStr] = useState("13:30"); // HH:MM on 2026-05-20
  const [searchedEntityId, setSearchedEntityId] = useState("User_9021");
  const [searchedAsOfResult, setSearchedAsOfResult] = useState<Record<string, { val: number; leaked: boolean; matchedTime: string } | null> | null>(null);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const handleIngest = () => {
    const isoStr = `2026-05-20T${inputTimeStr}:00.000Z`;
    const newRow: SimFeatureRow = {
      entityId: inputEntity.trim(),
      name: inputName,
      value: inputValue,
      timestampUtc: isoStr
    };

    setOfflineLedger(prev => [...prev, newRow]);
    addLog(`Ingested feature: ${inputName}=${inputValue} for ${inputEntity} at ${inputTimeStr} UTC.`, "success");
  };

  const handleBackfill = () => {
    const batch: SimFeatureRow[] = [
      { entityId: "User_9021", name: "active_logins", value: 1, timestampUtc: "2026-05-20T08:00:00.000Z" },
      { entityId: "User_9021", name: "active_logins", value: 3, timestampUtc: "2026-05-20T10:30:00.000Z" },
      { entityId: "User_9021", name: "active_logins", value: 2, timestampUtc: "2026-05-20T13:15:00.000Z" }
    ];
    setOfflineLedger(prev => [...prev, ...batch]);
    addLog("✓ Historical Backfill Pipeline executed: populated 3 backfill records.", "success");
  };

  const handlePointInTimeJoin = () => {
    const asOfIsoStr = `2026-05-20T${asOfTimeStr}:00.000Z`;
    const asOfTime = new Date(asOfIsoStr).getTime();

    addLog(`Initiating Point-in-Time Join. Target: ${searchedEntityId} AS-OF ${asOfTimeStr} UTC.`, "info");

    const result: Record<string, { val: number; leaked: boolean; matchedTime: string } | null> = {};
    const features = ["fraud_score", "avg_transaction_val", "active_logins"];

    features.forEach(featName => {
      // Find history for this feature & entity
      const history = offlineLedger
        .filter(r => r.entityId === searchedEntityId && r.name === featName)
        .sort((a, b) => new Date(a.timestampUtc).getTime() - new Date(b.timestampUtc).getTime());

      // floor value check
      let matchedRow: SimFeatureRow | null = null;
      for (let i = history.length - 1; i >= 0; i--) {
        if (new Date(history[i].timestampUtc).getTime() <= asOfTime) {
          matchedRow = history[i];
          break;
        }
      }

      if (matchedRow) {
        // Also check if latest offline value is after this asOfTime (indicates potential leakage avoided)
        const latestRow = history[history.length - 1];
        const isLeakedPrevented = new Date(latestRow.timestampUtc).getTime() > asOfTime;

        result[featName] = {
          val: matchedRow.value,
          leaked: isLeakedPrevented,
          matchedTime: matchedRow.timestampUtc.substring(11, 16)
        };
      } else {
        result[featName] = null;
      }
    });

    setSearchedAsOfResult(result);
    addLog(`✓ Historical AS-OF Join completed. Anti-leakage checks executed successfully.`, "success");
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

      {/* Top Banner Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>❖</span> Point-in-Time Correct ML Feature Store
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            CQRS store splitting: ultra low-latency online servings &amp; point-in-time training feature joins.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleBackfill} style={{
            background: "linear-gradient(135deg, #6366f1, #4f46e5)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>⚙️ Run Pipeline Backfill</button>
        </div>
      </div>

      {/* Online low-latency serving cache grid */}
      <div style={{
        background: "rgba(16, 185, 129, 0.02)",
        border: "1px solid rgba(16, 185, 129, 0.15)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ fontSize: "0.95rem", color: "#34d399", margin: 0, fontWeight: 650 }}>⚡ Online serving Store Cache (Redis serving: &lt;3ms latency)</h3>
          <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Target Entity: User_9021</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px" }}>
          {["fraud_score", "avg_transaction_val", "active_logins"].map(feat => {
            const cached = onlineStore["User_9021"]?.[feat];
            return (
              <div key={feat} style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.04)", borderRadius: "8px", padding: "10px" }}>
                <div style={{ fontSize: "0.7rem", color: "#64748b", textTransform: "uppercase" }}>{feat}</div>
                <div style={{ fontSize: "1.2rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>
                  {cached ? cached.value : "N/A"}
                </div>
                <div style={{ fontSize: "0.65rem", color: "#64748b", marginTop: "2px" }}>
                  Last updated: {cached ? cached.timestamp.substring(11, 16) : "Never"} UTC
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main interaction grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Offline Ledger Timeline & Ingestion */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Feature event ingestion */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>📥 Ingest Dynamic Feature Update</h3>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "100px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Entity:</span>
                <input type="text" value={inputEntity} onChange={(e) => setInputEntity(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ flex: 1.2, display: "flex", flexDirection: "column", gap: "4px", minWidth: "120px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Feature:</span>
                <select value={inputName} onChange={(e) => setInputName(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }}>
                  <option value="fraud_score">fraud_score</option>
                  <option value="avg_transaction_val">avg_transaction_val</option>
                  <option value="active_logins">active_logins</option>
                </select>
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "80px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Value:</span>
                <input type="number" step="0.01" value={inputValue} onChange={(e) => setInputValue(parseFloat(e.target.value) || 0)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px", minWidth: "80px" }}>
                <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Time (HH:MM):</span>
                <input type="text" value={inputTimeStr} onChange={(e) => setInputTimeStr(e.target.value)} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                }} />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button onClick={handleIngest} style={{
                  background: "#10b981", border: "none", color: "#000", padding: "7px 14px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
                }}>Commit Update</button>
              </div>
            </div>
          </div>

          {/* Offline columnar timeline */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📋 Offline Storage Ledger (Historical time-series Parquet registry)</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "250px", overflowY: "auto" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.5fr 1fr 1fr", paddingBottom: "4px", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "0.7rem", color: "#64748b" }}>
                <span>Entity ID</span>
                <span>Feature Key</span>
                <span>Value</span>
                <span>Timestamp</span>
              </div>
              {offlineLedger.sort((a, b) => a.timestampUtc.localeCompare(b.timestampUtc)).map((row, idx) => (
                <div key={idx} style={{
                  display: "grid",
                  gridTemplateColumns: "1.2fr 1.5fr 1fr 1fr",
                  background: "rgba(0,0,0,0.15)",
                  border: "1px solid rgba(255,255,255,0.02)",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  fontSize: "0.75rem",
                  alignItems: "center"
                }}>
                  <span>{row.entityId}</span>
                  <span style={{ fontWeight: 600, color: "#a5b4fc" }}>{row.name}</span>
                  <span style={{ fontWeight: "bold" }}>{row.value}</span>
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>{row.timestampUtc.substring(11, 16)} UTC</span>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Side: Point-in-Time Joiner & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Historical Join tool */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 12px 0", fontWeight: 650 }}>🎯 Point-in-Time Historical Joiner</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px" }}>
                <div style={{ flex: 1.2, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>Target Entity:</span>
                  <input type="text" value={searchedEntityId} onChange={(e) => setSearchedEntityId(e.target.value)} style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }} />
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>AS-OF Time (HH:MM):</span>
                  <input type="text" value={asOfTimeStr} onChange={(e) => setAsOfTimeStr(e.target.value)} style={{
                    background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.75rem"
                  }} />
                </div>
              </div>

              <button onClick={handlePointInTimeJoin} style={{
                background: "#6366f1", border: "none", color: "#fff", padding: "8px", borderRadius: "6px", fontWeight: "bold", fontSize: "0.75rem", cursor: "pointer"
              }}>Execute Point-in-Time Join</button>

              {/* Resolved Join Array Output */}
              {searchedAsOfResult && (
                <div style={{
                  background: "rgba(99,102,241,0.04)",
                  border: "1px solid rgba(99,102,241,0.2)",
                  borderRadius: "8px",
                  padding: "10px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px"
                }}>
                  <div style={{ fontSize: "0.7rem", color: "#a5b4fc", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
                    Joined Training Features Array (As Of {asOfTimeStr} UTC):
                  </div>
                  {Object.entries(searchedAsOfResult).map(([featName, data]) => (
                    <div key={featName} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.75rem" }}>
                      <span style={{ fontWeight: 600 }}>{featName}</span>
                      {data ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <span style={{ fontWeight: "bold", color: "#fff" }}>{data.val}</span>
                          <span style={{ fontSize: "0.65rem", color: "#64748b" }}>({data.matchedTime} UTC)</span>
                          {data.leaked && (
                            <span style={{
                              background: "rgba(16, 185, 129, 0.15)", color: "#34d399", fontSize: "0.6rem", padding: "1px 4px", borderRadius: "3px"
                            }}>
                              Anti-Leakage Checked
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "#64748b" }}>Null</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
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
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Feature Store Join Audits</span>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#6366f1" }}></span>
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
