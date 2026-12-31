"use client";

import { useMemo, useState } from "react";

// Stateful React Simulator Types
interface SimDocument {
  id: string;
  title: string;
  content: string;
  pageRank: number; // 0 to 1
  ctr: number; // 0 to 0.5
  recency: number; // 0 to 1
  relevance: number; // 0 to 3
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  const [documents, setDocuments] = useState<SimDocument[]>([
    { id: "doc-1", title: "Introduction to Machine Learning", content: "Machine learning algorithms learn patterns from training data features.", pageRank: 0.95, ctr: 0.35, recency: 0.60, relevance: 3 },
    { id: "doc-2", title: "Deep Neural Networks Explained", content: "Deep neural networks are layers of machine learning nodes.", pageRank: 0.85, ctr: 0.22, recency: 0.90, relevance: 2 },
    { id: "doc-3", title: "PageRank and Web Search Indexing", content: "Search ranking utilizes pagerank vectors alongside classic bm25 matching indexes.", pageRank: 0.90, ctr: 0.15, recency: 0.40, relevance: 1 },
    { id: "doc-4", title: "Learning to Rank LLD blueprint", content: "Designing a learning to rank search query LLD model with feature weights.", pageRank: 0.70, ctr: 0.28, recency: 0.85, relevance: 3 },
    { id: "doc-5", title: "Delicious Pancake Recipe", content: "Learn to bake delicious pancakes with maple syrup and fresh blueberries.", pageRank: 0.50, ctr: 0.05, recency: 0.30, relevance: 0 }
  ]);

  const [query, setQuery] = useState("learning rank LLD");

  // Model weights state
  const [wBm25, setWBm25] = useState(0.4);
  const [wPageRank, setWPageRank] = useState(0.2);
  const [wCtr, setWColCtr] = useState(0.3);
  const [wRecency, setWRecency] = useState(0.1);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Two-stage Search Ranker active.", type: "info" },
    { time: "13:50:02", message: "BM25 extractor online. Ideal Doc average length set to 15.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // BM25 Extractor algorithm
  const computeBm25 = (queryText: string, docText: string) => {
    // Corpus idf: count how many documents in the list contain each query term
    const containsTerm = (text: string, qTerm: string) =>
      text.toLowerCase().split(/\s+/).some(t => t.length > 0 && (t.includes(qTerm) || qTerm.includes(t)));
    const qTerms = queryText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
    const dTerms = docText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
    const docLen = dTerms.length;
    const avgLen = 15.0;
    const k1 = 1.2;
    const b = 0.75;

    let score = 0.0;
    qTerms.forEach(qTerm => {
      const tf = dTerms.filter(t => t.includes(qTerm) || qTerm.includes(t)).length;
      if (tf > 0) {
        const df = documents.filter(d => containsTerm(d.content, qTerm)).length;
        const idf = Math.log(1.0 + (documents.length - df + 0.5) / (df + 0.5));
        const tfFactor = (tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * (docLen / avgLen)));
        score += idf * tfFactor;
      }
    });

    return Number(score.toFixed(3));
  };

  // Calculate final model scores
  const scoredDocuments = useMemo(() => {
    return documents.map(doc => {
      const bm25 = computeBm25(query, doc.content);
      const score = (bm25 * wBm25) + (doc.pageRank * wPageRank) + (doc.ctr * wCtr) + (doc.recency * wRecency);
      return {
        ...doc,
        bm25,
        finalScore: Number(score.toFixed(3))
      };
    }).sort((a, b) => b.finalScore - a.finalScore);
  }, [documents, query, wBm25, wPageRank, wCtr, wRecency]);

  // NDCG Calculation for the active ranked list (Top 5)
  const ndcgValue = useMemo(() => {
    const limit = Math.min(scoredDocuments.length, 5);
    if (limit === 0) return 0;

    // 1. Compute DCG
    let dcg = 0;
    for (let i = 0; i < limit; i++) {
      const rel = scoredDocuments[i].relevance;
      dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
    }

    // 2. Compute Ideal DCG (IDCG)
    const ideal = [...scoredDocuments].map(d => d.relevance).sort((a, b) => b - a);
    let idcg = 0;
    for (let i = 0; i < limit; i++) {
      idcg += (Math.pow(2, ideal[i]) - 1) / Math.log2(i + 2);
    }

    return idcg === 0 ? 0 : Number((dcg / idcg).toFixed(4));
  }, [scoredDocuments]);

  const handleUpdateRelevance = (docId: string, rel: number) => {
    setDocuments(prev => prev.map(d => {
      if (d.id === docId) {
        addLog(`Updated human relevance label for '${d.id}' to: ${rel}`, "info");
        return { ...d, relevance: rel };
      }
      return d;
    }));
  };

