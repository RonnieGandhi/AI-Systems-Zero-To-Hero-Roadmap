"use client";

import { useEffect, useState } from "react";

// Stateful React Simulator
interface ZoneState {
  id: string;
  name: string;
  h3Index: string;
  drivers: number;
  requests: number;
  multiplier: number;
  targetMultiplier: number;
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  const [zones, setZones] = useState<ZoneState[]>([
    { id: "Z1", name: "Downtown Core", h3Index: "8326a1fffffffff", drivers: 5, requests: 25, multiplier: 2.5, targetMultiplier: 2.5 },
    { id: "Z2", name: "International Airport", h3Index: "8326a5fffffffff", drivers: 2, requests: 18, multiplier: 3.2, targetMultiplier: 3.2 },
    { id: "Z3", name: "Residential Suburbs", h3Index: "8326a7fffffffff", drivers: 15, requests: 4, multiplier: 1.0, targetMultiplier: 1.0 },
    { id: "Z4", name: "Tech Park / Hub", h3Index: "8326a9fffffffff", drivers: 8, requests: 12, multiplier: 1.25, targetMultiplier: 1.25 }
  ]);

  const [coeff, setCoeff] = useState<number>(0.5);
  const [threshold, setThreshold] = useState<number>(1.2);
  const [rampDownStep, setRampDownStep] = useState<number>(0.2);

