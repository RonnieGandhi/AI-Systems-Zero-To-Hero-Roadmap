"use client";

import { useState } from "react";

// Stateful React Simulator
interface SimWallet {
  id: string;
  name: string;
  balance: number;
  held: number;
  version: number;
  status: "ACTIVE" | "SUSPENDED" | "UNDER_REVIEW";
}

interface SimLedger {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  ref: string;
  time: string;
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn" | "error";
}

export default function Simulator() {
  const [wallets, setWallets] = useState<SimWallet[]>([
    { id: "W1", name: "Alice Dev", balance: 500.00, held: 0.00, version: 1, status: "ACTIVE" },
    { id: "W2", name: "Bob Trader", balance: 250.00, held: 50.00, version: 1, status: "ACTIVE" },
    { id: "W3", name: "System Escrow", balance: 1000.00, held: 0.00, version: 1, status: "ACTIVE" }
  ]);

  const [ledger, setLedger] = useState<SimLedger[]>([
    { id: "TX_1001", fromId: "W3", toId: "W1", amount: 150.00, ref: "Escrow Grant", time: "13:40:00" },
    { id: "TX_1002", fromId: "W3", toId: "W2", amount: 50.00, ref: "Escrow Grant", time: "13:42:00" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Digital wallet ledger initialized. Balances synced.", type: "info" }
  ]);

  // Form states
  const [sourceId, setSourceId] = useState<string>("W1");
  const [destId, setDestId] = useState<string>("W2");
  const [transferAmount, setTransferAmount] = useState<number>(50);
  const [holdAmount, setHoldAmount] = useState<number>(30);
  const [holdWalletId, setHoldWalletId] = useState<string>("W1");

  const addLog = (message: string, type: "info" | "success" | "warn" | "error" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Perform Double-Entry Transfer with OCC Visualizer
  const handleTransfer = () => {
    addLog(`Initiating OCC Transfer: ${sourceId} ──► ${destId} ($${transferAmount})`, "info");

    if (sourceId === destId) {
      addLog("Source wallet and destination wallet cannot be identical.", "error");
      return;
    }

    const src = wallets.find(w => w.id === sourceId)!;
    const dst = wallets.find(w => w.id === destId)!;

    if (src.balance - src.held < transferAmount) {
      addLog(`Aborted: Wallet ${sourceId} has insufficient active available balance.`, "error");
      return;
    }

    // Simulate CAS Lock & Version comparison
    const srcOldVer = src.version;
    const dstOldVer = dst.version;

    addLog(`Read Phase completed. Versions: [${src.id} v${srcOldVer}], [${dst.id} v${dstOldVer}]`, "info");

    setTimeout(() => {
      // Execute Compare And Swap
      setWallets(prev => {
        const activeSrc = prev.find(w => w.id === sourceId)!;
        const activeDst = prev.find(w => w.id === destId)!;

        // Perform validation check
        if (activeSrc.version !== srcOldVer || activeDst.version !== dstOldVer) {
          addLog("🚨 CAS Mismatch Conflict detected! Another thread mutated database first.", "error");
          addLog("Retrying transaction sequence with fresh version read...", "warn");
          return prev;
        }

        addLog("CAS Check Succeeded. Writing changes and incrementing versions.", "success");

        return prev.map(w => {
          if (w.id === sourceId) {
            return { ...w, balance: w.balance - transferAmount, version: w.version + 1 };
          }
          if (w.id === destId) {
            return { ...w, balance: w.balance + transferAmount, version: w.version + 1 };
          }
          return w;
        });
      });

      const txId = `TX_${Math.floor(1000 + Math.random() * 9000)}`;
      const time = new Date().toTimeString().split(" ")[0];

      setLedger(prev => [
        { id: txId, fromId: sourceId, toId: destId, amount: transferAmount, ref: "Transfer", time },
        ...prev
      ]);
      addLog(`Double-entry recorded: Debit ${sourceId} -$${transferAmount} | Credit ${destId} +$${transferAmount}`, "success");
    }, 400);
  };

  // Concurrency Conflict Simulation
  const simulateConcurrencyConflicts = () => {
    addLog("⚡ High Concurrency Triggered: Submitting 3 parallel payments from W1 simultaneously!", "warn");

    // Capture initial shared read state
    const src = wallets.find(w => w.id === "W1")!;
    const dst = wallets.find(w => w.id === "W2")!;
    const initialVersion = src.version;

    addLog(`All 3 parallel requests read Version: W1 = v${initialVersion}`, "info");

    // Request 1: Succeeds
    setTimeout(() => {
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version === initialVersion) {
          addLog("Thread 1: W1 version verified. Debit -$10 succeeded. v1 ──► v2.", "success");
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 100);

    // Request 2: Mismatch & Retries
    setTimeout(() => {
      addLog("Thread 2 check: Expecting W1 version v1...", "info");
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version !== initialVersion) {
          addLog(`🚨 Thread 2 Conflict! Found v${active.version}. Retrying and applying transaction dynamically...`, "error");
          // retry logic updates
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 300);

    // Request 3: Mismatch & Retries
    setTimeout(() => {
      addLog("Thread 3 check: Expecting W1 version v1...", "info");
      setWallets(prev => {
        const active = prev.find(w => w.id === "W1")!;
        if (active.version !== initialVersion) {
          addLog(`🚨 Thread 3 Conflict! Found v${active.version}. Auto-reconciling transaction values.`, "error");
          return prev.map(w => {
            if (w.id === "W1") return { ...w, balance: w.balance - 10, version: w.version + 1 };
            if (w.id === "W2") return { ...w, balance: w.balance + 10, version: w.version + 1 };
            return w;
          });
        }
        return prev;
      });
    }, 500);
  };

  // Fraud Hold Placement
  const handlePlaceHold = () => {
    const target = wallets.find(w => w.id === holdWalletId)!;
    if (target.balance - target.held < holdAmount) {
      addLog("Hold rejected: Target wallet has insufficient available balance.", "error");
      return;
    }

    setWallets(prev => prev.map(w => {
      if (w.id === holdWalletId) {
        return { ...w, held: w.held + holdAmount, version: w.version + 1 };
      }
      return w;
    }));
    addLog(`Quarantine Hold of $${holdAmount} locked on ${holdWalletId}. Total balance unchanged. Available balance decreased.`, "warn");
  };

  const handleReleaseHold = () => {
    const target = wallets.find(w => w.id === holdWalletId)!;
    if (target.held < holdAmount) {
      addLog("Hold release rejected: Target held amount is less than release amount.", "error");
      return;
    }

    setWallets(prev => prev.map(w => {
      if (w.id === holdWalletId) {
        return { ...w, held: w.held - holdAmount, version: w.version + 1 };
      }
      return w;
    }));
    addLog(`Released Hold of $${holdAmount} on ${holdWalletId}. Available funds restored.`, "success");
  };

  // Audit Reconciliation Checks
  const handleReconcile = () => {
    addLog("Executing Balance Reconciliation Check...", "info");
    let isConsistent = true;

    wallets.forEach(wallet => {
      // Calculate ledger offset: Net transfers in - out
      const totalCredit = ledger
        .filter(l => l.toId === wallet.id)
        .reduce((sum, l) => sum + l.amount, 0);

      const totalDebit = ledger
        .filter(l => l.fromId === wallet.id)
        .reduce((sum, l) => sum + l.amount, 0);

      const netDelta = totalCredit - totalDebit;

      // Escrow grant offset
      let initialOffset = 0;
      if (wallet.id === "W1") initialOffset = 350;
      if (wallet.id === "W2") initialOffset = 200;
      if (wallet.id === "W3") initialOffset = 1200;

      const calculatedBalance = initialOffset + netDelta;

      if (Math.abs(wallet.balance - calculatedBalance) > 0.01) {
        isConsistent = false;
        addLog(`❌ Audit mismatch on wallet ${wallet.id}! Ledger expected: $${calculatedBalance}, Found: $${wallet.balance}`, "error");
      }
    });

    if (isConsistent) {
      addLog("✓ Double-entry Ledger Reconciliation Succeeded! Zero variance verified.", "success");
    }
  };

  const handleReset = () => {
    setWallets([
      { id: "W1", name: "Alice Dev", balance: 500.00, held: 0.00, version: 1, status: "ACTIVE" },
      { id: "W2", name: "Bob Trader", balance: 250.00, held: 50.00, version: 1, status: "ACTIVE" },
      { id: "W3", name: "System Escrow", balance: 1000.00, held: 0.00, version: 1, status: "ACTIVE" }
    ]);
    setLedger([
      { id: "TX_1001", fromId: "W3", toId: "W1", amount: 150.00, ref: "Escrow Grant", time: "13:40:00" },
      { id: "TX_1002", fromId: "W3", toId: "W2", amount: 50.00, ref: "Escrow Grant", time: "13:42:00" }
    ]);
    setLogs([{ time: "13:50:00", message: "Digital wallet ledger initialized. Balances synced.", type: "info" }]);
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

      {/* Header Banner */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#3b82f6" }}>❖</span> Fintech Core Digital Wallet Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Optimistic Concurrency Control (OCC) triggers, double-entry ledger audits, and real-time fraud locks.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleReconcile} style={{
            background: "rgba(59, 130, 246, 0.15)", border: "1px solid rgba(59, 130, 246, 0.3)", color: "#60a5fa", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>✓ Audit Ledger</button>
          <button onClick={handleReset} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Wallet</button>
        </div>
      </div>

      {/* Main wallets grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
        {wallets.map(wallet => (
          <div key={wallet.id} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            transition: "all 0.3s"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#fff" }}>{wallet.name}</h4>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>ID: {wallet.id}</span>
              </div>
              <span style={{
                background: "rgba(59, 130, 246, 0.12)",
                color: "#60a5fa",
                fontSize: "0.75rem",
                padding: "2px 6px",
                borderRadius: "4px",
                fontFamily: "monospace"
              }}>ver: {wallet.version}</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                <span style={{ color: "#94a3b8" }}>Total Balance:</span>
                <span style={{ fontWeight: "bold", color: "#fff" }}>${wallet.balance.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                <span style={{ color: "#94a3b8" }}>Fraud holds:</span>
                <span style={{ color: wallet.held > 0 ? "#f87171" : "#64748b", fontWeight: "bold" }}>-${wallet.held.toFixed(2)}</span>
              </div>
              <div style={{ height: "1px", background: "rgba(255,255,255,0.06)", margin: "4px 0" }}></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", fontWeight: "bold" }}>
                <span style={{ color: "#60a5fa" }}>Available Funds:</span>
                <span style={{ color: "#4ade80" }}>${(wallet.balance - wallet.held).toFixed(2)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Control Widgets Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Actions */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Transfer Funds Widget */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#60a5fa", margin: "0 0 12px 0", fontWeight: 650 }}>💸 Execute Balance Transfer (OCC CAS)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Debtor Source:</label>
                <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Creditor Dest:</label>
                <select value={destId} onChange={(e) => setDestId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Amt ($):</label>
                <input type="number" value={transferAmount} onChange={(e) => setTransferAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
              <button onClick={handleTransfer} style={{
                flex: 1, background: "#3b82f6", border: "none", borderRadius: "8px", color: "#fff", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Submit OCC Transfer</button>

              <button onClick={simulateConcurrencyConflicts} style={{
                background: "rgba(234, 179, 8, 0.12)", border: "1px solid rgba(234, 179, 8, 0.3)", borderRadius: "8px", color: "#fbbf24", padding: "10px 16px", cursor: "pointer", fontWeight: "bold"
              }}>⚡ Simulate Concurrency Conflict</button>
            </div>
          </div>

          {/* Fraud Holds Widget */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#60a5fa", margin: "0 0 12px 0", fontWeight: 650 }}>🔒 Fraud Quarantine Holds</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Wallet under review:</label>
                <select value={holdWalletId} onChange={(e) => setHoldWalletId(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Quarantine Amt ($):</label>
                <input type="number" value={holdAmount} onChange={(e) => setHoldAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
              <button onClick={handlePlaceHold} style={{
                flex: 1, background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.4)", borderRadius: "8px", color: "#f87171", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Apply Fraud Hold</button>
              <button onClick={handleReleaseHold} style={{
                flex: 1, background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", borderRadius: "8px", color: "#4ade80", padding: "10px", fontWeight: "bold", cursor: "pointer"
              }}>Release Held Funds</button>
            </div>
          </div>

        </div>

        {/* Right Side: Ledger & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>

          {/* Double entry ledger registry */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            height: "180px",
            overflowY: "auto"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#60a5fa", margin: "0 0 10px 0", fontWeight: 650 }}>🗒️ Double-Entry Ledger Book</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {ledger.map(tx => (
                <div key={tx.id} style={{
                  background: "rgba(255,255,255,0.01)",
                  border: "1px solid rgba(255,255,255,0.04)",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  fontSize: "0.75rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ color: "#60a5fa", fontWeight: "bold" }}>{tx.id}</span>
                    <span style={{ color: "#94a3b8", marginLeft: "6px" }}>{tx.ref}</span>
                    <div style={{ color: "#64748b", marginTop: "2px" }}>Debited: {tx.fromId} | Credited: {tx.toId}</div>
                  </div>
                  <span style={{ fontWeight: "bold", color: "#4ade80" }}>${tx.amount.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Core system terminal logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "180px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Wallet Engine Daemon Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear</button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === "success" ? "#4ade80" : log.type === "error" ? "#f87171" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
                }}>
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
