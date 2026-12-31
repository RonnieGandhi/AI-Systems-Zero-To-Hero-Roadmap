"use client";

import React, { useMemo, useState } from "react";

// Stateful React Simulator
interface SimEmail {
  id: string;
  subject: string;
  body: string;
  sender: string;
  threadId: string;
  timestamp: string;
  hasAttachment: boolean;
}

interface IndexEntry {
  token: string;
  postings: { docId: string; tf: number; positions: number[]; inSubject: boolean }[];
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

export default function Simulator() {
  const [emails, setEmails] = useState<SimEmail[]>([
    {
      id: "E1",
      subject: "Project roadmap planning meeting tomorrow",
      body: "Let us discuss key search rankings and atomic index updates.",
      sender: "alice@company.com",
      threadId: "thread_1",
      timestamp: "10:30 AM",
      hasAttachment: false
    },
    {
      id: "E2",
      subject: "Re: Project roadmap planning meeting tomorrow",
      body: "Sounds great! I will attach the index draft file for review.",
      sender: "bob@company.com",
      threadId: "thread_1",
      timestamp: "10:45 AM",
      hasAttachment: true
    },
    {
      id: "E3",
      subject: "Index server memory crash incident report",
      body: "The inverted index servers encountered an out of memory exception under heavy query traffic.",
      sender: "devops@company.com",
      threadId: "thread_2",
      timestamp: "11:15 AM",
      hasAttachment: false
    },
    {
      id: "E4",
      subject: "Weekly engineering sync discussion",
      body: "We will align on full-text messaging indexes and attachment sizes.",
      sender: "manager@company.com",
      threadId: "thread_3",
      timestamp: "11:30 AM",
      hasAttachment: true
    }
  ]);

  const [searchQuery, setSearchQuery] = useState<string>("index");
  const [senderFilter, setSenderFilter] = useState<string>("All");
  const [attachmentFilter, setAttachmentFilter] = useState<"All" | "Yes" | "No">("All");
  const [groupByThread, setGroupByThread] = useState<boolean>(false);
  const [showIndexTab, setShowIndexTab] = useState<boolean>(false);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Search Index Engine active. 4 documents registered.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  const stopwords = new Set(["the", "a", "an", "and", "is", "to", "in", "of", "for", "with", "us", "on", "as", "at"]);

  // Calculate Inverted Index Dynamically
  const invertedIndex = useMemo(() => {
    const map = new Map<string, { docId: string; tf: number; positions: number[]; inSubject: boolean }[]>();

    emails.forEach(doc => {
      const tokenize = (txt: string) => txt.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w && !stopwords.has(w));

      const sToks = tokenize(doc.subject);
      sToks.forEach((tok, pos) => {
        if (!map.has(tok)) map.set(tok, []);
        const list = map.get(tok)!;
        const entry = list.find(p => p.docId === doc.id);
        if (entry) {
          entry.tf++;
          entry.positions.push(pos);
          entry.inSubject = true;
        } else {
          list.push({ docId: doc.id, tf: 1, positions: [pos], inSubject: true });
        }
      });

      const bToks = tokenize(doc.body);
      bToks.forEach((tok, pos) => {
        if (!map.has(tok)) map.set(tok, []);
        const list = map.get(tok)!;
        const entry = list.find(p => p.docId === doc.id);
        if (entry) {
          entry.tf++;
          entry.positions.push(pos);
        } else {
          list.push({ docId: doc.id, tf: 1, positions: [pos], inSubject: false });
        }
      });
    });

    const entries: IndexEntry[] = [];
    map.forEach((postings, token) => {
      entries.push({ token, postings });
    });
    return entries.sort((a, b) => a.token.localeCompare(b.token));
  }, [emails]);

  // Execute Dynamic TF-IDF search
  const searchResults = useMemo(() => {
    const terms = searchQuery.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(w => w && !stopwords.has(w));
    if (terms.length === 0) return [];

    const scores = new Map<string, { totalScore: number; hits: string[] }>();

    terms.forEach(term => {
      const idxEntry = invertedIndex.find(e => e.token === term);
      if (!idxEntry) return;

      const df = idxEntry.postings.length;
      const idf = Math.log(1 + emails.length / (1 + df));

      idxEntry.postings.forEach(p => {
        const fieldBoost = p.inSubject ? 3.0 : 1.0;
        const score = p.tf * idf * fieldBoost;

        if (!scores.has(p.docId)) {
          scores.set(p.docId, { totalScore: 0, hits: [] });
        }
        const state = scores.get(p.docId)!;
        state.totalScore += score;
        state.hits.push(term);
      });
    });

    let resultsList = Array.from(scores.entries()).map(([docId, state]) => {
      const doc = emails.find(e => e.id === docId)!;
      return {
        doc,
        score: Number(state.totalScore.toFixed(3)),
        matchedWords: state.hits
      };
    });

    // Apply filters
    resultsList = resultsList.filter(item => {
      if (senderFilter !== "All" && item.doc.sender !== senderFilter) return false;
      if (attachmentFilter === "Yes" && !item.doc.hasAttachment) return false;
      if (attachmentFilter === "No" && item.doc.hasAttachment) return false;
      return true;
    });

    // Sort by descending scores
    resultsList.sort((a, b) => b.score - a.score);

    // Fold groups if grouping active
    if (groupByThread) {
      const groupedMap = new Map<string, typeof resultsList>();
      resultsList.forEach(item => {
        if (!groupedMap.has(item.doc.threadId)) {
          groupedMap.set(item.doc.threadId, []);
        }
        groupedMap.get(item.doc.threadId)!.push(item);
      });

      // Pick representative high scorer per thread
      const collapsed: typeof resultsList = [];
      groupedMap.forEach((items) => {
        // Sort within thread
        items.sort((a, b) => b.score - a.score);
        collapsed.push(items[0]); // highest scorer representing thread
      });

      collapsed.sort((a, b) => b.score - a.score);
      return collapsed;
    }

    return resultsList;
  }, [emails, searchQuery, senderFilter, attachmentFilter, groupByThread, invertedIndex]);

