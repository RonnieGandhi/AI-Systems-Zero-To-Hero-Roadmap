"use client";

import { useState } from "react";

// Helper interfaces for stateful simulator
interface SimProduct {
  id: string;
  name: string;
  price: number;
  stock: number;
}

interface SimCartItem {
  productId: string;
  quantity: number;
}

enum MergePolicy {
  KEEP_GUEST = "KEEP_GUEST",
  KEEP_USER = "KEEP_USER",
  SUM_QUANTITIES = "SUM_QUANTITIES",
  PREFER_HIGHER_QTY = "PREFER_HIGHER_QTY"
}

// Stateful React Simulator
export default function Simulator() {
  const [products, setProducts] = useState<SimProduct[]>([
    { id: "laptop", name: "Pro Laptop", price: 1200, stock: 2 },
    { id: "headphones", name: "Noise Cancelling Headphones", price: 250, stock: 0 }, // Out of stock
    { id: "keyboard", name: "Mechanical Keyboard", price: 150, stock: 5 },
    { id: "mouse", name: "Wireless Mouse", price: 80, stock: 10 }
  ]);

  const [guestCart, setGuestCart] = useState<SimCartItem[]>([
    { productId: "laptop", quantity: 3 }, // Exceeds stock
    { productId: "headphones", quantity: 1 }, // Out of stock
    { productId: "mouse", quantity: 2 }
  ]);

  const [userCart, setUserCart] = useState<SimCartItem[]>([
    { productId: "laptop", quantity: 1 },
    { productId: "keyboard", quantity: 1 }
  ]);

  const [mergePolicy, setMergePolicy] = useState(MergePolicy.PREFER_HIGHER_QTY as MergePolicy);
  const [notifications, setNotifications] = useState([] as string[]);
  const [isMerged, setIsMerged] = useState<boolean>(false);

  // Helper: Get product details
  const getProduct = (id: string) => products.find(p => p.id === id);

  // Dynamic Stock controls
  const handleUpdateStock = (id: string, newStock: number) => {
    setProducts(prev =>
      prev.map(p => (p.id === id ? { ...p, stock: Math.max(0, newStock) } : p))
    );
  };

  // Add Item to Guest Cart
  const handleAddToGuestCart = (productId: string) => {
    setGuestCart(prev => {
      const existing = prev.find(item => item.productId === productId);
      if (existing) {
        return prev.map(item =>
          item.productId === productId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  // Add Item to User Cart
  const handleAddToUserCart = (productId: string) => {
    setUserCart(prev => {
      const existing = prev.find(item => item.productId === productId);
      if (existing) {
        return prev.map(item =>
          item.productId === productId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  // Trigger Merge
  const handleMergeCarts = () => {
    const alerts: string[] = [];
    const merged = new Map<string, number>();

    // Load initial user cart items
    userCart.forEach(item => {
      merged.set(item.productId, item.quantity);
    });

    // Merge guest cart items
    guestCart.forEach(guestItem => {
      const prodId = guestItem.productId;
      const prod = getProduct(prodId);
      const userQty = merged.get(prodId);

      let targetQty = 0;
      if (userQty === undefined) {
        targetQty = guestItem.quantity;
      } else {
        switch (mergePolicy) {
          case MergePolicy.KEEP_GUEST:
            targetQty = guestItem.quantity;
            break;
          case MergePolicy.KEEP_USER:
            targetQty = userQty;
            break;
          case MergePolicy.SUM_QUANTITIES:
            targetQty = userQty + guestItem.quantity;
            break;
          case MergePolicy.PREFER_HIGHER_QTY:
            targetQty = Math.max(userQty, guestItem.quantity);
            break;
        }
      }

      // Check stock
      const stock = prod ? prod.stock : 0;
      if (stock <= 0) {
        alerts.push("⚠️ Removed product: " + (prod?.name || prodId) + " (Out of Stock)");
        merged.delete(prodId);
      } else if (targetQty > stock) {
        alerts.push("⚠️ Reduced qty of: " + (prod?.name || prodId) + " from " + targetQty + " to " + stock + " due to limited stock.");
        merged.set(prodId, stock);
      } else {
        merged.set(prodId, targetQty);
      }
    });

    // Check user-only items stock as well
    merged.forEach((qty, prodId) => {
      const prod = getProduct(prodId);
      const stock = prod ? prod.stock : 0;
      if (stock <= 0) {
        alerts.push("⚠️ Removed product: " + (prod?.name || prodId) + " (Out of Stock)");
        merged.delete(prodId);
      } else if (qty > stock) {
        alerts.push("⚠️ Reduced qty of: " + (prod?.name || prodId) + " from " + qty + " to " + stock + " due to limited stock.");
        merged.set(prodId, stock);
      }
    });

    // Reconstruct list
    const finalItems: SimCartItem[] = [];
    merged.forEach((quantity, productId) => {
      finalItems.push({ productId, quantity });
    });

    setUserCart(finalItems);
    setGuestCart([]); // Clear guest session cart
    setNotifications(alerts);
    setIsMerged(true);
  };

  const handleResetCarts = () => {
    setGuestCart([
      { productId: "laptop", quantity: 3 },
      { productId: "headphones", quantity: 1 },
      { productId: "mouse", quantity: 2 }
    ]);
    setUserCart([
      { productId: "laptop", quantity: 1 },
      { productId: "keyboard", quantity: 1 }
    ]);
    setNotifications([]);
    setIsMerged(false);
  };

  return (
    <div className="simulator-box" style={{
      padding: "20px",
      background: "rgba(30, 30, 45, 0.6)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      fontFamily: "system-ui, sans-serif"
    }}>
      <h2 style={{ color: "#fff", marginBottom: "15px", display: "flex", alignItems: "center", gap: "10px" }}>
        <span>❖</span> Guest & Logged-in Cart Merger Simulator
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Configure stock balances, choose dynamic merge policies, simulate user logins, and resolve out-of-stock discrepancies on the fly.
      </p>

      {/* Main Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: "20px" }}>

        {/* Left Side: Carts states */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Guest Cart */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fcd34d", margin: "0 0 10px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>🛒 Anonymous Guest Cart (Session)</span>
              {!isMerged && (
                <span style={{ fontSize: "0.75rem", background: "rgba(252, 211, 77, 0.15)", color: "#fcd34d", padding: "2px 6px", borderRadius: "4px" }}>
                  Active Session
                </span>
              )}
            </h4>

            {guestCart.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.85rem", padding: "15px", background: "rgba(0,0,0,0.15)", borderRadius: "6px" }}>
                {isMerged ? "Session Cart Cleared (Merged into User Account)" : "Guest Cart is Empty."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {guestCart.map(item => {
                  const prod = getProduct(item.productId);
                  return (
                    <div key={item.productId} style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "8px 12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      color: "#fff"
                    }}>
                      <span>{prod?.name || item.productId}</span>
                      <span style={{ color: "#fcd34d", fontWeight: "bold" }}>Qty: {item.quantity}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* User Account Cart */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#60a5fa", margin: "0 0 10px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>👤 Authenticated User Cart (Alice)</span>
              <span style={{ fontSize: "0.75rem", background: "rgba(96, 165, 250, 0.15)", color: "#60a5fa", padding: "2px 6px", borderRadius: "4px" }}>
                Persistent Store
              </span>
            </h4>

            {userCart.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.85rem", padding: "15px", background: "rgba(0,0,0,0.15)", borderRadius: "6px" }}>
                User Cart is Empty.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {userCart.map(item => {
                  const prod = getProduct(item.productId);
                  return (
                    <div key={item.productId} style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "8px 12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      color: "#fff"
                    }}>
                      <span>{prod?.name || item.productId}</span>
                      <span style={{ color: "#60a5fa", fontWeight: "bold" }}>Qty: {item.quantity}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Actions & Merge Policies */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>Merge Trigger Panel</h4>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "6px" }}>
                  Select Conflict Resolution Policy:
                </label>
                <select
                  value={mergePolicy}
                  onChange={e => setMergePolicy(e.target.value as MergePolicy)}
                  disabled={isMerged}
                  style={{
                    width: "100%",
                    padding: "8px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value={MergePolicy.PREFER_HIGHER_QTY}>PREFER_HIGHER_QTY (max of both)</option>
                  <option value={MergePolicy.SUM_QUANTITIES}>SUM_QUANTITIES (Add quantities)</option>
                  <option value={MergePolicy.KEEP_GUEST}>KEEP_GUEST (Overwrites duplicate items)</option>
                  <option value={MergePolicy.KEEP_USER}>KEEP_USER (Ignores duplicates from guest)</option>
                </select>
              </div>

              <div style={{ display: "flex", gap: "10px", marginTop: "5px" }}>
                <button
                  onClick={handleMergeCarts}
                  disabled={isMerged}
                  style={{
                    flex: "1.2",
                    padding: "10px",
                    background: isMerged ? "rgba(255,255,255,0.06)" : "#10b981",
                    color: isMerged ? "#64748b" : "#fff",
                    border: "none",
                    borderRadius: "6px",
                    cursor: isMerged ? "default" : "pointer",
                    fontWeight: "bold",
                    transition: "all 0.2s"
                  }}
                >
                  {isMerged ? "Carts Merged ✅" : "🔐 Log In & Merge"}
                </button>
                {isMerged && (
                  <button
                    onClick={handleResetCarts}
                    style={{
                      flex: "0.8",
                      padding: "10px",
                      background: "rgba(255,255,255,0.1)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontWeight: "bold"
                    }}
                  >
                    Reset Simulation
                  </button>
                )}
              </div>
            </div>
          </div>

        </div>

        {/* Right Side: Inventory Registry & Notifications */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Inventory Controls */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>Inventory Registry Status</h4>
            <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "12px" }}>
              Configure stock levels on the fly to see how the merge service prevents double-booking or out-of-stock errors.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {products.map(p => (
                <div key={p.id} style={{
                  padding: "8px 12px",
                  background: "rgba(0,0,0,0.2)",
                  borderRadius: "6px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <div style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#fff" }}>{p.name}</div>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Cost: ${p.price}</div>
                  </div>

                  {/* Stock updater controls */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <button
                      onClick={() => handleUpdateStock(p.id, p.stock - 1)}
                      style={{ width: "24px", height: "24px", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    >
                      -
                    </button>
                    <span style={{
                      fontSize: "0.85rem",
                      fontWeight: "bold",
                      width: "30px",
                      textAlign: "center",
                      color: p.stock === 0 ? "#ef4444" : "#10b981"
                    }}>
                      {p.stock}
                    </span>
                    <button
                      onClick={() => handleUpdateStock(p.id, p.stock + 1)}
                      style={{ width: "24px", height: "24px", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Quick add items to cart */}
            <div style={{ marginTop: "15px", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "12px" }}>
              <div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "8px", fontWeight: "bold" }}>Add Items to Carts:</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {products.map(p => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>{p.name}</span>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        onClick={() => handleAddToGuestCart(p.id)}
                        disabled={isMerged}
                        style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(252, 211, 77, 0.15)", color: "#fcd34d", border: "1px solid rgba(252, 211, 77, 0.3)", borderRadius: "4px", cursor: isMerged ? "default" : "pointer" }}
                      >
                        + Guest
                      </button>
                      <button
                        onClick={() => handleAddToUserCart(p.id)}
                        style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(96, 165, 250, 0.15)", color: "#60a5fa", border: "1px solid rgba(96, 165, 250, 0.3)", borderRadius: "4px", cursor: "pointer" }}
                      >
                        + User
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* Merge Alerts / Notifications */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px", flex: "1" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>System Reconcile Notifications</h4>

            {notifications.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.8rem", padding: "20px" }}>
                {isMerged ? "Clean Merge! No inventory issues or adjustments needed." : "Trigger login to run reconciliation."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {notifications.map((note, index) => (
                  <div key={index} style={{
                    padding: "8px 12px",
                    background: "rgba(239, 68, 68, 0.1)",
                    borderLeft: "3px solid #ef4444",
                    borderRadius: "4px",
                    fontSize: "0.75rem",
                    color: "#fca5a5"
                  }}>
                    {note}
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