  const handleWeightPreset = (preset: "classic" | "pagerank" | "fresh") => {
    if (preset === "classic") {
      setWBm25(0.7); setWPageRank(0.1); setWColCtr(0.1); setWRecency(0.1);
      addLog("Preset Applied: Classic BM25 Dominant weighting model.", "success");
    } else if (preset === "pagerank") {
      setWBm25(0.2); setWPageRank(0.6); setWColCtr(0.1); setWRecency(0.1);
      addLog("Preset Applied: High Authority PageRank Focused weighting model.", "success");
    } else {
      setWBm25(0.2); setWPageRank(0.1); setWColCtr(0.1); setWRecency(0.6);
      addLog("Preset Applied: Real-time High Recency weighting model.", "success");
    }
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a5b4fc" }}>❖</span> Learning-to-Rank Search Evaluator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Dynamic BM25 query parsing, click-through rate ratios, and real-time NDCG validation.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={() => handleWeightPreset("classic")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>BM25 Focused</button>
          <button onClick={() => handleWeightPreset("pagerank")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>Authority Dominant</button>
          <button onClick={() => handleWeightPreset("fresh")} style={{
            background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", cursor: "pointer"
          }}>Recency Focused</button>
        </div>
      </div>

      {/* Query Search Bar */}
      <div style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <label style={{ fontSize: "0.85rem", color: "#a5b4fc", fontWeight: "bold" }}>🔍 Query String:</label>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              flex: 1, background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px 12px", borderRadius: "8px", fontSize: "0.85rem"
            }}
          />
        </div>
      </div>

      {/* Main Grid: Weights adjuster, Scores list & Evaluator NDCG */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: "24px" }}>

        {/* Left column: Feature adjusters & NDCG gauge */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Model Weights editor */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 4px 0", fontWeight: 650 }}>⚙️ Scoring Weights Vector</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>BM25 Similarity Weight:</span>
                <strong style={{ color: "#34d399" }}>{wBm25.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wBm25} onChange={(e) => setWBm25(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>PageRank Weight:</span>
                <strong style={{ color: "#34d399" }}>{wPageRank.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wPageRank} onChange={(e) => setWPageRank(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>CTR (Click-Through) Weight:</span>
                <strong style={{ color: "#34d399" }}>{wCtr.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wCtr} onChange={(e) => setWColCtr(parseFloat(e.target.value))} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem" }}>
                <span>Recency Weight:</span>
                <strong style={{ color: "#34d399" }}>{wRecency.toFixed(2)}</strong>
              </div>
              <input type="range" min={0} max={1} step={0.05} value={wRecency} onChange={(e) => setWRecency(parseFloat(e.target.value))} />
            </div>
          </div>

          {/* NDCG Gauge card */}
          <div style={{
            background: "rgba(99, 102, 241, 0.04)",
            border: "1px solid rgba(99, 102, 241, 0.2)",
            borderRadius: "12px",
            padding: "16px",
            textAlign: "center"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#a5b4fc", margin: "0 0 10px 0", fontWeight: 650 }}>🏆 Model Quality: NDCG@5 Evaluator</h3>
            <div style={{ fontSize: "2.2rem", fontWeight: "bold", color: "#fff" }}>
              {ndcgValue.toFixed(4)}
            </div>
            <div style={{ height: "6px", background: "rgba(255,255,255,0.08)", borderRadius: "3px", marginTop: "12px", overflow: "hidden" }}>
              <div style={{ width: `${ndcgValue * 100}%`, height: "100%", background: "#6366f1", transition: "width 0.3s ease" }}></div>
            </div>
            <p style={{ margin: "8px 0 0 0", fontSize: "0.7rem", color: "#64748b" }}>
              Normalized Discounted Cumulative Gain assesses how closely the model's scores match human relevance judgements.
            </p>
          </div>

        </div>

        {/* Right column: Ranked output list & relevance tags */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.9rem", color: "#fff", margin: "0 0 12px 0", fontWeight: 650 }}>📊 Scored &amp; Ranked Doc Results</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "350px", overflowY: "auto" }}>
              {scoredDocuments.map((doc, idx) => {
                const rank = idx + 1;
                return (
                  <div
                    key={doc.id}
                    style={{
                      background: "rgba(0,0,0,0.15)",
                      border: "1px solid rgba(255,255,255,0.04)",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1, marginRight: "12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#fff" }}>
                          #{rank} - {doc.title}
                        </span>
                        <span style={{
                          background: "rgba(99,102,241,0.15)", color: "#a5b4fc", fontSize: "0.65rem", padding: "2px 6px", borderRadius: "4px", fontWeight: "bold"
                        }}>
                          Score: {doc.finalScore}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: "0.75rem", color: "#94a3b8" }}>
                        {doc.content.substring(0, 80)}...
                      </p>

                      {/* Metric vector inline badges */}
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>BM25: {doc.bm25}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>PageRank: {doc.pageRank}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>CTR: {doc.ctr}</span>
                        <span style={{ fontSize: "0.6rem", color: "#64748b" }}>Recency: {doc.recency}</span>
                      </div>
                    </div>

                    {/* Relevance judge selector */}
                    <div style={{ width: "95px", display: "flex", flexDirection: "column", gap: "4px" }}>
                      <span style={{ fontSize: "0.65rem", color: "#64748b", textAlign: "right" }}>Relevance Label:</span>
                      <select
                        value={doc.relevance}
                        onChange={(e) => handleUpdateRelevance(doc.id, parseInt(e.target.value) || 0)}
                        style={{
                          background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "4px", borderRadius: "6px", fontSize: "0.7rem"
                        }}
                      >
                        <option value={3}>Perfect (3)</option>
                        <option value={2}>Excellent (2)</option>
                        <option value={1}>Relevant (1)</option>
                        <option value={0}>Irrelevant (0)</option>
                      </select>
                    </div>

                  </div>
                );
              })}
            </div>
          </div>

          {/* Terminal Console Logs */}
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
              <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: "bold", textTransform: "uppercase" }}>NDCG &amp; Vector Auditing Logs</span>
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
                <div key={i} style={{ color: log.type === "success" ? "#34d399" : log.type === "warn" ? "#f87171" : "#94a3b8" }}>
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
