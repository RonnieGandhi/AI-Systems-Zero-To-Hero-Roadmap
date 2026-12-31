"use client";

import React, { useState } from "react";

// Stateful React Simulator
interface SimCanonicalProduct {
  canonicalId: string;
  cleanedTitle: string;
  brand: string;
  model: string;
  barcode: string;
  prices: Record<string, { price: number; timestamp: number }>;
}

export default function Simulator() {
  const [canonicalCatalog, setCanonicalCatalog] = useState<SimCanonicalProduct[]>([
    {
      canonicalId: "CAN-IPHONE15",
      cleanedTitle: "apple iphone 15 pro 128gb",
      brand: "Apple",
      model: "iphone 15 pro 128gb",
      barcode: "195949018442",
      prices: {
        Amazon: { price: 999.00, timestamp: Date.now() },
        Walmart: { price: 979.99, timestamp: Date.now() }
      }
    },
    {
      canonicalId: "CAN-GALAXY24",
      cleanedTitle: "samsung galaxy s24 ultra 256gb",
      brand: "Samsung",
      model: "galaxy s24 ultra 256gb",
      barcode: "887276856117",
      prices: {
        BestBuy: { price: 1299.99, timestamp: Date.now() - 30 * 60 * 60 * 1000 }, // 30 hours old (stale)
        Amazon: { price: 1199.00, timestamp: Date.now() }
      }
    }
  ]);

  const [inputRetailer, setInputRetailer] = useState("Amazon");
  const [inputRawTitle, setInputRawTitle] = useState("Apple iPhone 15 Pro 128GB Unlocked Model A3102 Space Grey");
  const [inputBarcode, setInputBarcode] = useState("195949018442");
  const [inputPrice, setInputPrice] = useState(989.00);
  const [selectedProductId, setSelectedProductId] = useState("CAN-IPHONE15");
  const [maxAgeHours, setMaxAgeHours] = useState(24);
  const [logs, setLogs] = useState<string[]>(["🔄 Comparison engine initialized."]);

  // Clean raw title
  const normalizeTitle = (title: string) => {
    return title.toLowerCase()
      .replace(/\b(unlocked|model|refurbished|oem|unlocked model)\b.*/gi, "")
      .trim();
  };

  const calculateJaccard = (s1: string, s2: string) => {
    const words1 = new Set(s1.toLowerCase().split(/\s+/));
    const words2 = new Set(s2.toLowerCase().split(/\s+/));
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    return union.size === 0 ? 0 : intersection.size / union.size;
  };

  const handleIngest = (e: React.FormEvent) => {
    e.preventDefault();
    const newLogs: string[] = [];

    newLogs.push(`📥 Ingesting feed from ${inputRetailer}: "${inputRawTitle}"`);

    // 1. Normalize
    const cleaned = normalizeTitle(inputRawTitle);
    newLogs.push(`🧹 Normalization Complete: "${cleaned}"`);

    // 2. Entity Matching
    let matchedProd: SimCanonicalProduct | null = null;
    let matchType = "";

    // 2a. Barcode match
    if (inputBarcode) {
      matchedProd = canonicalCatalog.find(p => p.barcode === inputBarcode) || null;
      if (matchedProd) matchType = "Exact Barcode Match";
    }

    // 2b. Fuzzy Title match
    if (!matchedProd) {
      let bestSim = 0;
      canonicalCatalog.forEach(p => {
        const sim = calculateJaccard(cleaned, p.cleanedTitle);
        if (sim > 0.65 && sim > bestSim) {
          bestSim = sim;
          matchedProd = p;
        }
      });
      if (matchedProd) matchType = `Fuzzy Jaccard Match (sim: ${(bestSim * 100).toFixed(0)}%)`;
    }

    if (matchedProd) {
      newLogs.push(`🔗 Match Identified [${matchType}]: Canonical ID: ${matchedProd.canonicalId}`);
      // Update catalog entry with new prices
      const updatedCatalog = canonicalCatalog.map(p => {
        if (p.canonicalId === matchedProd!.canonicalId) {
          return {
            ...p,
            prices: {
              ...p.prices,
              [inputRetailer]: { price: inputPrice, timestamp: Date.now() }
            }
          };
        }
        return p;
      });
      setCanonicalCatalog(updatedCatalog);
    } else {
      newLogs.push(`➕ No matches identified. Spawning new Canonical Entity in Catalog!`);
      const newId = "CAN-" + Math.random().toString(36).substring(2, 6).toUpperCase();
      let brand = "Generic";
      if (cleaned.includes("apple") || cleaned.includes("iphone")) brand = "Apple";
      else if (cleaned.includes("samsung") || cleaned.includes("galaxy")) brand = "Samsung";

      const newProd: SimCanonicalProduct = {
        canonicalId: newId,
        cleanedTitle: cleaned,
        brand,
        model: cleaned,
        barcode: inputBarcode,
        prices: {
          [inputRetailer]: { price: inputPrice, timestamp: Date.now() }
        }
      };
      setCanonicalCatalog(prev => [...prev, newProd]);
      setSelectedProductId(newId);
    }

    setLogs(prev => [...newLogs, ...prev]);
  };

  const getActivePricesForSelected = () => {
    const prod = canonicalCatalog.find(p => p.canonicalId === selectedProductId);
    if (!prod) return [];

    const now = Date.now();
    const limit = maxAgeHours * 60 * 60 * 1000;

    return Object.entries(prod.prices).map(([retailer, data]) => {
      const ageHours = (now - data.timestamp) / (60 * 60 * 1000);
      const isStale = ageHours > maxAgeHours;
      return {
        retailer,
        price: data.price,
        ageHours: Number(ageHours.toFixed(1)),
        isStale
      };
    }).sort((a, b) => a.price - b.price);
  };

  const handleUpdatePriceTime = (retailerName: string) => {
    // Set selected price date to yesterday (to simulate staleness)
    setCanonicalCatalog(prev =>
      prev.map(p => {
        if (p.canonicalId === selectedProductId && p.prices[retailerName]) {
          return {
            ...p,
            prices: {
              ...p.prices,
              [retailerName]: {
                ...p.prices[retailerName],
                timestamp: Date.now() - 30 * 60 * 60 * 1000 // 30 hours old
              }
            }
          };
        }
        return p;
      })
    );
    setLogs(prev => [`🔧 Simulated price updates for ${retailerName} set to STALE (30 hours old).`, ...prev]);
  };

  const activePrices = getActivePricesForSelected();
  const selectedProduct = canonicalCatalog.find(p => p.canonicalId === selectedProductId);

  const handleResetCatalog = () => {
    setCanonicalCatalog([
      {
        canonicalId: "CAN-IPHONE15",
        cleanedTitle: "apple iphone 15 pro 128gb",
        brand: "Apple",
        model: "iphone 15 pro 128gb",
        barcode: "195949018442",
        prices: {
          Amazon: { price: 999.00, timestamp: Date.now() },
          Walmart: { price: 979.99, timestamp: Date.now() }
        }
      },
      {
        canonicalId: "CAN-GALAXY24",
        cleanedTitle: "samsung galaxy s24 ultra 256gb",
        brand: "Samsung",
        model: "galaxy s24 ultra 256gb",
        barcode: "887276856117",
        prices: {
          BestBuy: { price: 1299.99, timestamp: Date.now() - 30 * 60 * 60 * 1000 },
          Amazon: { price: 1199.00, timestamp: Date.now() }
        }
      }
    ]);
    setSelectedProductId("CAN-IPHONE15");
    setLogs(["🔄 Simulator Catalog reset successfully."]);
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Price Comparison and Entity Normalizer Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Clean marketing strings, match products using barcodes, calculate Jaccard similarities, and purge stale feeds.
          </p>
        </div>
        <button onClick={handleResetCatalog} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 14px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Catalog</button>
      </div>

      {/* Grid Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Ingest Forms & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Feed Ingest Form */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 16px 0" }}>📥 Ingest Retailer Pricing Feed</h3>

            <form onSubmit={handleIngest} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
              <div>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Retailer Source</label>
                <select value={inputRetailer} onChange={(e) => setInputRetailer(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }}>
                  <option value="Amazon">Amazon</option>
                  <option value="Walmart">Walmart</option>
                  <option value="Target">Target</option>
                  <option value="BestBuy">Best Buy</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Feed Price ($)</label>
                <input type="number" step="0.01" min="1" value={inputPrice} onChange={(e) => setInputPrice(Number(e.target.value))} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <div style={{ gridColumn: "span 2" }}>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Raw Title Listing</label>
                <input type="text" value={inputRawTitle} onChange={(e) => setInputRawTitle(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <div style={{ gridColumn: "span 2" }}>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Barcode / UPC (Optional)</label>
                <input type="text" value={inputBarcode} onChange={(e) => setInputBarcode(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <button type="submit" style={{
                gridColumn: "span 2", background: "#0284c7", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", transition: "background 0.2s"
              }}>⚡ Ingest and Normalize Feed</button>

            </form>
          </div>

          {/* Normalization & Processing Logs */}
          <div style={{
            background: "rgba(0,0,0,0.3)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h4 style={{ margin: "0 0 12px 0", fontSize: "0.9rem", color: "#38bdf8", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>📜 Processing and Matching Engine Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem" }}>Clear</button>
            </h4>
            <div style={{
              height: "150px",
              overflowY: "auto",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {logs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "45px" }}>No logs recorded yet. Ingest a raw feed above!</div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} style={{ whiteSpace: "pre-wrap" }}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Right Side: Catalog & Prices */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Canonical catalog selector */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 12px 0" }}>📂 Canonical Index Catalog</h3>
            <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Select Canonical Product</label>
            <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)} style={{
              width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
            }}>
              {canonicalCatalog.map(p => (
                <option key={p.canonicalId} value={p.canonicalId}>{p.brand} - {p.cleanedTitle} ({p.canonicalId})</option>
              ))}
            </select>

            {selectedProduct && (
              <div style={{ marginTop: "12px", fontSize: "0.8rem", background: "rgba(0,0,0,0.2)", padding: "10px", borderRadius: "6px" }}>
                <div><strong>Brand:</strong> {selectedProduct.brand}</div>
                <div><strong>Model:</strong> {selectedProduct.model}</div>
                <div><strong>UPC Barcode:</strong> {selectedProduct.barcode || "N/A"}</div>
              </div>
            )}
          </div>

          {/* Pricing matrix with Staleness checks */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: 0 }}>📊 Retailer Prices Array</h3>

              {/* Staleness Threshold Slider */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Max Age: {maxAgeHours}h</span>
                <input type="range" min="1" max="48" step="1" value={maxAgeHours} onChange={(e) => setMaxAgeHours(Number(e.target.value))} style={{ width: "80px", accentColor: "#38bdf8", cursor: "pointer" }} />
              </div>
            </div>

            {activePrices.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", padding: "30px", background: "rgba(0,0,0,0.2)", borderRadius: "8px" }}>No active pricing matches for selected item.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {activePrices.map((p, idx) => (
                  <div key={p.retailer} style={{
                    background: p.isStale ? "rgba(239, 68, 68, 0.04)" : "rgba(255,255,255,0.03)",
                    border: p.isStale ? "1px solid rgba(239, 68, 68, 0.15)" : "1px solid rgba(255,255,255,0.06)",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    opacity: p.isStale ? 0.6 : 1
                  }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem" }}>{p.retailer}</span>
                        {idx === 0 && !p.isStale && (
                          <span style={{ background: "rgba(16, 185, 129, 0.15)", color: "#34d399", padding: "1px 4px", borderRadius: "3px", fontSize: "0.6rem" }}>Best Price</span>
                        )}
                        {p.isStale && (
                          <span style={{ background: "rgba(239, 68, 68, 0.15)", color: "#f87171", padding: "1px 4px", borderRadius: "3px", fontSize: "0.6rem" }}>Stale (Filtered)</span>
                        )}
                      </div>
                      <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Age: {p.ageHours} hours ago</span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "1.1rem", fontWeight: "bold", color: p.isStale ? "#ef4444" : "#10b981" }}>${p.price.toFixed(2)}</span>
                      {!p.isStale && (
                        <button onClick={() => handleUpdatePriceTime(p.retailer)} style={{
                          background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem"
                        }}>⏱️ Fail</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

      </div>

    </div>
  );
}