  // Estimation state
  const [selectedZone, setSelectedZone] = useState<string>("Z1");
  const [baseFare, setBaseFare] = useState<number>(15.00);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Surge pricing daemon active. Sampling spatial coordinates...", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const now = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time: now, message, type }, ...prev]);
  };

  // Dynamic Multiplier Formula Calculator
  const calculateMultiplier = (drivers: number, requests: number, prev: number) => {
    const ratio = drivers === 0 ? (requests > 0 ? 5.0 : 1.0) : requests / drivers;
    let target = 1.0;

    if (ratio > threshold) {
      target = 1.0 + (ratio - threshold) * coeff;
      target = Math.min(4.5, target);
    }

    // Apply gradual ramp-down
    if (target < prev) {
      if (prev - target > rampDownStep) {
        target = prev - rampDownStep;
      }
    }

    return Number(target.toFixed(2));
  };

  // Tick simulation loop to update target & current multipliers
  useEffect(() => {
    const timer = setInterval(() => {
      setZones(prevZones =>
        prevZones.map(zone => {
          const ratio = zone.drivers === 0 ? (zone.requests > 0 ? 5.0 : 1.0) : zone.requests / zone.drivers;
          let target = 1.0;
          if (ratio > threshold) {
            target = 1.0 + (ratio - threshold) * coeff;
            target = Math.min(4.5, target);
          }

          let nextMult = zone.multiplier;
          if (target > zone.multiplier) {
            nextMult = target; // price hike is instant
          } else if (target < zone.multiplier) {
            nextMult = Math.max(target, zone.multiplier - rampDownStep); // ramp down is gradual
          }

          nextMult = Number(nextMult.toFixed(2));
          return { ...zone, multiplier: nextMult, targetMultiplier: Number(target.toFixed(2)) };
        })
      );
    }, 2000);

    return () => clearInterval(timer);
  }, [coeff, threshold, rampDownStep]);

  const updateZoneDemand = (id: string, value: number) => {
    setZones(prev => prev.map(z => z.id === id ? { ...z, requests: value } : z));
    addLog(`Adjusted demand for zone ${id} to ${value} bookings/sec.`, "info");
  };

  const updateZoneSupply = (id: string, value: number) => {
    setZones(prev => prev.map(z => z.id === id ? { ...z, drivers: value } : z));
    addLog(`Adjusted supply for zone ${id} to ${value} vehicles.`, "info");
  };

  // relocation trigger: redistribute drivers from suburbs to high-surge cells
  const handleRelocate = () => {
    addLog("Relocating free drivers to high multiplier hotspots...", "success");
    setZones(prev => {
      // Find zone with highest multiplier
      let highestZone = prev[0];
      prev.forEach(z => {
        if (z.multiplier > highestZone.multiplier) highestZone = z;
      });

      // Find residential suburbs (Zone 3) to take drivers from
      return prev.map(z => {
        if (z.id === highestZone.id) {
          return { ...z, drivers: z.drivers + 4 };
        }
        if (z.id === "Z3") {
          return { ...z, drivers: Math.max(1, z.drivers - 4) };
        }
        return z;
      });
    });
  };

  // Selected Zone multiplier helper
  const selectedZoneData = zones.find(z => z.id === selectedZone);
  const estimationResult = selectedZoneData ? (baseFare * selectedZoneData.multiplier).toFixed(2) : "0.00";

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

      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>⚡</span> Dynamic Surge Pricing Visualizer
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Adjust drivers, bookings, thresholds, coefficients and monitor real-time spatial multipliers.
          </p>
        </div>
        <button onClick={handleRelocate} style={{
          background: "linear-gradient(135deg, #3b82f6, #8b5cf6)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", fontWeight: "bold"
        }}>🚗 Auto Relocate Drivers</button>
      </div>

      {/* Configuration Widgets */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr 1fr",
        gap: "16px",
        background: "rgba(255, 255, 255, 0.02)",
        border: "1px solid rgba(255, 255, 255, 0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Surge Threshold Ratio (Demand/Supply):</label>
          <input
            type="range"
            min="0.5"
            max="2.5"
            step="0.1"
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            style={{ width: "100%", accentColor: "#38bdf8" }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", marginTop: "4px" }}>
            <span>0.5x</span>
            <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{threshold}x ratio</span>
            <span>2.5x</span>
          </div>
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Surge Curve Coefficient (k):</label>
          <input
            type="range"
            min="0.1"
            max="1.5"
            step="0.1"
            value={coeff}
            onChange={(e) => setCoeff(parseFloat(e.target.value))}
            style={{ width: "100%", accentColor: "#38bdf8" }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", marginTop: "4px" }}>
            <span>0.1 (low)</span>
            <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{coeff} step</span>
            <span>1.5 (steep)</span>
          </div>
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Ramp-Down Decay Step (per 2s):</label>
          <input
            type="range"
            min="0.05"
            max="0.5"
            step="0.05"
            value={rampDownStep}
            onChange={(e) => setRampDownStep(parseFloat(e.target.value))}
            style={{ width: "100%", accentColor: "#38bdf8" }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", marginTop: "4px" }}>
            <span>0.05 (gradual)</span>
            <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{rampDownStep} per tick</span>
            <span>0.5 (fast)</span>
          </div>
        </div>
      </div>

      {/* Main Grid mapping Zones vs Estimation */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Spatial Zone Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          {zones.map(zone => {
            const ratio = zone.drivers === 0 ? (zone.requests > 0 ? 5.0 : 1.0) : zone.requests / zone.drivers;
            const isHighSurge = zone.multiplier >= 2.0;
            const isNormal = zone.multiplier === 1.0;

            return (
              <div key={zone.id} style={{
                background: "rgba(255, 255, 255, 0.02)",
                border: `1px solid ${isHighSurge ? "rgba(239, 68, 68, 0.3)" : isNormal ? "rgba(255,255,255,0.06)" : "rgba(234, 179, 8, 0.3)"}`,
                borderRadius: "12px",
                padding: "16px",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                transition: "all 0.3s"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: "0.9rem", color: "#fff" }}>{zone.name}</h4>
                    <span style={{ fontFamily: "monospace", fontSize: "0.7rem", color: "#64748b" }}>h3: {zone.h3Index}</span>
                  </div>
                  <span style={{
                    background: isHighSurge ? "rgba(239, 68, 68, 0.12)" : isNormal ? "rgba(255,255,255,0.04)" : "rgba(234, 179, 8, 0.12)",
                    color: isHighSurge ? "#f87171" : isNormal ? "#94a3b8" : "#fbbf24",
                    fontSize: "0.95rem",
                    fontWeight: "bold",
                    padding: "4px 8px",
                    borderRadius: "6px"
                  }}>{zone.multiplier.toFixed(2)}x</span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", marginBottom: "4px" }}>
                      <span style={{ color: "#94a3b8" }}>Demand (Requests/s):</span>
                      <span style={{ fontWeight: "bold" }}>{zone.requests}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="40"
                      value={zone.requests}
                      onChange={(e) => updateZoneDemand(zone.id, parseInt(e.target.value))}
                      style={{ width: "100%", accentColor: isHighSurge ? "#f87171" : "#fbbf24" }}
                    />
                  </div>

                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", marginBottom: "4px" }}>
                      <span style={{ color: "#94a3b8" }}>Supply (Active Drivers):</span>
                      <span style={{ fontWeight: "bold" }}>{zone.drivers}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="30"
                      value={zone.drivers}
                      onChange={(e) => updateZoneSupply(zone.id, parseInt(e.target.value))}
                      style={{ width: "100%", accentColor: "#10b981" }}
                    />
                  </div>
                </div>

                <div style={{
                  background: "rgba(255,255,255,0.02)",
                  padding: "8px",
                  borderRadius: "6px",
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.75rem"
                }}>
                  <span style={{ color: "#64748b" }}>Ratio (D/S):</span>
                  <span style={{ fontWeight: "bold", color: ratio > threshold ? "#fbbf24" : "#94a3b8" }}>{ratio.toFixed(2)}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Booking & Calculations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>

          {/* Fare Estimator */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 16px 0", fontWeight: 650 }}>🚕 Live Fare Estimation Tool</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "0.85rem" }}>

              <div>
                <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Select Geozoned Hub:</label>
                <select
                  value={selectedZone}
                  onChange={(e) => setSelectedZone(e.target.value)}
                  style={{
                    width: "100%",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    padding: "8px",
                    borderRadius: "6px",
                    outline: "none"
                  }}
                >
                  {zones.map(z => (
                    <option key={z.id} value={z.id}>{z.name} ({z.multiplier.toFixed(2)}x)</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Base Fare Amt ($):</label>
                <input
                  type="number"
                  value={baseFare}
                  onChange={(e) => setBaseFare(Math.max(1, parseFloat(e.target.value) || 0))}
                  style={{
                    width: "100%",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    padding: "8px",
                    borderRadius: "6px",
                    outline: "none"
                  }}
                />
              </div>

              <div style={{ height: "1px", background: "rgba(255,255,255,0.08)", margin: "8px 0" }}></div>

              <div style={{
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                background: "rgba(56, 189, 248, 0.05)",
                border: "1px solid rgba(56, 189, 248, 0.15)",
                borderRadius: "8px",
                padding: "12px"
              }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Base Booking Fare:</span>
                  <span>${baseFare.toFixed(2)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", color: "#fbbf24" }}>
                  <span>Surge Multiplier Applied:</span>
                  <span>{selectedZoneData?.multiplier.toFixed(2)}x</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "1.1rem", fontWeight: "bold", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "8px", marginTop: "4px" }}>
                  <span>Final Estimated Fare:</span>
                  <span style={{ color: "#38bdf8" }}>${estimationResult}</span>
                </div>
              </div>

            </div>
          </div>

          {/* Console logs */}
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
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Surge Calculator Engine Logs</span>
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
