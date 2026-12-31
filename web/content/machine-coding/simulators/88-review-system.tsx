"use client";

import React, { useState } from "react";

// Stateful React Simulator
interface SimReview {
  reviewId: string;
  userId: string;
  rating: number;
  reviewText: string;
  isVerified: boolean;
  status: "ACTIVE" | "FLAGGED_SPAM";
  upvotes: number;
  downvotes: number;
  timestamp: string;
}

export default function Simulator() {
  const [reviews, setReviews] = useState<SimReview[]>([
    {
      reviewId: "R1",
      userId: "alice_dev",
      rating: 5,
      reviewText: "Absolutely outstanding quality. Easily worth the price. The lens tint is beautiful and keeps out glare during long flights.",
      isVerified: true,
      status: "ACTIVE",
      upvotes: 8,
      downvotes: 1,
      timestamp: "10 mins ago"
    },
    {
      reviewId: "R2",
      userId: "bot_spammer_99",
      rating: 1,
      reviewText: "bad product bad bad bad. fake fake fake fake!!!",
      isVerified: false,
      status: "ACTIVE",
      upvotes: 0,
      downvotes: 4,
      timestamp: "5 mins ago"
    },
    {
      reviewId: "R3",
      userId: "dan_commerce",
      rating: 4,
      reviewText: "Very solid construction. A bit tight on the ears but overall great aviators.",
      isVerified: true,
      status: "ACTIVE",
      upvotes: 3,
      downvotes: 0,
      timestamp: "2 mins ago"
    }
  ]);

  const [inputUser, setInputUser] = useState("");
  const [inputRating, setInputRating] = useState(5);
  const [inputText, setInputText] = useState("");
  const [inputVerified, setInputVerified] = useState(true);
  const [showSpam, setShowSpam] = useState(true);
  const [spamAlert, setSpamAlert] = useState<string | null>(null);

  // Time stamp helpers for spam velocity simulation
  const [lastSubmitTime, setLastSubmitTime] = useState(0);

  const activeReviews = reviews.filter(r => r.status === "ACTIVE");

  // Calculate Simple and Weighted aggregates
  const calculateAggregates = () => {
    let sumVerified = 0;
    let countVerified = 0;
    let sumUnverified = 0;
    let countUnverified = 0;

    activeReviews.forEach(r => {
      if (r.isVerified) {
        sumVerified += r.rating;
        countVerified++;
      } else {
        sumUnverified += r.rating;
        countUnverified++;
      }
    });

    const totalCount = countVerified + countUnverified;
    if (totalCount === 0) return { weighted: 0, simple: 0, count: 0 };

    const weightedAvg = ((1.5 * sumVerified) + sumUnverified) / ((1.5 * countVerified) + countUnverified);
    const simpleAvg = (sumVerified + sumUnverified) / totalCount;

    return {
      weighted: Number(weightedAvg.toFixed(2)),
      simple: Number(simpleAvg.toFixed(2)),
      count: totalCount
    };
  };

  const aggregates = calculateAggregates();

  const handleVote = (id: string, direction: "UP" | "DOWN") => {
    setReviews(prev =>
      prev.map(r => {
        if (r.reviewId === id) {
          return {
            ...r,
            upvotes: direction === "UP" ? r.upvotes + 1 : r.upvotes,
            downvotes: direction === "DOWN" ? r.downvotes + 1 : r.downvotes
          };
        }
        return r;
      })
    );
  };

  const checkTextOverlap = (text: string) => {
    const cleanText = text.toLowerCase().trim();
    return reviews.some(
      r => r.userId === inputUser && r.reviewText.toLowerCase().trim() === cleanText
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSpamAlert(null);

    if (!inputUser || !inputText) {
      setSpamAlert("⚠️ Please supply both a Username and Review Text.");
      return;
    }

    const now = Date.now();
    // 1. Velocity abuse filter simulation (5 seconds cooldown)
    if (now - lastSubmitTime < 5000) {
      setSpamAlert("🚨 VelocityAbuseFilter: Review submission rate exceeded! Cooldown active.");

      const newReview: SimReview = {
        reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
        userId: inputUser,
        rating: inputRating,
        reviewText: inputText,
        isVerified: inputVerified,
        status: "FLAGGED_SPAM",
        upvotes: 0,
        downvotes: 0,
        timestamp: "Just now"
      };
      setReviews(prev => [newReview, ...prev]);
      return;
    }

    // 2. Content duplication check
    if (checkTextOverlap(inputText)) {
      setSpamAlert("🚨 ContentDuplicationFilter: Duplicative review text detected for this user!");

      const newReview: SimReview = {
        reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
        userId: inputUser,
        rating: inputRating,
        reviewText: inputText,
        isVerified: inputVerified,
        status: "FLAGGED_SPAM",
        upvotes: 0,
        downvotes: 0,
        timestamp: "Just now"
      };
      setReviews(prev => [newReview, ...prev]);
      return;
    }

    // Passed spam checks
    setLastSubmitTime(now);
    const newReview: SimReview = {
      reviewId: Math.random().toString(36).substring(2, 6).toUpperCase(),
      userId: inputUser,
      rating: inputRating,
      reviewText: inputText,
      isVerified: inputVerified,
      status: "ACTIVE",
      upvotes: 0,
      downvotes: 0,
      timestamp: "Just now"
    };

    setReviews(prev => [newReview, ...prev]);
    setInputText("");
  };

  const handleReset = () => {
    setReviews([
      {
        reviewId: "R1",
        userId: "alice_dev",
        rating: 5,
        reviewText: "Absolutely outstanding quality. Easily worth the price. The lens tint is beautiful and keeps out glare during long flights.",
        isVerified: true,
        status: "ACTIVE",
        upvotes: 8,
        downvotes: 1,
        timestamp: "10 mins ago"
      },
      {
        reviewId: "R2",
        userId: "bot_spammer_99",
        rating: 1,
        reviewText: "bad product bad bad bad. fake fake fake fake!!!",
        isVerified: false,
        status: "ACTIVE",
        upvotes: 0,
        downvotes: 4,
        timestamp: "5 mins ago"
      },
      {
        reviewId: "R3",
        userId: "dan_commerce",
        rating: 4,
        reviewText: "Very solid construction. A bit tight on the ears but overall great aviators.",
        isVerified: true,
        status: "ACTIVE",
        upvotes: 3,
        downvotes: 0,
        timestamp: "2 mins ago"
      }
    ]);
    setInputUser("");
    setInputText("");
    setSpamAlert(null);
  };

  // Sort reviews: active, helpful score, recency
  const sortedReviews = [...reviews].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "ACTIVE" ? -1 : 1;
    }
    const scoreA = a.upvotes + a.downvotes === 0 ? 0 : a.upvotes / (a.upvotes + a.downvotes);
    const scoreB = b.upvotes + b.downvotes === 0 ? 0 : b.upvotes / (b.upvotes + b.downvotes);
    return scoreB - scoreA;
  });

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
            <span style={{ color: "#38bdf8" }}>❖</span> Product Review and Spam Shield Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Weighted star calculators, velocity limit triggers, duplicate text checkers, and helpfulness voting arrays.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 14px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Reviews</button>
      </div>

      {/* Spam alert */}
      {spamAlert && (
        <div style={{
          background: "rgba(239, 68, 68, 0.15)",
          border: "1px solid rgba(239, 68, 68, 0.3)",
          color: "#fca5a5",
          padding: "12px 16px",
          borderRadius: "8px",
          fontSize: "0.9rem",
          fontWeight: "bold",
          marginBottom: "20px"
        }}>
          {spamAlert}
        </div>
      )}

      {/* Breakout metrics panel */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1.2fr 1fr",
        gap: "24px",
        marginBottom: "24px"
      }}>

        {/* Rating Breakdown */}
        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "12px",
          padding: "20px",
          display: "flex",
          justifyContent: "space-around",
          alignItems: "center"
        }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Weighted Aggregate Rating</div>
            <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#38bdf8", margin: "6px 0" }}>{aggregates.weighted} <span style={{ fontSize: "1.2rem", color: "#eab308" }}>★</span></div>
            <span style={{ fontSize: "0.7rem", color: "#64748b" }}>(1.5x weight to Verified Buyers)</span>
          </div>

          <div style={{ width: "1px", height: "80px", background: "rgba(255,255,255,0.1)" }}></div>

          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: "0.8rem", color: "#94a3b8" }}>Traditional Simple Average</div>
            <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#94a3b8", margin: "6px 0" }}>{aggregates.simple} <span style={{ fontSize: "1.2rem", color: "#64748b" }}>★</span></div>
            <span style={{ fontSize: "0.7rem", color: "#64748b" }}>(Standard average rating)</span>
          </div>
        </div>

        {/* Product Card Spotlight */}
        <div style={{
          background: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "12px",
          padding: "20px",
          display: "flex",
          gap: "16px",
          alignItems: "center"
        }}>
          <div style={{
            width: "70px", height: "70px", borderRadius: "10px", background: "linear-gradient(135deg, #3b82f6, #8b5cf6)",
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: "2rem"
          }}>🕶️</div>
          <div>
            <h4 style={{ margin: 0, fontSize: "1rem", color: "#fff" }}>SpaceX Aviator Shades</h4>
            <p style={{ margin: "4px 0 0 0", fontSize: "0.8rem", color: "#64748b" }}>Specs: Anti-glare coating, carbon frame.</p>
            <span style={{ fontSize: "0.75rem", color: "#10b981", fontWeight: "bold" }}>In Stock | Delivered orders active for purchase check</span>
          </div>
        </div>

      </div>

      {/* Main content grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "24px" }}>

        {/* Left Side: Reviews List */}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: 0 }}>💬 Customer Reviews ({aggregates.count})</h3>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Show Flagged Spam</span>
              <input type="checkbox" checked={showSpam} onChange={() => setShowSpam(!showSpam)} style={{ accentColor: "#38bdf8", cursor: "pointer" }} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {sortedReviews.map(r => {
              if (r.status === "FLAGGED_SPAM" && !showSpam) return null;
              const isSpam = r.status === "FLAGGED_SPAM";

              return (
                <div key={r.reviewId} style={{
                  background: isSpam ? "rgba(239, 68, 68, 0.05)" : "rgba(255,255,255,0.02)",
                  border: isSpam ? "1px solid rgba(239, 68, 68, 0.2)" : "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "12px",
                  padding: "16px",
                  opacity: isSpam ? 0.65 : 1,
                  transition: "all 0.3s"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.9rem" }}>{r.userId}</span>
                        {r.isVerified && (
                          <span style={{
                            background: "rgba(16, 185, 129, 0.12)", color: "#34d399", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>✓ Verified Purchase</span>
                        )}
                        {isSpam && (
                          <span style={{
                            background: "rgba(239, 68, 68, 0.12)", color: "#ef4444", padding: "2px 6px", borderRadius: "4px", fontSize: "0.65rem", fontWeight: "bold"
                          }}>🚨 FLAGGED SPAM</span>
                        )}
                      </div>
                      <div style={{ marginTop: "4px", color: "#fbbf24", fontSize: "0.8rem" }}>
                        {"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}
                      </div>
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>{r.timestamp}</span>
                  </div>

                  <p style={{ margin: "8px 0", fontSize: "0.85rem", color: "#d1d5db" }}>{r.reviewText}</p>

                  <div style={{ display: "flex", gap: "10px", alignItems: "center", marginTop: "12px" }}>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Was this helpful?</span>
                    <button onClick={() => handleVote(r.reviewId, "UP")} style={{
                      background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem", cursor: "pointer"
                    }}>👍 {r.upvotes}</button>
                    <button onClick={() => handleVote(r.reviewId, "DOWN")} style={{
                      background: "rgba(255,255,255,0.05)", border: "none", color: "#fff", padding: "4px 8px", borderRadius: "4px", fontSize: "0.75rem", cursor: "pointer"
                    }}>👎 {r.downvotes}</button>
                  </div>

                </div>
              );
            })}
          </div>
        </div>

        {/* Right Side: Form Submission */}
        <div>
          <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", marginBottom: "12px" }}>✍️ Submit a Review</h3>

          <form onSubmit={handleSubmit} style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "16px"
          }}>
            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Username</label>
              <input type="text" placeholder="e.g. pilot_dan" value={inputUser} onChange={(e) => setInputUser(e.target.value)} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
              }} />
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Rating (Stars)</label>
              <select value={inputRating} onChange={(e) => setInputRating(Number(e.target.value))} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
              }}>
                <option value="5">★★★★★ (5 Stars)</option>
                <option value="4">★★★★☆ (4 Stars)</option>
                <option value="3">★★★☆☆ (3 Stars)</option>
                <option value="2">★★☆☆☆ (2 Stars)</option>
                <option value="1">★☆☆☆☆ (1 Star)</option>
              </select>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <input type="checkbox" checked={inputVerified} onChange={() => setInputVerified(!inputVerified)} style={{ width: "16px", height: "16px", accentColor: "#38bdf8", cursor: "pointer" }} />
              <div>
                <span style={{ fontSize: "0.8rem", fontWeight: "bold", display: "block" }}>Verified Purchase</span>
                <span style={{ fontSize: "0.65rem", color: "#64748b" }}>Confirms delivery registry matching.</span>
              </div>
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Review Comments</label>
              <textarea placeholder="Write review here..." rows={4} value={inputText} onChange={(e) => setInputText(e.target.value)} style={{
                width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none", resize: "none"
              }} />
            </div>

            <button type="submit" style={{
              background: "#0284c7", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", transition: "background 0.2s"
            }}>🚀 Submit Review</button>

          </form>
        </div>

      </div>

    </div>
  );
}
