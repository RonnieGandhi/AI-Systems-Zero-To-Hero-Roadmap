"use client";

import { useMemo, useState } from "react";

// Stateful React Simulator
interface SimPromotion {
  id: string;
  code: string;
  type: "PERCENTAGE" | "FLAT_OFF" | "FREE_SHIPPING" | "BOGO";
  value: number;
  targetCategory: string | null;
  minSpend: number;
  isExclusive: boolean;
  limit: number;
  remaining: number;
}

interface CartItem {
  id: string;
  category: "Electronics" | "Apparel" | "Books" | "Grocery";
  name: string;
  price: number;
  quantity: number;
}

interface LogEntry {
  timestamp: string;
  message: string;
  type: "info" | "success" | "warn" | "error";
}

export default function Simulator() {
  // Demo Catalog
  const catalog = [
    { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120 },
    { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80 },
    { id: "b1", category: "Books", name: "System Design Blueprint Vol 1", price: 45 },
    { id: "g1", category: "Grocery", name: "Organic Ceremonial Match Set", price: 30 }
  ] as const;

  // State Variables
  const [cart, setCart] = useState<CartItem[]>([
    { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120, quantity: 1 },
    { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80, quantity: 2 }
  ]);

  const [promotions, setPromotions] = useState<SimPromotion[]>([
    {
      id: "P1",
      code: "WELCOME20",
      type: "PERCENTAGE",
      value: 0.20,
      targetCategory: null,
      minSpend: 100,
      isExclusive: false,
      limit: 20,
      remaining: 18
    },
    {
      id: "P2",
      code: "SUPERFLAT",
      type: "FLAT_OFF",
      value: 30.00,
      targetCategory: null,
      minSpend: 150,
      isExclusive: false,
      limit: 10,
      remaining: 8
    },
    {
      id: "P3",
      code: "FREE_SHIP",
      type: "FREE_SHIPPING",
      value: 15.00, // Shipping fee discount
      targetCategory: null,
      minSpend: 50,
      isExclusive: false,
      limit: 5,
      remaining: 4
    },
    {
      id: "P4",
      code: "BOGO_APPAREL",
      type: "BOGO",
      value: 0,
      targetCategory: "Apparel",
      minSpend: 0,
      isExclusive: false,
      limit: 8,
      remaining: 6
    },
    {
      id: "P5",
      code: "VIP_EXCLUSIVE",
      type: "PERCENTAGE",
      value: 0.35,
      targetCategory: null,
      minSpend: 200,
      isExclusive: true,
      limit: 5,
      remaining: 5
    }
  ]);

  const [stackingPolicy, setStackingPolicy] = useState<"EXCLUSIVE" | "ADDITIVE" | "BEST_DEAL">("BEST_DEAL");
  const [simulateFailure, setSimulateFailure] = useState<boolean>(false);
  const [logs, setLogs] = useState<LogEntry[]>([
    { timestamp: "13:50:00", message: "Discount engine initialized with 5 active policies.", type: "info" }
  ]);

  const shippingCost = 15.00;

  // Add Log Entry Helper
  const addLog = (message: string, type: "info" | "success" | "warn" | "error" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ timestamp: time, message, type }, ...prev]);
  };

  // Cart Subtotal Calculation
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  }, [cart]);

  // Dynamic Discount Solver
  const calculationBreakdown = useMemo(() => {
    const applicable: { promo: SimPromotion; amount: number; desc: string }[] = [];

    promotions.forEach(promo => {
      if (promo.remaining <= 0) return;

      let amount = 0;
      let desc = "";

      if (promo.type === "PERCENTAGE") {
        if (subtotal >= promo.minSpend) {
          if (promo.targetCategory) {
            const catSum = cart
              .filter(item => item.category === promo.targetCategory)
              .reduce((s, i) => s + i.price * i.quantity, 0);
            amount = catSum * promo.value;
            desc = `${promo.value * 100}% off Category: ${promo.targetCategory}`;
          } else {
            amount = subtotal * promo.value;
            desc = `${promo.value * 100}% off entire cart`;
          }
        }
      }
      else if (promo.type === "FLAT_OFF") {
        if (subtotal >= promo.minSpend) {
          amount = Math.min(subtotal, promo.value);
          desc = `$${promo.value} Flat Off`;
        }
      }
      else if (promo.type === "FREE_SHIPPING") {
        if (subtotal >= promo.minSpend) {
          amount = shippingCost;
          desc = "Free standard shipping ($15 savings)";
        }
      }
      else if (promo.type === "BOGO") {
        cart.forEach(item => {
          if (!promo.targetCategory || item.category === promo.targetCategory) {
            const freePairs = Math.floor(item.quantity / 2);
            amount += freePairs * item.price;
          }
        });
        if (amount > 0) {
          desc = `BOGO Free Item discount on ${promo.targetCategory}`;
        }
      }

      if (amount > 0) {
        applicable.push({ promo, amount, desc });
      }
    });

    // Resolve stacking policies
    let finalApplied: { promo: SimPromotion; amount: number; desc: string }[] = [];

    if (stackingPolicy === "EXCLUSIVE") {
      // Find single highest
      const highest = [...applicable].sort((a, b) => b.amount - a.amount)[0];
      if (highest) finalApplied = [highest];
    }
    else if (stackingPolicy === "BEST_DEAL") {
      // Find highest single exclusive OR sum of all compatible non-exclusives
      const exclusives = applicable.filter(a => a.promo.isExclusive);
      const nonExclusives = applicable.filter(a => !a.promo.isExclusive);

      const bestExclusive = [...exclusives].sort((a, b) => b.amount - a.amount)[0];
      const totalNonExclusives = nonExclusives.reduce((sum, r) => sum + r.amount, 0);

      if (bestExclusive && bestExclusive.amount > totalNonExclusives) {
        finalApplied = [bestExclusive];
      } else {
        finalApplied = nonExclusives;
      }
    }
    else {
      // ADDITIVE - stack all non-exclusives
      finalApplied = applicable.filter(a => !a.promo.isExclusive);
    }

    const totalDiscount = finalApplied.reduce((sum, item) => sum + item.amount, 0);
    const shippingDiscount = finalApplied.some(item => item.promo.type === "FREE_SHIPPING") ? shippingCost : 0;
    const itemDiscounts = totalDiscount - shippingDiscount;

    const finalSubtotal = Math.max(0, subtotal - itemDiscounts);
    const finalShipping = Math.max(0, shippingCost - shippingDiscount);
    const grandTotal = finalSubtotal + finalShipping;

    return {
      applied: finalApplied,
      totalDiscount,
      grandTotal,
      finalSubtotal,
      finalShipping
    };
  }, [promotions, cart, subtotal, stackingPolicy]);

  // Cart Mutation Helpers
  const addToCart = (catalogId: string) => {
    const item = catalog.find(i => i.id === catalogId);
    if (!item) return;

    setCart(prev => {
      const existing = prev.find(i => i.id === catalogId);
      if (existing) {
        return prev.map(i => i.id === catalogId ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    addLog(`Added 1x ${item.name} to cart.`, "info");
  };

  const removeOne = (id: string) => {
    setCart(prev => prev.map(item => {
      if (item.id === id) {
        const nextQty = item.quantity - 1;
        return nextQty > 0 ? { ...item, quantity: nextQty } : null;
      }
      return item;
    }).filter((x): x is CartItem => x !== null));
    addLog(`Decremented item quantity.`, "info");
  };

  // Perform Atomic checkout simulation
  const handleCheckout = () => {
    addLog("Initiating checkout sequence...", "info");
    addLog("Evaluating active rule conditions against OrderContext...", "info");

    const appliedSet = calculationBreakdown.applied;
    if (appliedSet.length === 0) {
      addLog(`Checkout completed. No active promotions applied. Total Paid: $${(subtotal + shippingCost).toFixed(2)}`, "success");
      return;
    }

    addLog(`Applying stacking strategy policy: ${stackingPolicy}`, "info");

    // Atomic Acquire step
    addLog("Acquiring locks on promotion pools atomically...", "info");
    let locksSucceeded = true;
    const lockedIds: string[] = [];

    for (const applied of appliedSet) {
      const currentPromo = promotions.find(p => p.id === applied.promo.id);
      if (!currentPromo || currentPromo.remaining <= 0) {
        locksSucceeded = false;
        addLog(`Lock acquisition failed for code: ${applied.promo.code}. Pool exhausted.`, "error");
        break;
      }
      lockedIds.push(applied.promo.id);
    }

    if (!locksSucceeded) {
      addLog("Transaction aborted. Rollback initiated on partial locks.", "warn");
      return;
    }

    // Temporarily acquire pool levels
    setPromotions(prev =>
      prev.map(p => lockedIds.includes(p.id) ? { ...p, remaining: p.remaining - 1 } : p)
    );
    lockedIds.forEach(id => {
      const code = promotions.find(p => p.id === id)?.code;
      addLog(`Acquired lock on promo pool [${code}]. Remaining limit decremented.`, "success");
    });

    // Simulated Gateway Authorization
    addLog("Triggering credit authorization gateway callback...", "info");
    setTimeout(() => {
      if (simulateFailure) {
        addLog("Payment Gateway rejected token! Error code: GW_402_PAYMENT_REQUIRED", "error");
        // Transaction Rollback
        setPromotions(prev =>
          prev.map(p => lockedIds.includes(p.id) ? { ...p, remaining: p.remaining + 1 } : p)
        );
        addLog("Saga Compensator triggered. Released pool locks. Counters restored.", "warn");
      } else {
        addLog("Payment successfully authorized by processor.", "success");
        addLog(`Checkout complete! Saved $${calculationBreakdown.totalDiscount.toFixed(2)} on invoice.`, "success");
      }
    }, 800);
  };

  const handleReset = () => {
    setPromotions([
      { id: "P1", code: "WELCOME20", type: "PERCENTAGE", value: 0.20, targetCategory: null, minSpend: 100, isExclusive: false, limit: 20, remaining: 18 },
      { id: "P2", code: "SUPERFLAT", type: "FLAT_OFF", value: 30.00, targetCategory: null, minSpend: 150, isExclusive: false, limit: 10, remaining: 8 },
      { id: "P3", code: "FREE_SHIP", type: "FREE_SHIPPING", value: 15.00, targetCategory: null, minSpend: 50, isExclusive: false, limit: 5, remaining: 4 },
      { id: "P4", code: "BOGO_APPAREL", type: "BOGO", value: 0, targetCategory: "Apparel", minSpend: 0, isExclusive: false, limit: 8, remaining: 6 },
      { id: "P5", code: "VIP_EXCLUSIVE", type: "PERCENTAGE", value: 0.35, targetCategory: null, minSpend: 200, isExclusive: true, limit: 5, remaining: 5 }
    ]);
    setCart([
      { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120, quantity: 1 },
      { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80, quantity: 2 }
    ]);
    setLogs([{ timestamp: "13:50:00", message: "Discount pools successfully reset.", type: "info" }]);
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

      {/* Header Panel */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#10b981" }}>❖</span> Atomic Discount &amp; Promotion Engine
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Multi-rule stacking policies, automatic best-deal calculation, and thread-safe Saga checkout rollbacks.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", transition: "all 0.2s"
        }}
          onMouseOver={e => e.currentTarget.style.background = "rgba(255,255,255,0.12)"}
          onMouseOut={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>🔄 Reset Pools</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.1fr", gap: "24px" }}>

        {/* Left Column: Cart & Operations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Shop Item Selector */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🛍️ Add Mock Items to Order</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              {catalog.map(item => (
                <button
                  key={item.id}
                  onClick={() => addToCart(item.id)}
                  style={{
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    borderRadius: "8px",
                    padding: "10px",
                    color: "#f1f5f9",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s"
                  }}
                  onMouseOver={e => e.currentTarget.style.borderColor = "#10b981"}
                  onMouseOut={e => e.currentTarget.style.borderColor = "rgba(255,255,255,0.06)"}
                >
                  <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{item.category}</div>
                  <div style={{ fontSize: "0.8rem", fontWeight: "bold", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</div>
                  <div style={{ fontSize: "0.8rem", color: "#10b981", marginTop: "2px" }}>${item.price.toFixed(2)}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Cart Breakdown */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🛒 Cart Item Registry</h3>
            {cart.length === 0 ? (
              <p style={{ color: "#64748b", fontSize: "0.8rem", textAlign: "center", margin: "20px 0" }}>Your current order is empty.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {cart.map(item => (
                  <div key={item.id} style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "rgba(255, 255, 255, 0.02)",
                    padding: "8px 12px",
                    borderRadius: "8px"
                  }}>
                    <div>
                      <span style={{ fontSize: "0.85rem", fontWeight: "bold" }}>{item.name}</span>
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>${item.price} each • Subtotal: ${(item.price * item.quantity).toFixed(2)}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <button onClick={() => removeOne(item.id)} style={{
                        background: "rgba(239, 68, 68, 0.12)", border: "none", color: "#fca5a5", width: "24px", height: "24px", borderRadius: "6px", cursor: "pointer"
                      }}>-</button>
                      <span style={{ fontSize: "0.85rem", fontWeight: "bold", minWidth: "20px", textAlign: "center" }}>{item.quantity}</span>
                      <button onClick={() => addToCart(item.id)} style={{
                        background: "rgba(16, 185, 129, 0.12)", border: "none", color: "#a7f3d0", width: "24px", height: "24px", borderRadius: "6px", cursor: "pointer"
                      }}>+</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stacking Rule Options */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>⚙️ Stacking Policy Configuration</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {(["EXCLUSIVE", "ADDITIVE", "BEST_DEAL"] as const).map(policy => (
                <label key={policy} style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px",
                  background: stackingPolicy === policy ? "rgba(16, 185, 129, 0.08)" : "rgba(255,255,255,0.01)",
                  border: `1px solid ${stackingPolicy === policy ? "#10b981" : "rgba(255,255,255,0.06)"}`,
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "0.8rem",
                  transition: "all 0.2s"
                }}>
                  <input
                    type="radio"
                    name="policy"
                    checked={stackingPolicy === policy}
                    onChange={() => setStackingPolicy(policy)}
                    style={{ accentColor: "#10b981" }}
                  />
                  <div>
                    <span style={{ fontWeight: "bold" }}>{policy}</span>
                    <span style={{ display: "block", fontSize: "0.7rem", color: "#64748b", marginTop: "2px" }}>
                      {policy === "EXCLUSIVE" && "Only apply the single best eligible coupon code."}
                      {policy === "ADDITIVE" && "Stack all valid coupons in succession."}
                      {policy === "BEST_DEAL" && "Intelligently pick optimal set (Exclusive vs Stacking sum)."}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

        </div>

        {/* Right Column: Calculations & Logging Console */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Active Campaigns Counters */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🎟️ Global Campaign Stock (Atomic)</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {promotions.map(promo => {
                const isApplied = calculationBreakdown.applied.some(x => x.promo.id === promo.id);
                return (
                  <div key={promo.id} style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: isApplied ? "rgba(16, 185, 129, 0.06)" : "rgba(255,255,255,0.01)",
                    border: `1px solid ${isApplied ? "#10b981" : "rgba(255,255,255,0.06)"}`,
                    padding: "8px 12px",
                    borderRadius: "8px"
                  }}>
                    <div>
                      <span style={{ fontWeight: "bold", fontSize: "0.8rem", color: isApplied ? "#10b981" : "#f1f5f9" }}>{promo.code}</span>
                      <span style={{ fontSize: "0.7rem", color: "#64748b", marginLeft: "8px" }}>
                        ({promo.type === "BOGO" ? "BOGO" : promo.type === "FREE_SHIPPING" ? "Free Ship" : promo.value * 100 + "%"})
                      </span>
                    </div>
                    <div style={{ fontSize: "0.8rem" }}>
                      <span style={{ color: promo.remaining <= 3 ? "#ef4444" : "#10b981", fontWeight: "bold" }}>
                        {promo.remaining}
                      </span>
                      <span style={{ color: "#64748b" }}> / {promo.limit} left</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pricing Ledger Card */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 16px 0", fontWeight: 650 }}>💳 Invoice Summary</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Cart Subtotal:</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Est. Standard Shipping:</span>
                <span>${shippingCost.toFixed(2)}</span>
              </div>

              {/* Discount Lines */}
              {calculationBreakdown.applied.map((line, idx) => (
                <div key={idx} style={{ display: "flex", justifyContent: "space-between", color: "#10b981" }}>
                  <span>✓ Promo [{line.promo.code}] applied:</span>
                  <span>-${line.amount.toFixed(2)}</span>
                </div>
              ))}

              <div style={{ height: "1px", background: "rgba(255,255,255,0.08)", margin: "8px 0" }}></div>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "1.05rem", fontWeight: "bold" }}>
                <span>Grand Total:</span>
                <span style={{ color: "#10b981" }}>${calculationBreakdown.grandTotal.toFixed(2)}</span>
              </div>
            </div>

            {/* Checkbox for Simulate failure */}
            <div style={{ margin: "20px 0 10px 0" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.75rem", cursor: "pointer", color: "#94a3b8" }}>
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  style={{ accentColor: "#ef4444" }}
                />
                ⚠️ Simulate Gateway Credit/Debit card payment failure
              </label>
            </div>

            <button
              onClick={handleCheckout}
              disabled={cart.length === 0}
              style={{
                width: "100%",
                background: cart.length === 0 ? "rgba(255,255,255,0.02)" : "#10b981",
                border: "none",
                borderRadius: "8px",
                color: cart.length === 0 ? "#64748b" : "#0f111a",
                padding: "12px",
                fontWeight: "bold",
                cursor: cart.length === 0 ? "not-allowed" : "pointer",
                transition: "all 0.2s"
              }}
            >
              Checkout Order &amp; Apply Promos
            </button>
          </div>

          {/* Logs Console */}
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
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Atomic Locks &amp; Saga State Log</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear logs</button>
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
                  [{log.timestamp}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
