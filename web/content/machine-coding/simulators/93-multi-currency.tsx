"use client";

import { useEffect, useState } from "react";

// Stateful React Simulator
interface WalletBalances {
  USD: number;
  EUR: number;
  GBP: number;
  JPY: number;
}

interface FXRatePair {
  pair: string;
  from: keyof WalletBalances;
  to: keyof WalletBalances;
  midRate: number;
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

interface LockedQuote {
  from: keyof WalletBalances;
  to: keyof WalletBalances;
  rate: number;
  feeRate: number;
  netRate: number;
  sourceAmount: number;
  estimatedTarget: number;
  expires: number;
}

export default function Simulator() {
  const [walletA, setWalletA] = useState<WalletBalances>({
    USD: 500.0000,
    EUR: 120.0000,
    GBP: 0.0000,
    JPY: 15000.0000
  });

  const [walletB, setWalletB] = useState<WalletBalances>({
    USD: 200.0000,
    EUR: 350.5000,
    GBP: 80.0000,
    JPY: 0.0000
  });

  // Spread markup platform fee: 1.5%
  const [feeSpread, setFeeSpread] = useState<number>(0.015);

  // Exchange Rates Board
  const [fxRates, setFxRates] = useState<FXRatePair[]>([
    { pair: "USD/EUR", from: "USD", to: "EUR", midRate: 0.9250 },
    { pair: "USD/GBP", from: "USD", to: "GBP", midRate: 0.7880 },
    { pair: "USD/JPY", from: "USD", to: "JPY", midRate: 155.60 },
    { pair: "EUR/GBP", from: "EUR", to: "GBP", midRate: 0.8520 },
    { pair: "GBP/JPY", from: "GBP", to: "JPY", midRate: 197.40 }
  ]);

  // Quote states
  const [activeQuote, setActiveQuote] = useState<LockedQuote | null>(null);
  const [quoteTTL, setQuoteTTL] = useState<number>(0);

  const [convertWallet, setConvertWallet] = useState<"A" | "B">("A");
  const [convertFrom, setConvertFrom] = useState<keyof WalletBalances>("USD");
  const [convertTo, setConvertTo] = useState<keyof WalletBalances>("EUR");
  const [convertAmount, setConvertAmount] = useState<number>(100);

  // Transfer states
  const [transferFrom, setTransferFrom] = useState<keyof WalletBalances>("USD");
  const [transferTo, setTransferTo] = useState<keyof WalletBalances>("EUR");
  const [transferAmount, setTransferAmount] = useState<number>(50);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Precise Bankers' Rounding FX registers initialized.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Banker's Rounding (Round half to even) implementation
  const roundHalfEven = (num: number, decimals: number = 4): number => {
    const m = Math.pow(10, decimals);
    const n = +(num * m).toFixed(8); // fix rounding representation errors
    const i = Math.floor(n), f = n - i;
    const e = 1e-8; // precision tolerance
    const r = (f > 0.5 - e && f < 0.5 + e)
      ? ((i % 2 === 0) ? i : i + 1)
      : Math.round(n);
    return r / m;
  };

  // Dynamic Rate Board Updates (Fluctuations)
  useEffect(() => {
    const interval = setInterval(() => {
      setFxRates(prev =>
        prev.map(rate => {
          const delta = (Math.random() - 0.5) * 0.005 * rate.midRate;
          return { ...rate, midRate: Number((rate.midRate + delta).toFixed(4)) };
        })
      );
    }, 4000);

    return () => clearInterval(interval);
  }, []);

  // Quote Expiration Countdown Timer
  useEffect(() => {
    if (activeQuote) {
      const interval = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((activeQuote.expires - Date.now()) / 1000));
        setQuoteTTL(remaining);
        if (remaining === 0) {
          setActiveQuote(null);
          addLog("FX Quote lock has expired. Re-generate quote to execute.", "warn");
        }
      }, 500);
      return () => clearInterval(interval);
    }
  }, [activeQuote]);

  // Request FX quote lock-in
  const handleRequestQuote = () => {
    if (convertFrom === convertTo) {
      addLog("Source asset and Target asset must be different currencies.", "warn");
      return;
    }

    const currentBal = convertWallet === "A" ? walletA[convertFrom] : walletB[convertFrom];
    if (currentBal < convertAmount) {
      addLog("Transaction aborted: Insufficient funds for exchange quote.", "warn");
      return;
    }

    // derive exchange rates
    let pairRate = 1.0;
    const direct = fxRates.find(r => r.from === convertFrom && r.to === convertTo);
    const inverse = fxRates.find(r => r.from === convertTo && r.to === convertFrom);

    if (direct) {
      pairRate = direct.midRate;
    } else if (inverse) {
      pairRate = 1 / inverse.midRate;
    } else {
      // derive via USD cross rate
      const usdToFrom = fxRates.find(r => r.from === "USD" && r.to === convertFrom)?.midRate ?? 1;
      const usdToTo = fxRates.find(r => r.from === "USD" && r.to === convertTo)?.midRate ?? 1;
      pairRate = usdToTo / usdToFrom;
    }

    const netRate = pairRate * (1 - feeSpread);
    const estTarget = convertAmount * netRate;

    const quote: LockedQuote = {
      from: convertFrom,
      to: convertTo,
      rate: Number(pairRate.toFixed(6)),
      feeRate: feeSpread,
      netRate: Number(netRate.toFixed(6)),
      sourceAmount: convertAmount,
      estimatedTarget: roundHalfEven(estTarget, 4),
      expires: Date.now() + 10000
    };

    setActiveQuote(quote);
    setQuoteTTL(10);
    addLog(`Locked conversion rate quote. Net Exchange Rate: ${quote.netRate.toFixed(6)} (spread fee: ${feeSpread * 100}%)`, "info");
  };

  // Convert funds on active quote
  const handleExecuteConvert = () => {
    if (!activeQuote) return;

    if (activeQuote.expires < Date.now()) {
      addLog("Quote lock has expired.", "warn");
      setActiveQuote(null);
      return;
    }

    const roundedDebit = roundHalfEven(activeQuote.sourceAmount, 4);
    const roundedCredit = roundHalfEven(activeQuote.estimatedTarget, 4);

    if (convertWallet === "A") {
      if (walletA[activeQuote.from] < roundedDebit) {
        addLog("Conversion failed: Insufficient funds in wallet A.", "warn");
        return;
      }
      setWalletA(prev => ({
        ...prev,
        [activeQuote.from]: roundHalfEven(prev[activeQuote.from] - roundedDebit, 4),
        [activeQuote.to]: roundHalfEven(prev[activeQuote.to] + roundedCredit, 4)
      }));
    } else {
      if (walletB[activeQuote.from] < roundedDebit) {
        addLog("Conversion failed: Insufficient funds in wallet B.", "warn");
        return;
      }
      setWalletB(prev => ({
        ...prev,
        [activeQuote.from]: roundHalfEven(prev[activeQuote.from] - roundedDebit, 4),
        [activeQuote.to]: roundHalfEven(prev[activeQuote.to] + roundedCredit, 4)
      }));
    }

    addLog(`Successfully converted ${roundedDebit.toFixed(4)} ${activeQuote.from} to ${roundedCredit.toFixed(4)} ${activeQuote.to} (Rounded Half-Even)`, "success");
    setActiveQuote(null);
  };

  // Cross currency transfer settlement
  const handleCrossTransfer = () => {
    if (walletA[transferFrom] < transferAmount) {
      addLog("Transfer failed: Insufficient USD/EUR balances in Wallet A.", "warn");
      return;
    }

    // Resolve rate
    let pairRate = 1.0;
    const direct = fxRates.find(r => r.from === transferFrom && r.to === transferTo);
    const inverse = fxRates.find(r => r.from === transferTo && r.to === transferFrom);

    if (direct) {
      pairRate = direct.midRate;
    } else if (inverse) {
      pairRate = 1 / inverse.midRate;
    }

    const netRate = pairRate * (1 - feeSpread);
    const creditAmt = transferAmount * netRate;

    const roundedDebit = roundHalfEven(transferAmount, 4);
    const roundedCredit = roundHalfEven(creditAmt, 4);

    // Atomic execution
    setWalletA(prev => ({ ...prev, [transferFrom]: roundHalfEven(prev[transferFrom] - roundedDebit, 4) }));
    setWalletB(prev => ({ ...prev, [transferTo]: roundHalfEven(prev[transferTo] + roundedCredit, 4) }));

    addLog(`Cross-Transfer Complete: Debited Alice ${roundedDebit.toFixed(4)} ${transferFrom} | Credited Bob ${roundedCredit.toFixed(4)} ${transferTo}.`, "success");
  };

  const handleReset = () => {
    setWalletA({ USD: 500.0000, EUR: 120.0000, GBP: 0.0000, JPY: 15000.0000 });
    setWalletB({ USD: 200.0000, EUR: 350.5000, GBP: 80.0000, JPY: 0.0000 });
    setActiveQuote(null);
    setLogs([{ time: "13:50:00", message: "Precise Bankers' Rounding FX registers initialized.", type: "info" }]);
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Precise Multi-Currency Wallet Visualizer
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Locked-in dynamic quotes, bankers' rounding (round-half-even) decimals, and automated markup fee spread calculators.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Balances</button>
      </div>

      {/* FX Conversion Rates Board */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: 0, fontWeight: 650 }}>📊 Live Exchange Conversion Rates Board</h3>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.75rem", color: "#94a3b8" }}>
            <span>Adjust Markup spread:</span>
            <input type="range" min="0.005" max="0.05" step="0.005" value={feeSpread} onChange={(e) => setFeeSpread(parseFloat(e.target.value))} style={{ accentColor: "#38bdf8" }} />
            <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{(feeSpread * 100).toFixed(1)}%</span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "12px" }}>
          {fxRates.map(rate => (
            <div key={rate.pair} style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.06)",
              padding: "10px",
              borderRadius: "8px",
              textAlign: "center"
            }}>
              <div style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{rate.pair}</div>
              <div style={{ fontSize: "1.1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{rate.midRate.toFixed(4)}</div>
              <div style={{ fontSize: "0.65rem", color: "#10b981", marginTop: "2px" }}>Net: {(rate.midRate * (1 - feeSpread)).toFixed(4)}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Panel Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Wallets Holdings */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Alice's Wallet */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>👤 Alice's Multi-Asset Holdings</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px" }}>
              {Object.entries(walletA).map(([cur, bal]) => (
                <div key={cur} style={{
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  padding: "12px",
                  borderRadius: "8px",
                  textAlign: "center"
                }}>
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{cur}</span>
                  <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{bal.toFixed(4)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Bob's Wallet */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>👤 Bob's Multi-Asset Holdings</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px" }}>
              {Object.entries(walletB).map(([cur, bal]) => (
                <div key={cur} style={{
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  padding: "12px",
                  borderRadius: "8px",
                  textAlign: "center"
                }}>
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{cur}</span>
                  <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{bal.toFixed(4)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Cross Currency Transfer Widget */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>💸 Execute Cross-Currency Transfer (Alice ──► Bob)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Debit asset:</label>
                <select value={transferFrom} onChange={(e) => setTransferFrom(e.target.value as keyof WalletBalances)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Credit Bob asset:</label>
                <select value={transferTo} onChange={(e) => setTransferTo(e.target.value as keyof WalletBalances)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {Object.keys(walletB).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Amt:</label>
                <input type="number" value={transferAmount} onChange={(e) => setTransferAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <button onClick={handleCrossTransfer} style={{
              width: "100%", background: "#38bdf8", border: "none", borderRadius: "8px", color: "#0f111a", padding: "10px", fontWeight: "bold", cursor: "pointer", marginTop: "14px"
            }}>Execute Cross-Currency Settlement</button>
          </div>

        </div>

        {/* Right Side: Quote Calculator & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* FX Converter Widget */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 16px 0", fontWeight: 650 }}>💱 Locked quote FX converter</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "0.85rem" }}>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Wallet Owner:</label>
                  <select value={convertWallet} onChange={(e) => setConvertWallet(e.target.value as "A" | "B")} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    <option value="A">Alice</option>
                    <option value="B">Bob</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Source Currency:</label>
                  <select value={convertFrom} onChange={(e) => setConvertFrom(e.target.value as keyof WalletBalances)} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Target Currency:</label>
                  <select value={convertTo} onChange={(e) => setConvertTo(e.target.value as keyof WalletBalances)} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Exchange Amt:</label>
                  <input type="number" value={convertAmount} onChange={(e) => setConvertAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }} />
                </div>
              </div>

              <button onClick={handleRequestQuote} style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "8px", color: "#fff", padding: "10px", cursor: "pointer", fontWeight: "bold"
              }}>Get Lock-in FX Rate Quote</button>

              {activeQuote && (
                <div style={{
                  background: "rgba(16, 185, 129, 0.05)",
                  border: "1px solid rgba(16, 185, 129, 0.2)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  marginTop: "8px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                    <span>Conversion quote active:</span>
                    <span style={{ color: "#10b981" }}>{quoteTTL}s remaining</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Gross Rate:</span>
                    <span>{activeQuote.rate.toFixed(4)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#ef4444" }}>
                    <span>Spread Fee ({(activeQuote.feeRate * 100).toFixed(1)}%):</span>
                    <span>-{(activeQuote.sourceAmount * activeQuote.rate * activeQuote.feeRate).toFixed(4)} {activeQuote.to}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "6px", marginTop: "2px" }}>
                    <span>Estimated Credit:</span>
                    <span style={{ color: "#10b981" }}>{activeQuote.estimatedTarget.toFixed(4)} {activeQuote.to}</span>
                  </div>
                  <button onClick={handleExecuteConvert} style={{
                    width: "100%", background: "#10b981", border: "none", borderRadius: "6px", color: "#0f111a", padding: "8px", fontWeight: "bold", cursor: "pointer", marginTop: "8px"
                  }}>Confirm &amp; Convert Funds</button>
                </div>
              )}

            </div>
          </div>

          {/* Terminal Console Logs */}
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
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 FX Platform Daemon Logs</span>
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
