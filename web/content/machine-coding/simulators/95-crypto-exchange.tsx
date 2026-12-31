"use client";

import { useState } from "react";

// Stateful React Simulator
interface SimDeposit {
  id: string;
  userId: string;
  amount: number;
  txHash: string;
  confirmations: number;
  status: "PENDING" | "CONFIRMED";
}

interface SimWithdrawal {
  id: string;
  userId: string;
  amount: number;
  address: string;
  status: "PENDING_AUDIT" | "COMPLETED";
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  // Exchange Wallet Balances
  const [hotBalance, setHotBalance] = useState<number>(3.50);
  const [coldBalance, setColdBalance] = useState<number>(96.50);
  const hotCap = 10.0;

  // Alice's personal account balances
  const [userBalance, setUserBalance] = useState<number>(1.25); // In BTC

  const [deposits, setDeposits] = useState<SimDeposit[]>([
    { id: "DEP_901", userId: "Alice", amount: 0.85, txHash: "0x3afb2c...", confirmations: 3, status: "PENDING" }
  ]);

  const [withdrawals, setWithdrawals] = useState<SimWithdrawal[]>([
    { id: "WTH_201", userId: "Alice", amount: 2.50, address: "bc1qxy...", status: "PENDING_AUDIT" }
  ]);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Deposit scanner online. Awaiting block updates.", type: "info" }
  ]);

  // Form states
  const [depAmount, setDepAmount] = useState<number>(1.5);
  const [withAmount, setWithAmount] = useState<number>(0.8);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Mine Block helper
  const handleMineBlock = () => {
    addLog("Mining next Bitcoin block on network...", "info");

    setDeposits(prev =>
      prev.map(tx => {
        if (tx.status === "PENDING") {
          const nextConf = tx.confirmations + 1;
          const isConfirmed = nextConf >= 6;

          if (isConfirmed) {
            addLog(`Deposit [${tx.id}] reached 6 block confirmations. Crediting user account!`, "success");

            // Credit Alice Account balance
            setUserBalance(b => Number((b + tx.amount).toFixed(4)));

            // Settle Hot Wallet liquidity
            setHotBalance(h => {
              const nextHot = h + tx.amount;
              if (nextHot > hotCap) {
                const excess = nextHot - 2.0; // Leave 2.0 BTC base liquidity in hot
                addLog(`🚨 Hot Wallet exceeded capacity (${nextHot.toFixed(2)} BTC). Auto-sweeping ${excess.toFixed(2)} BTC to cold custody vaults.`, "warn");
                setColdBalance(c => Number((c + excess).toFixed(4)));
                return 2.0;
              }
              return Number(nextHot.toFixed(4));
            });

            return { ...tx, confirmations: 6, status: "CONFIRMED" };
          }

          addLog(`Deposit [${tx.id}] confirmations updated: ${nextConf}/6`, "info");
          return { ...tx, confirmations: nextConf };
        }
        return tx;
      })
    );
  };

  // Register deposit
  const handleDeposit = () => {
    const hash = "0x" + Math.random().toString(16).substring(2, 8) + "...";
    const depId = `DEP_${Math.floor(1000 + Math.random() * 9000)}`;

    const newDep: SimDeposit = {
      id: depId,
      userId: "Alice",
      amount: depAmount,
      txHash: hash,
      confirmations: 0,
      status: "PENDING"
    };

    setDeposits(prev => [newDep, ...prev]);
    addLog(`Broadcast deposit tx [${depId}]: Alice sent ${depAmount} BTC. Status: Pending confirmations.`, "info");
  };

  // Register Withdrawal
  const handleWithdrawal = () => {
    if (userBalance < withAmount) {
      addLog("Withdrawal failed: Insufficient user exchange account balance.", "warn");
      return;
    }

    const withId = `WTH_${Math.floor(1000 + Math.random() * 9000)}`;
    const needsAudit = withAmount > 1.0;

    // Deduct user balance immediately
    setUserBalance(prev => Number((prev - withAmount).toFixed(4)));

    const newWithdrawal: SimWithdrawal = {
      id: withId,
      userId: "Alice",
      amount: withAmount,
      address: "bc1qxy...",
      status: needsAudit ? "PENDING_AUDIT" : "COMPLETED"
    };

    setWithdrawals(prev => [newWithdrawal, ...prev]);
    addLog(`Requested withdrawal of ${withAmount} BTC.`, "info");

    if (needsAudit) {
      addLog(`⚠️ Large withdrawal [${withId}] exceeding 1.0 BTC flagged! Routed to admin checklist manual audit.`, "warn");
    } else {
      // Auto debit hot wallet
      setHotBalance(prev => {
        if (prev >= withAmount) {
          addLog(`✓ Automated withdrawal approved! Dispatched from Hot Wallet liquidity pool.`, "success");
          return Number((prev - withAmount).toFixed(4));
        } else {
          addLog("Hot wallet liquidity low. Routing automated withdrawal to manual replenish queue.", "warn");
          // Fallback to pending manual
          newWithdrawal.status = "PENDING_AUDIT";
          return prev;
        }
      });
    }
  };

  // Approve manual audit withdrawal
  const handleApproveAudit = (id: string) => {
    const target = withdrawals.find(w => w.id === id);
    if (!target) return;

    setWithdrawals(prev => prev.map(w => w.id === id ? { ...w, status: "COMPLETED" } : w));

    // Debit hot wallet or pull cold first
    setHotBalance(prev => {
      if (prev >= target.amount) {
        addLog(`✓ Manual Audit Succeeded: Dispatched ${target.amount} BTC from Hot pool.`, "success");
        return Number((prev - target.amount).toFixed(4));
      } else {
        // pull from cold first
        const replenishment = target.amount + 1.0; // pull extra base liquidity too
        addLog(`Replenishing Hot Wallet from Cold Custody vaults: pulling +${replenishment} BTC...`, "info");
        setColdBalance(c => Number((c - replenishment).toFixed(4)));
        addLog(`✓ Manual Audit Succeeded: Dispatched ${target.amount} BTC post replenishment.`, "success");
        return Number((prev + replenishment - target.amount).toFixed(4));
      }
    });
  };

  const handleReset = () => {
    setHotBalance(3.50);
    setColdBalance(96.50);
    setUserBalance(1.25);
    setDeposits([{ id: "DEP_901", userId: "Alice", amount: 0.85, txHash: "0x3afb2c...", confirmations: 3, status: "PENDING" }]);
    setWithdrawals([{ id: "WTH_201", userId: "Alice", amount: 2.50, address: "bc1qxy...", status: "PENDING_AUDIT" }]);
    setLogs([{ time: "13:50:00", message: "Deposit scanner online. Awaiting block updates.", type: "info" }]);
  };

  const ratioHot = (hotBalance / (hotBalance + coldBalance)) * 100;
  const ratioCold = (coldBalance / (hotBalance + coldBalance)) * 100;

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
            <span style={{ color: "#fbbf24" }}>❖</span> Institutional Custody Crypto Exchange
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Block confirmation trackers, hot/cold liquidity ratios, and automated excess-to-cold pool sweeps.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={handleMineBlock} style={{
            background: "linear-gradient(135deg, #10b981, #059669)", border: "none", color: "#000", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
          }}>⛏ Mine Next Block</button>
          <button onClick={handleReset} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Exchange</button>
        </div>
      </div>

      {/* Vault Custody Balances Ratio */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.95rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>🔐 Custody Liquidity Split Ratio (Target: 95% Cold / 5% Hot)</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>

          <div style={{ background: "rgba(255,255,255,0.01)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8" }}>
              <span>🔥 Online Hot Wallet Liquidity Pool:</span>
              <span style={{ color: "#ef4444", fontWeight: "bold" }}>{hotBalance.toFixed(4)} BTC ({ratioHot.toFixed(1)}%)</span>
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "8px", overflow: "hidden" }}>
              <div style={{ width: `${ratioHot}%`, height: "100%", background: "#ef4444" }}></div>
            </div>
          </div>

          <div style={{ background: "rgba(255,255,255,0.01)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8" }}>
              <span>🔒 Offline Cold Custody Vault:</span>
              <span style={{ color: "#10b981", fontWeight: "bold" }}>{coldBalance.toFixed(4)} BTC ({ratioCold.toFixed(1)}%)</span>
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "8px", overflow: "hidden" }}>
              <div style={{ width: `${ratioCold}%`, height: "100%", background: "#10b981" }}></div>
            </div>
          </div>

        </div>
      </div>

      {/* Main interaction grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Left Side: Operations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* User Account Portfolio */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}>
            <div>
              <span style={{ fontSize: "0.8rem", color: "#64748b" }}>User Profile: Alice Exchange Account</span>
              <h3 style={{ margin: "4px 0 0 0", fontSize: "1.2rem", color: "#fff" }}>{userBalance.toFixed(4)} BTC</h3>
            </div>
            <span style={{
              background: "rgba(16, 185, 129, 0.12)", color: "#10b981", padding: "4px 10px", borderRadius: "6px", fontSize: "0.8rem", fontWeight: "bold"
            }}>Verified KYC</span>
          </div>

          {/* Form Actions (Deposit / Withdraw) */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

            {/* Deposit Box */}
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.9rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>📥 Deposit BTC to Exchange</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Deposit Amount (BTC):</label>
                <input type="number" value={depAmount} onChange={(e) => setDepAmount(Math.max(0.1, parseFloat(e.target.value) || 0))} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
                <button onClick={handleDeposit} style={{
                  background: "#10b981", border: "none", color: "#000", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer"
                }}>Broadcast Deposit</button>
              </div>
            </div>

            {/* Withdraw Box */}
            <div style={{
              background: "rgba(255, 255, 255, 0.02)",
              border: "1px solid rgba(255, 255, 255, 0.06)",
              borderRadius: "12px",
              padding: "16px"
            }}>
              <h3 style={{ fontSize: "0.9rem", color: "#ef4444", margin: "0 0 12px 0", fontWeight: 650 }}>📤 Withdraw BTC from Exchange</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Withdraw Amount (BTC):</label>
                <input type="number" value={withAmount} onChange={(e) => setWithAmount(Math.max(0.1, parseFloat(e.target.value) || 0))} style={{
                  background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
                <button onClick={handleWithdrawal} style={{
                  background: "#ef4444", border: "none", color: "#fff", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer"
                }}>Submit Withdrawal</button>
              </div>
            </div>

          </div>

          {/* Pending blockchain deposit tracker */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 12px 0", fontWeight: 650 }}>⏳ Blockchain Deposit Confirmation Tracker</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {deposits.map(tx => (
                <div key={tx.id} style={{
                  background: "rgba(0,0,0,0.2)",
                  border: "1px solid rgba(255,255,255,0.04)",
                  padding: "10px",
                  borderRadius: "8px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ fontWeight: "bold", fontSize: "0.8rem", color: "#fff" }}>{tx.id}</span>
                    <span style={{ color: "#64748b", fontSize: "0.7rem", marginLeft: "6px" }}>hash: {tx.txHash}</span>
                    <div style={{ color: "#94a3b8", fontSize: "0.75rem", marginTop: "2px" }}>Amount: {tx.amount} BTC</div>
                  </div>

                  <div>
                    <span style={{
                      background: tx.status === "CONFIRMED" ? "rgba(16, 185, 129, 0.12)" : "rgba(234, 179, 8, 0.12)",
                      color: tx.status === "CONFIRMED" ? "#4ade80" : "#fbbf24",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: "bold"
                    }}>
                      {tx.status === "CONFIRMED" ? "CONFIRMED" : `${tx.confirmations}/6 confs`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Side: Manual Audit Reviews & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Withdrawal Manual Audits */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            maxHeight: "220px",
            overflowY: "auto"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fbbf24", margin: "0 0 10px 0", fontWeight: 650 }}>📋 Manual Audit Checkpoints</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {withdrawals.filter(w => w.status === "PENDING_AUDIT").length === 0 ? (
                <div style={{ color: "#64748b", fontSize: "0.75rem", textAlign: "center", padding: "15px 0" }}>No pending manual audits currently.</div>
              ) : (
                withdrawals.filter(w => w.status === "PENDING_AUDIT").map(w => (
                  <div key={w.id} style={{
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
                      <span style={{ fontWeight: "bold", color: "#fbbf24" }}>{w.id}</span>
                      <div style={{ color: "#94a3b8", marginTop: "2px" }}>Amount: {w.amount} BTC</div>
                    </div>
                    <button onClick={() => handleApproveAudit(w.id)} style={{
                      background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.4)", color: "#4ade80", padding: "4px 8px", borderRadius: "6px", cursor: "pointer", fontWeight: "bold"
                    }}>Approve &amp; Send</button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Terminal Daemon Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "220px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Custody Sweep Daemon Logs</span>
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
                  color: log.type === "success" ? "#4ade80" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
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