  // Handle addition of a mock email to expand index size
  const [newSubject, setNewSubject] = useState<string>("");
  const [newBody, setNewBody] = useState<string>("");
  const [newSender, setNewSender] = useState<string>("guest@company.com");
  const [newHasAttach, setNewHasAttach] = useState<boolean>(false);

  const handleIngestEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject || !newBody) return;

    const docId = `E${emails.length + 1}`;
    const newDoc: SimEmail = {
      id: docId,
      subject: newSubject,
      body: newBody,
      sender: newSender,
      threadId: `thread_${Math.floor(10 + Math.random() * 80)}`,
      timestamp: "Just now",
      hasAttachment: newHasAttach
    };

    setEmails(prev => [...prev, newDoc]);
    addLog(`Ingested and indexed ${docId} atomically. Subject: "${newSubject}"`, "success");
    setNewSubject("");
    setNewBody("");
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

      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Full-Text Email Search Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Inverted index mappings, TF-IDF calculation audits, subject-level boosts, and thread collapses.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            onClick={() => setShowIndexTab(!showIndexTab)}
            style={{
              background: showIndexTab ? "rgba(56, 189, 248, 0.15)" : "rgba(255,255,255,0.06)",
              border: `1px solid ${showIndexTab ? "#38bdf8" : "rgba(255,255,255,0.1)"}`,
              color: showIndexTab ? "#38bdf8" : "#fff",
              padding: "8px 16px",
              borderRadius: "8px",
              fontSize: "0.8rem",
              cursor: "pointer",
              fontWeight: "bold"
            }}
          >
            {showIndexTab ? "Hide Inverted Index" : "Show Inverted Index"}
          </button>
          <button onClick={() => {
            setEmails([
              { id: "E1", subject: "Project roadmap planning meeting tomorrow", body: "Let us discuss key search rankings and atomic index updates.", sender: "alice@company.com", threadId: "thread_1", timestamp: "10:30 AM", hasAttachment: false },
              { id: "E2", subject: "Re: Project roadmap planning meeting tomorrow", body: "Sounds great! I will attach the index draft file for review.", sender: "bob@company.com", threadId: "thread_1", timestamp: "10:45 AM", hasAttachment: true },
              { id: "E3", subject: "Index server memory crash incident report", body: "The inverted index servers encountered an out of memory exception under heavy query traffic.", sender: "devops@company.com", threadId: "thread_2", timestamp: "11:15 AM", hasAttachment: false },
              { id: "E4", subject: "Weekly engineering sync discussion", body: "We will align on full-text messaging indexes and attachment sizes.", sender: "manager@company.com", threadId: "thread_3", timestamp: "11:30 AM", hasAttachment: true }
            ]);
            setSearchQuery("index");
            setLogs([{ time: "13:50:00", message: "Search Index Engine active. 4 documents registered.", type: "info" }]);
          }} style={{
            background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
          }}>🔄 Reset Corpus</button>
        </div>
      </div>

      {/* Inverted Index Mapping Board Overlay */}
      {showIndexTab && (
        <div style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(255,255,255,0.06)",
          borderRadius: "12px",
          padding: "16px"
        }}>
          <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>🗃️ Active Inverted Index Posting Lists</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px", maxHeight: "200px", overflowY: "auto" }}>
            {invertedIndex.map(entry => (
              <div key={entry.token} style={{
                background: "rgba(0,0,0,0.3)",
                border: "1px solid rgba(255,255,255,0.04)",
                padding: "8px 10px",
                borderRadius: "6px",
                fontSize: "0.75rem"
              }}>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{entry.token}</span>
                <div style={{ color: "#64748b", marginTop: "4px" }}>
                  Postings: {entry.postings.map(p => `${p.docId}(tf:${p.tf}${p.inSubject ? ",subj" : ""})`).join(", ")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Control Configuration Bar */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1.5fr 1fr 1fr 1fr",
        gap: "12px",
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px",
        alignItems: "flex-end"
      }}>
        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Full-Text Keyword Search:</label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Type search terms (e.g. index, meeting)..."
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

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Sender Filter:</label>
          <select value={senderFilter} onChange={(e) => setSenderFilter(e.target.value)} style={{
            width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
          }}>
            <option value="All">All Senders</option>
            <option value="alice@company.com">alice@company.com</option>
            <option value="bob@company.com">bob@company.com</option>
            <option value="devops@company.com">devops@company.com</option>
            <option value="manager@company.com">manager@company.com</option>
          </select>
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Attachment Status:</label>
          <select value={attachmentFilter} onChange={(e) => setAttachmentFilter(e.target.value as "All" | "Yes" | "No")} style={{
            width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
          }}>
            <option value="All">All Messages</option>
            <option value="Yes">With Attachments</option>
            <option value="No">No Attachments</option>
          </select>
        </div>

        <div style={{ paddingBottom: "10px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.8rem", cursor: "pointer", color: "#94a3b8" }}>
            <input
              type="checkbox"
              checked={groupByThread}
              onChange={(e) => setGroupByThread(e.target.checked)}
              style={{ accentColor: "#38bdf8" }}
            />
            Collapse &amp; Group by Thread
          </label>
        </div>
      </div>

      {/* Lower Main Panels */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Search Results Board */}
        <div>
          <h3 style={{ fontSize: "1rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>💬 Search Results ({searchResults.length})</h3>

          {searchResults.length === 0 ? (
            <div style={{
              background: "rgba(255,255,255,0.01)",
              border: "1px solid rgba(255,255,255,0.06)",
              borderRadius: "12px",
              padding: "40px 20px",
              textAlign: "center",
              color: "#64748b"
            }}>
              No matching emails found for current terms/filters.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {searchResults.map(item => (
                <div key={item.doc.id} style={{
                  background: "rgba(255,255,255,0.02)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "12px",
                  padding: "16px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.9rem" }}>{item.doc.sender}</span>
                        {item.doc.hasAttachment && (
                          <span style={{
                            background: "rgba(56, 189, 248, 0.12)", color: "#38bdf8", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>📎 Attachment</span>
                        )}
                        <span style={{
                          background: "rgba(255, 255, 255, 0.04)", color: "#64748b", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem"
                        }}>{item.doc.threadId}</span>
                      </div>
                      <h4 style={{ margin: "6px 0", fontSize: "0.95rem", color: "#fff" }}>
                        {item.doc.subject}
                      </h4>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <span style={{
                        background: "rgba(16, 185, 129, 0.12)", color: "#10b981", fontSize: "0.8rem", fontWeight: "bold", padding: "2px 8px", borderRadius: "4px"
                      }}>Score: {item.score}</span>
                      <div style={{ fontSize: "0.7rem", color: "#64748b", marginTop: "4px" }}>{item.doc.timestamp}</div>
                    </div>
                  </div>

                  <p style={{ margin: "8px 0 0 0", fontSize: "0.85rem", color: "#94a3b8", lineHeight: "1.4" }}>
                    {item.doc.body}
                  </p>

                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                    {item.matchedWords.map((word, wIdx) => (
                      <span key={wIdx} style={{
                        fontSize: "0.65rem", background: "rgba(56, 189, 248, 0.15)", color: "#38bdf8", padding: "2px 6px", borderRadius: "4px"
                      }}>matched: "{word}"</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Side: Ingestion & Terminal Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Email Ingest Form */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 16px 0", fontWeight: 650 }}>➕ Index New Email Document</h3>
            <form onSubmit={handleIngestEmail} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Subject Line:</label>
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="e.g. Memory profiling leak session..."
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

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Body Text:</label>
                <textarea
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="e.g. Please run a heap dump memory profiling check on the query threadpool."
                  rows={3}
                  style={{
                    width: "100%",
                    background: "rgba(0,0,0,0.5)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    padding: "8px",
                    borderRadius: "6px",
                    outline: "none",
                    resize: "none"
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "10px", alignItems: "center" }}>
                <div>
                  <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "4px" }}>Sender:</label>
                  <input
                    type="text"
                    value={newSender}
                    onChange={(e) => setNewSender(e.target.value)}
                    style={{
                      width: "100%",
                      background: "rgba(0,0,0,0.5)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      color: "#fff",
                      padding: "8px",
                      borderRadius: "6px"
                    }}
                  />
                </div>

                <div style={{ paddingTop: "14px" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.75rem", cursor: "pointer", color: "#94a3b8" }}>
                    <input
                      type="checkbox"
                      checked={newHasAttach}
                      onChange={(e) => setNewHasAttach(e.target.checked)}
                      style={{ accentColor: "#38bdf8" }}
                    />
                    Has Attachment
                  </label>
                </div>
              </div>

              <button type="submit" style={{
                background: "#38bdf8", border: "none", borderRadius: "8px", color: "#0f111a", padding: "10px", fontWeight: "bold", cursor: "pointer", marginTop: "8px"
              }}>Ingest &amp; Index Document</button>

            </form>
          </div>

          {/* Console terminal */}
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
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Search Daemon Engine Logs</span>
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
