"use client";

import { useState } from "react";

interface SimSKU {
  sku: string;
  physicalQty: number;
  reservedQty: number;
  damagedQty: number;
}

interface SimWarehouse {
  id: string;
  name: string;
  location: string;
  isOperational: boolean;
  inventory: Record<string, SimSKU>;
}

export default function Simulator() {
  const [warehouses, setWarehouses] = useState<SimWarehouse[]>([
    {
      id: "SEA",
      name: "Seattle Hub (SEA)",
      location: "47.6062,-122.3321",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 10, reservedQty: 2, damagedQty: 1 }
      }
    },
    {
      id: "NYC",
      name: "New York Hub (NYC)",
      location: "40.7128,-74.0060",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 5, reservedQty: 0, damagedQty: 0 }
      }
    },
    {
      id: "AUS",
      name: "Austin Hub (AUS)",
      location: "30.2672,-97.7431",
      isOperational: true,
      inventory: {
        "IPHONE-15": { sku: "IPHONE-15", physicalQty: 8, reservedQty: 3, damagedQty: 2 }
      }
    }
  ]);

  const [destination, setDestination] = useState<string>("LAX");
  const [orderQty, setOrderQty] = useState<number>(5);
  const [bufferPercent, setBufferPercent] = useState<number>(20);
  const [alertThreshold, setAlertThreshold] = useState<number>(8);
  const [logs, setLogs] = useState<string[]>([]);
  const [alertTriggered, setAlertTriggered] = useState<string | null>(null);

  const destCoordinates: Record<string, string> = {
    LAX: "34.0522,-118.2437",
    BOS: "42.3601,-71.0589",
    IAH: "29.7604,-95.3698"
  };

  const getDistance = (locA: string, locB: string) => {
    const [latA, lonA] = locA.split(",").map(Number);
    const [latB, lonB] = locB.split(",").map(Number);
    return Math.sqrt(Math.pow(latA - latB, 2) + Math.pow(lonA - lonB, 2)).toFixed(2);
  };

  const getGlobalStockInfo = () => {
    let physical = 0;
    let reserved = 0;
    let damaged = 0;
    let available = 0;
    let effectiveAvailable = 0;

    warehouses.forEach(wh => {
      if (wh.isOperational) {
        const item = wh.inventory["IPHONE-15"];
        if (item) {
          physical += item.physicalQty;
          reserved += item.reservedQty;
          damaged += item.damagedQty;
          const whAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
          available += whAvailable;
          const whBuffer = Math.floor(item.physicalQty * (bufferPercent / 100));
          effectiveAvailable += (whAvailable + whBuffer);
        }
      }
    });

    return { physical, reserved, damaged, available, effectiveAvailable };
  };

  const globalInfo = getGlobalStockInfo();

  const handleToggleOperational = (id: string) => {
    setWarehouses(prev =>
      prev.map(wh => (wh.id === id ? { ...wh, isOperational: !wh.isOperational } : wh))
    );
    setLogs(prev => [`🔧 Operational status of ${id} toggled.`, ...prev]);
  };

  const handleUpdatePhysicalQty = (id: string, diff: number) => {
    setWarehouses(prev =>
      prev.map(wh => {
        if (wh.id === id) {
          const item = wh.inventory["IPHONE-15"];
          const newPhysical = Math.max(0, item.physicalQty + diff);
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": { ...item, physicalQty: newPhysical }
            }
          };
        }
        return wh;
      })
    );
  };

  const handleUpdateDamagedQty = (id: string, diff: number) => {
    setWarehouses(prev =>
      prev.map(wh => {
        if (wh.id === id) {
          const item = wh.inventory["IPHONE-15"];
          const newDamaged = Math.max(0, item.damagedQty + diff);
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": { ...item, damagedQty: newDamaged }
            }
          };
        }
        return wh;
      })
    );
  };

  const handleAllocateOrder = () => {
    const newLogs: string[] = [];
    newLogs.push(`🚀 Processing allocation request for Qty: ${orderQty} to ${destination}`);

    const destLoc = destCoordinates[destination];
    const activeWhs = warehouses
      .filter(wh => wh.isOperational)
      .map(wh => {
        const dist = Number(getDistance(wh.location, destLoc));
        return { ...wh, dist };
      })
      .sort((a, b) => a.dist - b.dist);

    newLogs.push(`📏 Calculated Warehouse Proximities to ${destination}:`);
    activeWhs.forEach(wh => {
      newLogs.push(`  - ${wh.id}: Distance ${wh.dist} units`);
    });

    let remainingToAllocate = orderQty;
    const proposedReservations: Record<string, number> = {};
    const whStockRefs: Record<string, { available: number; effective: number; item: SimSKU }> = {};

    activeWhs.forEach(wh => {
      const item = wh.inventory["IPHONE-15"];
      if (!item) return;
      const baseAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
      const buffer = Math.floor(item.physicalQty * (bufferPercent / 100));
      const effective = baseAvailable + buffer;
      whStockRefs[wh.id] = { available: baseAvailable, effective, item };
    });

    newLogs.push(`🔒 Attempting Phase 1 Lock reservations:`);
    for (const wh of activeWhs) {
      if (remainingToAllocate <= 0) break;
      const stock = whStockRefs[wh.id];
      if (!stock || stock.effective <= 0) continue;

      const toAllocate = Math.min(remainingToAllocate, stock.effective);
      proposedReservations[wh.id] = toAllocate;
      remainingToAllocate -= toAllocate;

      const isOverbooked = toAllocate > stock.available;
      newLogs.push(
        `  - Reserved ${toAllocate} units from ${wh.id} (Effective Available: ${stock.effective}${isOverbooked ? ` | ⚠️ Used ${toAllocate - stock.available} from Overbooking Buffer` : ""
        })`
      );
    }

    if (remainingToAllocate > 0) {
      newLogs.push(
        `❌ Phase 2 aborted: Insufficient aggregate inventory. Needed ${orderQty}, missing ${remainingToAllocate} units. Rolling back locks.`
      );
      setLogs(prev => [...newLogs, ...prev]);
      return;
    }

    newLogs.push(`✅ Phase 2 committed: All reservations successfully locked. Order routed.`);

    setWarehouses(prev =>
      prev.map(wh => {
        const allocated = proposedReservations[wh.id];
        if (allocated) {
          const item = wh.inventory["IPHONE-15"];
          return {
            ...wh,
            inventory: {
              ...wh.inventory,
              "IPHONE-15": {
                ...item,
                reservedQty: item.reservedQty + allocated
              }
            }
          };
        }
        return wh;
      })
    );

    let nextAvailable = 0;
    warehouses.forEach(wh => {
      if (wh.isOperational) {
        const item = wh.inventory["IPHONE-15"];
        const alloc = proposedReservations[wh.id] || 0;
        const whAvailable = Math.max(0, item.physicalQty - (item.reservedQty + alloc) - item.damagedQty);
        nextAvailable += whAvailable;
      }
    });

    if (nextAvailable < alertThreshold) {
      setAlertTriggered(
        `🚨 Aggregate Available Stock dropped to ${nextAvailable} (Threshold: ${alertThreshold}). RESTOCK NOW.`
      );
      newLogs.push(`🚨 Alert dispatch: Global stock level below warning limit.`);
    } else {
      setAlertTriggered(null);
    }

    setLogs(prev => [...newLogs, ...prev]);
  };

  const handleShipAll = () => {
    setWarehouses(prev =>
      prev.map(wh => {
        const item = wh.inventory["IPHONE-15"];
        const shipQty = item.reservedQty;
        return {
          ...wh,
          inventory: {
            ...wh.inventory,
            "IPHONE-15": {
              ...item,
              physicalQty: Math.max(0, item.physicalQty - shipQty),
              reservedQty: 0
            }
          }
        };
      })
    );
    setLogs(prev => [`🚚 Shipped all reserved orders and decreased physical stock levels.`, ...prev]);
  };

  const handleReset = () => {
    setWarehouses([
      {
        id: "SEA",
        name: "Seattle Hub (SEA)",
        location: "47.6062,-122.3321",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 10, reservedQty: 2, damagedQty: 1 }
        }
      },
      {
        id: "NYC",
        name: "New York Hub (NYC)",
        location: "40.7128,-74.0060",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 5, reservedQty: 0, damagedQty: 0 }
        }
      },
      {
        id: "AUS",
        name: "Austin Hub (AUS)",
        location: "30.2672,-97.7431",
        isOperational: true,
        inventory: {
          "IPHONE-15": { sku: "IPHONE-15", physicalQty: 8, reservedQty: 3, damagedQty: 2 }
        }
      }
    ]);
    setDestination("LAX");
    setOrderQty(5);
    setBufferPercent(20);
    setAlertThreshold(8);
    setAlertTriggered(null);
    setLogs(["🔄 Simulator state successfully reset."]);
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Advanced Inventory Allocation Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Distributed multi-warehouse atomic allocations, proximity routing, operational outages, and overbooking limits.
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
          🔄 Reset Simulator
        </button>
      </div>

      {alertTriggered && (
        <div style={{
          background: "rgba(239, 68, 68, 0.15)",
          border: "1px solid rgba(239, 68, 68, 0.3)",
          color: "#fca5a5",
          padding: "12px 16px",
          borderRadius: "8px",
          fontSize: "0.9rem",
          fontWeight: 550,
          marginBottom: "20px",
          display: "flex",
          alignItems: "center",
          gap: "10px"
        }}>
          <span>{alertTriggered}</span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "24px" }}>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 5px 0" }}>🏢 Distributed Warehouses</h3>

          {warehouses.map(wh => {
            const item = wh.inventory["IPHONE-15"];
            const baseAvailable = Math.max(0, item.physicalQty - item.reservedQty - item.damagedQty);
            const bufferVal = Math.floor(item.physicalQty * (bufferPercent / 100));
            const effectiveAvailable = baseAvailable + bufferVal;

            return (
              <div key={wh.id} style={{
                background: wh.isOperational ? "rgba(255,255,255,0.02)" : "rgba(239, 68, 68, 0.03)",
                border: wh.isOperational ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(239, 68, 68, 0.2)",
                borderRadius: "12px",
                padding: "16px",
                transition: "all 0.3s"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: "1rem", color: "#fff", display: "flex", alignItems: "center", gap: "8px" }}>
                      {wh.name}
                      <span style={{
                        fontSize: "0.7rem",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        background: wh.isOperational ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                        color: wh.isOperational ? "#10b981" : "#ef4444"
                      }}>
                        {wh.isOperational ? "Operational" : "Outage / Inactive"}
                      </span>
                    </h4>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Coordinates: {wh.location}</span>
                  </div>
                  <button onClick={() => handleToggleOperational(wh.id)} style={{
                    background: wh.isOperational ? "rgba(239, 68, 68, 0.12)" : "rgba(16, 185, 129, 0.12)",
                    border: "none",
                    color: wh.isOperational ? "#f87171" : "#34d399",
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "0.75rem",
                    cursor: "pointer"
                  }}>
                    {wh.isOperational ? "Simulate Outage" : "Enable"}
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px", margin: "12px 0" }}>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Physical</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#fff" }}>{item.physicalQty}</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: "4px", marginTop: "4px" }}>
                      <button onClick={() => handleUpdatePhysicalQty(wh.id, -1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>-</button>
                      <button onClick={() => handleUpdatePhysicalQty(wh.id, 1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>+</button>
                    </div>
                  </div>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Reserved</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#38bdf8" }}>{item.reservedQty}</div>
                  </div>
                  <div style={{ background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Damaged</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#f87171" }}>{item.damagedQty}</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: "4px", marginTop: "4px" }}>
                      <button onClick={() => handleUpdateDamagedQty(wh.id, -1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>-</button>
                      <button onClick={() => handleUpdateDamagedQty(wh.id, 1)} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: "0.8rem" }}>+</button>
                    </div>
                  </div>
                  <div style={{ background: "rgba(56, 189, 248, 0.05)", border: "1px solid rgba(56, 189, 248, 0.15)", padding: "8px", borderRadius: "6px", textAlign: "center" }}>
                    <div style={{ fontSize: "0.75rem", color: "#38bdf8" }}>Effective Avail.</div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#34d399" }}>{effectiveAvailable}</div>
                    <div style={{ fontSize: "0.65rem", color: "#64748b" }}>(Buffer incl: +{bufferVal})</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0" }}>⚙️ Control Center</h3>

          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>

            <div style={{ marginBottom: "16px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Target Order Destination</label>
              <select value={destination} onChange={(e) => setDestination(e.target.value)} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }}>
                <option value="LAX">Los Angeles (LAX) - Close to Seattle</option>
                <option value="BOS">Boston (BOS) - Close to New York</option>
                <option value="IAH">Houston (IAH) - Close to Austin</option>
              </select>
            </div>

            <div style={{ marginBottom: "16px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Allocation Order Qty</label>
              <input type="number" min="1" max="30" value={orderQty} onChange={(e) => setOrderQty(Math.max(1, Number(e.target.value)))} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }} />
            </div>

            <div style={{ marginBottom: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#94a3b8", marginBottom: "6px" }}>
                <span>Overbooking Buffer</span>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{bufferPercent}%</span>
              </div>
              <input type="range" min="0" max="50" step="5" value={bufferPercent} onChange={(e) => setBufferPercent(Number(e.target.value))} style={{
                width: "100%",
                accentColor: "#38bdf8",
                cursor: "pointer"
              }} />
            </div>

            <div style={{ marginBottom: "20px" }}>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Aggregate Low-Stock Warning Threshold</label>
              <input type="number" min="0" max="25" value={alertThreshold} onChange={(e) => setAlertThreshold(Math.max(0, Number(e.target.value)))} style={{
                width: "100%",
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#fff",
                padding: "8px 12px",
                borderRadius: "6px",
                fontSize: "0.85rem",
                outline: "none"
              }} />
            </div>

            <div style={{ display: "flex", gap: "10px" }}>
              <button onClick={handleAllocateOrder} style={{
                flex: 1,
                background: "#0284c7",
                color: "#fff",
                border: "none",
                padding: "10px 14px",
                borderRadius: "8px",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "background 0.2s"
              }} onMouseEnter={(e) => e.currentTarget.style.background = "#0369a1"}
                onMouseLeave={(e) => e.currentTarget.style.background = "#0284c7"}>
                ⚡ Allocate Order
              </button>

              <button onClick={handleShipAll} style={{
                background: "rgba(16, 185, 129, 0.15)",
                color: "#34d399",
                border: "1px solid rgba(16, 185, 129, 0.3)",
                padding: "10px 14px",
                borderRadius: "8px",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
                transition: "background 0.2s"
              }} onMouseEnter={(e) => e.currentTarget.style.background = "rgba(16, 185, 129, 0.25)"}
                onMouseLeave={(e) => e.currentTarget.style.background = "rgba(16, 185, 129, 0.15)"}>
                🚚 Ship Orders
              </button>
            </div>

          </div>

          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>
            <h4 style={{ margin: "0 0 10px 0", fontSize: "0.9rem", color: "#fff" }}>📈 Combined Global View (iPhone 15 Pro)</h4>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.8rem" }}>
              <div>Aggregated Available: <span style={{ color: "#34d399", fontWeight: 700 }}>{globalInfo.available}</span></div>
              <div>Buffer Effective: <span style={{ color: "#38bdf8", fontWeight: 700 }}>{globalInfo.effectiveAvailable}</span></div>
              <div>Aggregated Reserved: <span style={{ color: "#eab308", fontWeight: 700 }}>{globalInfo.reserved}</span></div>
              <div>Aggregated Damaged: <span style={{ color: "#ef4444", fontWeight: 700 }}>{globalInfo.damaged}</span></div>
            </div>
          </div>

          <div style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "16px" }}>
            <h4 style={{ margin: "0 0 10px 0", fontSize: "0.9rem", color: "#38bdf8", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>📜 Real-Time Routing Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem" }}>Clear</button>
            </h4>
            <div style={{
              height: "160px",
              overflowY: "auto",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {logs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "50px" }}>No logs recorded yet. Click Allocate Order above!</div>
              ) : (
                logs.map((log, index) => (
                  <div key={index} style={{ whiteSpace: "pre-wrap" }}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}
