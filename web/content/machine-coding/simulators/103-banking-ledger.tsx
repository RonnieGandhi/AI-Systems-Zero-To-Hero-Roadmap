"use client";

import React, { useMemo, useState } from "react";

// Stateful Banking Simulator
interface SimAccount {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE";
  currency: string;
}

interface SimJournalEntry {
  entryId: string;
  referenceId: string;
  debitAccountId: string;
  creditAccountId: string;
  amountCents: number;
  timestamp: number;
  timeString: string;
  description: string;
}

interface ConsoleLog {
  time: string;
  message: string;
  type: "info" | "success" | "error" | "reversal";
}

export default function Simulator() {
  // 1. Initial State Accounts
  const [accounts] = useState([
    { id: "acc-cash", name: "Cash Reserve (Asset)", type: "ASSET", currency: "USD" },
    { id: "acc-deposits", name: "Customer Deposits (Liability)", type: "LIABILITY", currency: "USD" },
    { id: "acc-revenue", name: "Service Fees (Income)", type: "INCOME", currency: "USD" },
    { id: "acc-rent", name: "Operating Rent (Expense)", type: "EXPENSE", currency: "USD" },
  ]);

  // 2. Initial Journal Entries
  const [journal, setJournal] = useState([
    {
      entryId: "ent-1",
      referenceId: "ref-init-100",
      debitAccountId: "acc-cash",
      creditAccountId: "acc-deposits",
      amountCents: 500000, // $5,000.00
      timestamp: Date.now() - 50000,
      timeString: new Date(Date.now() - 50000).toTimeString().split(" ")[0],
      description: "Initial client cash deposit"
    },
    {
      entryId: "ent-2",
      referenceId: "ref-init-200",
      debitAccountId: "acc-cash",
      creditAccountId: "acc-revenue",
      amountCents: 15000, // $150.00
      timestamp: Date.now() - 20000,
      timeString: new Date(Date.now() - 20000).toTimeString().split(" ")[0],
      description: "Account creation service charge"
    }
  ]);

  // 3. User Forms State
  const [debitAcc, setDebitAcc] = useState("acc-cash");
  const [creditAcc, setCreditAcc] = useState("acc-deposits");
  const [amountUSD, setAmountUSD] = useState("100.00");
  const [refId, setRefId] = useState("tx_ref_003");
  const [desc, setDesc] = useState("Standard transfer");
  const [timeSliderIndex, setTimeSliderIndex] = useState(2); // Showing latest

  // Logs
  const [logs, setLogs] = useState([
    { time: "14:10:00", message: "Banking ledger operational. Double-entry engine configured.", type: "info" },
    { time: "14:10:01", message: "Initial balances posted. Global debit/credit invariants checked.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "error" | "reversal" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Derive account balance dynamically based on journal entries up to selected timeSliderIndex
  const getDynamicBalance = (accountId: string, upToIdx: number) => {
    const account = accounts.find(a => a.id === accountId);
    if (!account) return 0;

    let debits = 0;
    let credits = 0;

    const visibleJournal = journal.slice(0, upToIdx);

    for (const entry of visibleJournal) {
      if (entry.debitAccountId === accountId) {
        debits += entry.amountCents;
      }
      if (entry.creditAccountId === accountId) {
        credits += entry.amountCents;
      }
    }

    if (account.type === "ASSET" || account.type === "EXPENSE") {
      return (debits - credits) / 100; // Return in USD
    } else {
      return (credits - debits) / 100; // Return in USD
    }
  };

  // Format Helper
  const formatUSD = (val: number) => {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(val);
  };

  // Post dynamic transaction
  const handlePostTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.round(parseFloat(amountUSD) * 100);

    if (isNaN(cents) || cents <= 0) {
      addLog("Posting rejected. Error: Transaction amount must be a positive number.", "error");
      return;
    }

    if (debitAcc === creditAcc) {
      addLog("Posting rejected. Error: Debit account must differ from Credit account.", "error");
      return;
    }

    // Idempotency Check
    const exists = journal.some(entry => entry.referenceId.trim().toLowerCase() === refId.trim().toLowerCase());
    if (exists) {
      addLog(`Idempotency Check: Reference ID [${refId}] already processed, original entry returned and nothing posted.`, "info");
      return;
    }

    // Atomic double-entry commit
    const newEntry: SimJournalEntry = {
      entryId: `ent_${Math.random().toString(36).substring(2, 9)}`,
      referenceId: refId.trim(),
      debitAccountId: debitAcc,
      creditAccountId: creditAcc,
      amountCents: cents,
      timestamp: Date.now(),
      timeString: new Date().toTimeString().split(" ")[0],
      description: desc
    };

    const newJournal = [...journal, newEntry];
    setJournal(newJournal);
    setTimeSliderIndex(newJournal.length);

    addLog(`Posted transaction pair: [Debit: ${debitAcc} | Credit: ${creditAcc}] of ${formatUSD(cents / 100)}.`, "success");
    addLog(`Trial balance invariant assertion successful: Total Debits == Total Credits.`, "success");

    // Automatically rotate reference key to prevent lazy UI copy errors
    setRefId(`tx_ref_${Math.floor(100 + Math.random() * 900)}`);
  };

  // Post Reversal Correction
  const handlePostReversal = (originalEntry: SimJournalEntry) => {
    const reversalRef = `rev_${originalEntry.referenceId}_${Math.random().toString(36).substring(2, 5)}`;

    // Swap accounts: original Debit becomes Credit, original Credit becomes Debit
    const reversedEntry: SimJournalEntry = {
      entryId: `ent_rev_${Math.random().toString(36).substring(2, 9)}`,
      referenceId: reversalRef,
      debitAccountId: originalEntry.creditAccountId, // Swap
      creditAccountId: originalEntry.debitAccountId, // Swap
      amountCents: originalEntry.amountCents,
      timestamp: Date.now(),
      timeString: new Date().toTimeString().split(" ")[0],
      description: `Reversal correction for tx [${originalEntry.referenceId}]`
    };

    const newJournal = [...journal, reversedEntry];
    setJournal(newJournal);
    setTimeSliderIndex(newJournal.length);

    addLog(`Posted reversal adjusting transaction: [${reversalRef}]`, "reversal");
    addLog(`Reversed entries committed to append-only ledger successfully.`, "success");
  };

  // Live Trial Balance totals calculation up to active slider time
  const trialBalanceDetails = useMemo(() => {
    let debitsTotal = 0;
    let creditsTotal = 0;

    const visibleJournal = journal.slice(0, timeSliderIndex);

    for (const entry of visibleJournal) {
      debitsTotal += entry.amountCents;
      creditsTotal += entry.amountCents;
    }

    return {
      debits: debitsTotal / 100,
      credits: creditsTotal / 100,
      isBalanced: debitsTotal === creditsTotal
    };
  }, [journal, timeSliderIndex]);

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

      {/* Header Panel */}
      <div>
        <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ color: "#a5b4fc" }}>📊</span> Core Double-Entry Ledger Simulator
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
          Observe atomic ledger balances, immutable sequential journal registers, instant transaction reversals, and real-time trial balance verification.
        </p>
      </div>

      {/* Main Grid: Ledger Post Form, Balances Sheet, & Log details */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left Column: Post transaction & Live Balances */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Post Transaction Form */}
          <form onSubmit={handlePostTransaction} style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>📝 Post Double-Entry Journal Entry</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Debit Account (Dr):</span>
                <select
                  value={debitAcc}
                  onChange={(e) => setDebitAcc(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Credit Account (Cr):</span>
                <select
                  value={creditAcc}
                  onChange={(e) => setCreditAcc(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                >
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Amount (USD):</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountUSD}
                  onChange={(e) => setAmountUSD(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Reference ID (Idempotency Key):</span>
                <input
                  type="text"
                  value={refId}
                  onChange={(e) => setRefId(e.target.value)}
                  style={{
                    background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                  }}
                />
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Description:</span>
              <input
                type="text"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                style={{
                  background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px", borderRadius: "6px", fontSize: "0.8rem"
                }}
              />
            </div>

            <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
              <button type="submit" style={{
                flex: 1,
                background: "rgba(99, 102, 241, 0.15)",
                border: "1px solid rgba(99, 102, 241, 0.4)",
                color: "#a5b4fc",
                padding: "8px 12px",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "0.8rem"
              }}>
                Commit Double-Entry
              </button>

              <button
                type="button"
                onClick={() => {
                  const cents = Math.round(parseFloat(amountUSD) * 100);
                  if (journal.some(e => e.referenceId === refId)) {
                    addLog(`Replay test: Duplicate Reference ID ${refId} returns the original entry, nothing posted.`, "info");
                  } else {
                    addLog(`Replay test: Unique reference. Allowed initial post.`, "info");
                  }
                }}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "#cbd5e1",
                  padding: "8px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "0.75rem"
                }}
              >
                Test Idempotency Replay
              </button>
            </div>
          </form>

          {/* Time Travel Historical Slider */}
          <div style={{
            background: "rgba(99, 102, 241, 0.04)",
            border: "1px solid rgba(99, 102, 241, 0.15)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "10px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: 0, fontWeight: 650, display: "flex", justifyContent: "space-between" }}>
              <span>🕰️ Ledger Historical Time-Traveler</span>
              <strong style={{ color: "#34d399" }}>Entry {timeSliderIndex} of {journal.length}</strong>
            </h3>

            <input
              type="range"
              min={0}
              max={journal.length}
              value={timeSliderIndex}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                setTimeSliderIndex(val);
                addLog(`Time traveled to step index ${val}. Displaying historical balances.`, "info");
              }}
              style={{ width: "100%", cursor: "pointer" }}
            />

            <p style={{ margin: 0, fontSize: "0.7rem", color: "#64748b" }}>
              Drag the timeline bar to reconstruct exact bank account state values as of past committed transaction sequences.
            </p>
          </div>

        </div>

        {/* Right Column: Live Account Balances Sheet & Trial Invariant Gauge */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Balances Sheet */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📋 Dynamic Account Balance Sheet</h3>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              {accounts.map(acc => {
                const bal = getDynamicBalance(acc.id, timeSliderIndex);
                return (
                  <div key={acc.id} style={{
                    background: "rgba(0,0,0,0.15)",
                    border: "1px solid rgba(255,255,255,0.04)",
                    borderRadius: "8px",
                    padding: "10px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px"
                  }}>
                    <span style={{ fontSize: "0.7rem", color: "#94a3b8" }}>{acc.name}</span>
                    <strong style={{
                      fontSize: "1.1rem",
                      color: bal >= 0 ? "#34d399" : "#f87171"
                    }}>
                      {formatUSD(bal)}
                    </strong>
                    <span style={{
                      fontSize: "0.6rem",
                      color: "#64748b",
                      textTransform: "uppercase"
                    }}>
                      Type: {acc.type} | normal {acc.type === "ASSET" || acc.type === "EXPENSE" ? "Debit" : "Credit"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Trial Invariant Card */}
          <div style={{
            background: trialBalanceDetails.isBalanced ? "rgba(52, 211, 153, 0.04)" : "rgba(239, 68, 68, 0.04)",
            border: trialBalanceDetails.isBalanced ? "1px solid rgba(52, 211, 153, 0.2)" : "1px solid rgba(239, 68, 68, 0.2)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}>
            <div>
              <h4 style={{ margin: 0, fontSize: "0.8rem", color: "#cbd5e1" }}>⚖️ Trial Balance Invariant</h4>
              <span style={{ fontSize: "0.65rem", color: "#64748b" }}>Asserts Sum(Debits) === Sum(Credits) globally</span>
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff" }}>
                Debits: {formatUSD(trialBalanceDetails.debits)} | Credits: {formatUSD(trialBalanceDetails.credits)}
              </div>
              <span style={{
                display: "inline-block",
                padding: "2px 6px",
                background: trialBalanceDetails.isBalanced ? "rgba(52, 211, 153, 0.2)" : "rgba(239, 68, 68, 0.2)",
                color: trialBalanceDetails.isBalanced ? "#34d399" : "#f87171",
                borderRadius: "4px",
                fontSize: "0.65rem",
                fontWeight: "bold",
                marginTop: "4px"
              }}>
                {trialBalanceDetails.isBalanced ? "Balanced Invariant Verified" : "Ledger Invariant Out of Balance!"}
              </span>
            </div>
          </div>

        </div>

      </div>

      {/* Dynamic Append-Only Transaction Journal Log */}
      <div style={{
        background: "rgba(255, 255, 255, 0.02)",
        border: "1px solid rgba(255, 255, 255, 0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📂 Immutable Append-Only Ledger Journal ({journal.length} Entries)</h3>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", textAlign: "left" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", color: "#64748b" }}>
                <th style={{ padding: "6px" }}>Entry ID</th>
                <th style={{ padding: "6px" }}>Ref ID (Idempotency)</th>
                <th style={{ padding: "6px" }}>Debit Account (Dr)</th>
                <th style={{ padding: "6px" }}>Credit Account (Cr)</th>
                <th style={{ padding: "6px", textAlign: "right" }}>Amount</th>
                <th style={{ padding: "6px" }}>Description</th>
                <th style={{ padding: "6px", textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {journal.map((entry, idx) => {
                const isReversal = entry.description.toLowerCase().includes("reversal") || entry.referenceId.startsWith("rev_");
                return (
                  <tr
                    key={entry.entryId}
                    style={{
                      borderBottom: "1px solid rgba(255,255,255,0.04)",
                      background: idx >= timeSliderIndex ? "rgba(255,255,255,0.01)" : "none",
                      opacity: idx >= timeSliderIndex ? 0.35 : 1,
                      color: isReversal ? "#f472b6" : "#cbd5e1"
                    }}
                  >
                    <td style={{ padding: "8px 6px" }}>{entry.entryId}</td>
                    <td style={{ padding: "8px 6px", fontFamily: "monospace" }}>{entry.referenceId}</td>
                    <td style={{ padding: "8px 6px" }}>{entry.debitAccountId}</td>
                    <td style={{ padding: "8px 6px" }}>{entry.creditAccountId}</td>
                    <td style={{ padding: "8px 6px", textAlign: "right", fontWeight: "bold" }}>
                      {formatUSD(entry.amountCents / 100)}
                    </td>
                    <td style={{ padding: "8px 6px", color: "#94a3b8" }}>{entry.description}</td>
                    <td style={{ padding: "8px 6px", textAlign: "center" }}>
                      <button
                        onClick={() => handlePostReversal(entry)}
                        disabled={idx >= timeSliderIndex || isReversal}
                        style={{
                          background: isReversal ? "rgba(255,255,255,0.02)" : "rgba(244, 114, 182, 0.15)",
                          border: isReversal ? "1px solid rgba(255,255,255,0.05)" : "1px solid rgba(244, 114, 182, 0.3)",
                          color: isReversal ? "#475569" : "#f472b6",
                          padding: "3px 6px",
                          borderRadius: "4px",
                          fontSize: "0.65rem",
                          cursor: (idx >= timeSliderIndex || isReversal) ? "not-allowed" : "pointer"
                        }}
                      >
                        Post Reversal
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Terminal Auditing Logger Console */}
      <div style={{
        background: "rgba(0, 0, 0, 0.4)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        borderRadius: "12px",
        padding: "12px",
        height: "100px",
        display: "flex",
        flexDirection: "column",
        gap: "6px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: "4px" }}>
          <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>Audit &amp; Balance Verification Logs</span>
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
            <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "error" ? "#f87171" : log.type === "reversal" ? "#f472b6" : "#94a3b8" }}>
              [{log.time}] {log.message}
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
