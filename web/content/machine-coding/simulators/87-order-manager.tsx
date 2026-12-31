"use client";

import React, { useState } from "react";

// Types for Simulator
interface SimAuditLog {
  from: string | null;
  to: string;
  actor: string;
  timestamp: string;
}

interface SimEvent {
  eventId: string;
  from: string | null;
  to: string;
  timestamp: string;
}

export default function Simulator() {
  const [orderState, setOrderState] = useState<string>("PLACED");
  const [allowInvalidTransitions, setAllowInvalidTransitions] = useState<boolean>(false);
  const [auditLogs, setAuditLogs] = useState<SimAuditLog[]>([
    { from: null, to: "PLACED", actor: "Customer", timestamp: new Date().toLocaleTimeString() }
  ]);
  const [emittedEvents, setEmittedEvents] = useState<SimEvent[]>([]);
  const [compensationLogs, setCompensationLogs] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const orderId = "ORD-488219";
  const orderAmount = 250.00;

  const validTransitions: Record<string, string[]> = {
    PLACED: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["PACKED", "CANCELLED"],
    PACKED: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED", "CANCELLED"],
    DELIVERED: ["REFUNDED"],
    CANCELLED: [],
    REFUNDED: []
  };

  const handleTransition = (target: string, actor: string = "System") => {
    setErrorMessage(null);

    const allowed = validTransitions[orderState] || [];
    const isIllegal = !allowed.includes(target);

    if (isIllegal && !allowInvalidTransitions) {
      setErrorMessage(`❌ InvalidTransitionException: Cannot transition Order from ${orderState} to ${target}!`);
      return;
    }

    // Apply state change
    setOrderState(target);

    // Emplace logs
    const now = new Date().toLocaleTimeString();
    setAuditLogs(prev => [...prev, { from: orderState, to: target, actor, timestamp: now }]);

    // Emit event
    const eventId = Math.random().toString(36).substring(2, 8).toUpperCase();
    setEmittedEvents(prev => [...prev, { eventId, from: orderState, to: target, timestamp: now }]);

    // Trigger compensations if failure/refund/cancelled
    if (target === "CANCELLED" || target === "REFUNDED") {
      const stockShipped = orderState === "SHIPPED" || orderState === "DELIVERED";
      const logs = [
        `🔄 SAGA INIT: Initiating compensation sequence for ${target} order...`,
        `💰 CARD REFUND: Reclaiming charges of $${orderAmount.toFixed(2)} -> Status: SUCCESS`,
        stockShipped
          ? `📦 INVENTORY: Skipped restock because the goods already shipped -> Status: SKIPPED`
          : `📦 INVENTORY: Restored reserved units to SEA warehouse -> Status: SUCCESS`,
        `✅ SAGA COMPLETE: Compensations committed successfully.`
      ];
      setCompensationLogs(logs);
    }
  };

  const handleReset = () => {
    setOrderState("PLACED");
    setAuditLogs([{ from: null, to: "PLACED", actor: "Customer", timestamp: new Date().toLocaleTimeString() }]);
    setEmittedEvents([]);
    setCompensationLogs([]);
    setErrorMessage(null);
    setIsReplaying(false);
  };

  const handleReplayAudit = () => {
    if (auditLogs.length <= 1) return;
    setIsReplaying(true);
    setOrderState("PLACED");

    let step = 0;
    const interval = setInterval(() => {
      step++;
      if (step < auditLogs.length) {
        const log = auditLogs[step];
        setOrderState(log.to);
      } else {
        clearInterval(interval);
        setIsReplaying(false);
      }
    }, 1000);
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif"
    }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a855f7" }}>❖</span> Order Lifecycle and State Machine Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            State transition controls, illegal path blockades, saga compensators, and event sourced audit logs.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)",
          border: "none",
          color: "#fff",
          padding: "8px 14px",
          borderRadius: "8px",
          fontSize: "0.8rem",
          cursor: "pointer",
          transition: "background 0.2s"
        }} onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>
          🔄 Reset Order
        </button>
      </div>

      {/* State Machine Flow Visualizer */}
      <div style={{
        background: "rgba(0,0,0,0.25)",
        border: "1px solid rgba(255,255,255,0.05)",
        borderRadius: "12px",
        padding: "20px",
        marginBottom: "24px"
      }}>
        <h4 style={{ margin: "0 0 16px 0", fontSize: "0.9rem", color: "#a855f7" }}>📍 Order State Machine Visualization</h4>

        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px"
        }}>
          {["PLACED", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"].map((state, idx, arr) => {
            const isCurrent = orderState === state;
            const isTerminal = orderState === "CANCELLED" || orderState === "REFUNDED";
            const allowed = (validTransitions[orderState] || []);
            const isPassed = !isTerminal && arr.indexOf(orderState) > idx;

            let borderStyle = "1px solid rgba(255,255,255,0.1)";
            let colorVal = "#64748b";
            let backgroundVal = "transparent";

            if (isCurrent) {
              borderStyle = "2px solid #a855f7";
              colorVal = "#fff";
              backgroundVal = "rgba(168, 85, 247, 0.15)";
            } else if (isPassed) {
              borderStyle = "1px solid #10b981";
              colorVal = "#34d399";
              backgroundVal = "rgba(16, 185, 129, 0.05)";
            }

            return (
              <React.Fragment key={state}>
                <div style={{
                  padding: "10px 16px",
                  borderRadius: "8px",
                  border: borderStyle,
                  background: backgroundVal,
                  color: colorVal,
                  fontSize: "0.85rem",
                  fontWeight: isCurrent ? 700 : 550,
                  transition: "all 0.3s",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px"
                }}>
                  {isPassed && <span>✓</span>}
                  {isCurrent && <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#a855f7", display: "inline-block" }}></span>}
                  {state}
                </div>
                {idx < arr.length - 1 && (
                  <span style={{ color: "#334155", fontWeight: 700 }}>➔</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Cancelled/Refunded Visual Row */}
        {(orderState === "CANCELLED" || orderState === "REFUNDED") && (
          <div style={{
            marginTop: "16px",
            padding: "10px 16px",
            borderRadius: "8px",
            background: "rgba(239, 68, 68, 0.12)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#f87171",
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "0.85rem",
            fontWeight: "bold"
          }}>
            <span>⚠️ Terminal Failure State Reacted: {orderState}</span>
          </div>
        )}
      </div>

      {/* Main Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Controllers */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Controls Panel */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#a855f7", margin: "0 0 12px 0" }}>⚡ Trigger Transitions</h3>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "20px" }}>
              <button disabled={isReplaying} onClick={() => handleTransition("CONFIRMED", "Merchant")} style={{
                background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.3)", color: "#38bdf8",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Confirm Order</button>

              <button disabled={isReplaying} onClick={() => handleTransition("PACKED", "Warehouse staff")} style={{
                background: "rgba(168, 85, 247, 0.12)", border: "1px solid rgba(168, 85, 247, 0.3)", color: "#c084fc",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Pack Items</button>

              <button disabled={isReplaying} onClick={() => handleTransition("SHIPPED", "FedEx Partner")} style={{
                background: "rgba(251, 191, 36, 0.12)", border: "1px solid rgba(251, 191, 36, 0.3)", color: "#fbbf24",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Ship Cargo</button>

              <button disabled={isReplaying} onClick={() => handleTransition("DELIVERED", "Courier")} style={{
                background: "rgba(52, 211, 153, 0.12)", border: "1px solid rgba(52, 211, 153, 0.3)", color: "#34d399",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Deliver Package</button>

              <button disabled={isReplaying} onClick={() => handleTransition("CANCELLED", "Customer")} style={{
                background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "#f87171",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Cancel Order</button>

              <button disabled={isReplaying} onClick={() => handleTransition("REFUNDED", "Finance Team")} style={{
                background: "rgba(244, 63, 94, 0.12)", border: "1px solid rgba(244, 63, 94, 0.3)", color: "#fb7185",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Refund Order</button>
            </div>

            {/* Error messaging */}
            {errorMessage && (
              <div style={{
                background: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#fca5a5",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "0.8rem",
                marginBottom: "20px"
              }}>{errorMessage}</div>
            )}

            {/* Manual Slider to allow invalid transitions */}
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: "rgba(0,0,0,0.2)",
              padding: "10px 14px",
              borderRadius: "8px"
            }}>
              <div>
                <span style={{ fontSize: "0.85rem", fontWeight: "bold", display: "block" }}>Disable Transition Gateways</span>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Simulates raw database modification bugs.</span>
              </div>
              <input type="checkbox" checked={allowInvalidTransitions} onChange={() => setAllowInvalidTransitions(!allowInvalidTransitions)} style={{
                width: "18px", height: "18px", accentColor: "#a855f7", cursor: "pointer"
              }} />
            </div>

          </div>

          {/* SAGA Compensation visual logs */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#34d399", margin: "0 0 12px 0", display: "flex", justifyItems: "center", gap: "8px" }}>
              <span>🔄 Saga Compensations Service</span>
            </h3>

            <div style={{
              height: "120px",
              overflowY: "auto",
              background: "rgba(0,0,0,0.25)",
              border: "1px solid rgba(255,255,255,0.05)",
              borderRadius: "8px",
              padding: "12px",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#fbbf24",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {compensationLogs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "35px" }}>Compensating actions will display here on Order Failures.</div>
              ) : (
                compensationLogs.map((log, idx) => (
                  <div key={idx}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Right Side: Ledger & Events */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Audit Log (Event Sourced Ledger) */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ fontSize: "1.1rem", color: "#a855f7", margin: 0 }}>📜 State Transition Audit Log</h3>
              <button disabled={isReplaying || auditLogs.length <= 1} onClick={handleReplayAudit} style={{
                background: "none", border: "none", color: "#a855f7", cursor: "pointer", fontSize: "0.8rem", fontWeight: "bold"
              }}> Replay History </button>
            </div>

            <div style={{
              maxHeight: "180px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "8px"
            }}>
              {auditLogs.map((log, index) => (
                <div key={index} style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.05)",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  fontSize: "0.75rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ color: "#38bdf8", fontWeight: 700 }}>{log.to}</span>
                    <span style={{ color: "#64748b", margin: "0 6px" }}>by</span>
                    <span style={{ color: "#f1f5f9" }}>{log.actor}</span>
                  </div>
                  <span style={{ color: "#64748b" }}>{log.timestamp}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Emitted events telemetry */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 12px 0" }}>📡 Emitted Domain Events Stream</h3>

            <div style={{
              height: "140px",
              overflowY: "auto",
              background: "rgba(0,0,0,0.2)",
              borderRadius: "8px",
              padding: "10px",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "6px"
            }}>
              {emittedEvents.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "40px" }}>No event dispatches captured.</div>
              ) : (
                emittedEvents.map((evt, idx) => (
                  <div key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "4px" }}>
                    <span style={{ color: "#34d399" }}>[OrderStateChanged]</span> Event {evt.eventId}: transitioned {evt.from || "NULL"} → {evt.to} at {evt.timestamp}
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
