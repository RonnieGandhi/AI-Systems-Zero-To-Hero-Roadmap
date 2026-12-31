"use client";

import React, { useMemo, useState } from "react";

// Helper interfaces for Recommender state
interface SimVideo {
  id: string;
  title: string;
  category: string;
  creatorId: string;
  embedding: [number, number]; // 2D vector for visual coordinates
  views: number;
  likes: number;
  hoursAgo: number;
}

interface SimUser {
  id: string;
  name: string;
  embedding: [number, number]; // 2D vector for visual coords
  watchHistory: string[];
  preferredCategories: Record<string, number>;
}

// Simulator Component
export default function Simulator() {
  const [user, setUser] = useState<SimUser>({
    id: "u1",
    name: "Alex",
    embedding: [0.3, 0.8], // 2D vector
    watchHistory: [],
    preferredCategories: { "Gaming": 1, "Tech": 1 }
  });

  const [videos, setVideos] = useState<SimVideo[]>([
    { id: "v1", title: "TypeScript Advanced Performance Tricks", category: "Tech", creatorId: "c1", embedding: [0.2, 0.9], views: 1200, likes: 300, hoursAgo: 2 },
    { id: "v2", title: "React Suspense Deep Dive", category: "Tech", creatorId: "c1", embedding: [0.1, 0.95], views: 800, likes: 150, hoursAgo: 5 },
    { id: "v3", title: "Elden Ring Speedrun in 20 Mins", category: "Gaming", creatorId: "c2", embedding: [0.8, 0.2], views: 5000, likes: 2000, hoursAgo: 1 },
    { id: "v4", title: "GTA 6 Map Leak & Analysis", category: "Gaming", creatorId: "c3", embedding: [0.9, 0.1], views: 15000, likes: 4500, hoursAgo: 8 },
    { id: "v5", title: "Healthy Meal Prep For Lazy Programmers", category: "Life", creatorId: "c4", embedding: [-0.4, 0.5], views: 3000, likes: 800, hoursAgo: 12 },
    { id: "v6", title: "How to Make Perfect Espresso at Home", category: "Life", creatorId: "c4", embedding: [-0.3, 0.4], views: 1500, likes: 400, hoursAgo: 24 },
    { id: "v7", title: "Kubernetes Kubecon Highlights", category: "Tech", creatorId: "c5", embedding: [0.3, 0.75], views: 600, likes: 90, hoursAgo: 3 }
  ]);

  const [newVideoTitle, setNewVideoTitle] = useState("");
  const [newVideoCategory, setNewVideoCategory] = useState("Tech");
  const [newVideoCreator, setNewVideoCreator] = useState("c1");
  const [newVideoEmbedX, setNewVideoEmbedX] = useState(0.5);
  const [newVideoEmbedY, setNewVideoEmbedY] = useState(0.5);

  const [completionSlider, setCompletionSlider] = useState(100); // %
  const [isLikedCheck, setIsLikedCheck] = useState(true);

  // Math helper
  const cosineSimilarity2D = (v1: [number, number], v2: [number, number]): number => {
    const dot = v1[0] * v2[0] + v1[1] * v2[1];
    const mag1 = Math.sqrt(v1[0] * v1[0] + v1[1] * v1[1]);
    const mag2 = Math.sqrt(v2[0] * v2[0] + v2[1] * v2[1]);
    if (mag1 === 0 || mag2 === 0) return 0;
    return dot / (mag1 * mag2);
  };

  // Pipeline execution
  // Stage 1: Retrieval pool (filter out watched, sort by cosine sim)
  const retrievalPool = useMemo(() => {
    const watched = new Set(user.watchHistory);
    return videos
      .filter(v => !watched.has(v.id))
      .map(v => {
        const sim = cosineSimilarity2D(user.embedding, v.embedding);
        return { video: v, sim };
      })
      .sort((a, b) => b.sim - a.sim);
  }, [videos, user]);

  // Stage 2: Heavyweight Ranking
  const rankedPool = useMemo(() => {
    return retrievalPool.map(item => {
      const v = item.video;
      const normalizedSim = (item.sim + 1.0) / 2.0; // scale to [0,1]
      const engagement = v.likes / (v.views || 1.0);
      const freshness = 1.0 / (1.0 + (v.hoursAgo / 24.0));

      const totalScore = (normalizedSim * 0.6) + (engagement * 0.3) + (freshness * 0.1);

      return {
        video: v,
        simScore: item.sim,
        engagementScore: engagement,
        freshnessScore: freshness,
        totalScore
      };
    }).sort((a, b) => b.totalScore - a.totalScore);
  }, [retrievalPool]);

  // Stage 3: Diversity filtering
  const finalRecommendations = useMemo(() => {
    const diversified: typeof rankedPool = [];
    const categoryCounts: Record<string, number> = {};
    const creatorCounts: Record<string, number> = {};

    rankedPool.forEach(item => {
      const cat = item.video.category;
      const creator = item.video.creatorId;

      const catCount = categoryCounts[cat] || 0;
      const creatorCount = creatorCounts[creator] || 0;

      // Allow maximum 2 per category & 1 per creator in the recommendations for high diversity
      if (catCount < 2 && creatorCount < 1) {
        diversified.push(item);
        categoryCounts[cat] = catCount + 1;
        creatorCounts[creator] = creatorCount + 1;
      }
    });

    return diversified;
  }, [rankedPool]);

  // Handle Watch Telemetry Submission (Dynamic online shift)
  const handleWatchVideo = (video: SimVideo) => {
    const completionRatio = completionSlider / 100.0;

    // 1. Shift user embedding vector slowly if retention is high (> 50%)
    let newEmbedX = user.embedding[0];
    let newEmbedY = user.embedding[1];

    if (completionRatio > 0.5) {
      const learningRate = 0.15 * completionRatio;
      newEmbedX = user.embedding[0] + learningRate * (video.embedding[0] - user.embedding[0]);
      newEmbedY = user.embedding[1] + learningRate * (video.embedding[1] - user.embedding[1]);

      // Normalize
      const length = Math.sqrt(newEmbedX * newEmbedX + newEmbedY * newEmbedY);
      if (length > 0) {
        newEmbedX /= length;
        newEmbedY /= length;
      }
    }

    // Update video metrics
    setVideos(prev =>
      prev.map(v => {
        if (v.id === video.id) {
          return {
            ...v,
            views: v.views + 1,
            likes: isLikedCheck ? v.likes + 1 : v.likes
          };
        }
        return v;
      })
    );

    // Update User Profile
    setUser(prev => {
      const hist = [...prev.watchHistory, video.id];
      const cats = { ...prev.preferredCategories };
      cats[video.category] = (cats[video.category] || 0) + 1;
      return {
        ...prev,
        watchHistory: hist,
        preferredCategories: cats,
        embedding: [newEmbedX, newEmbedY]
      };
    });
  };

  const handleResetHistory = () => {
    setUser({
      id: "u1",
      name: "Alex",
      embedding: [0.3, 0.8],
      watchHistory: [],
      preferredCategories: { "Gaming": 1, "Tech": 1 }
    });
  };

  const handleAddVideo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVideoTitle.trim()) return;

    // Normalize embedding vector
    let x = newVideoEmbedX;
    let y = newVideoEmbedY;
    const length = Math.sqrt(x * x + y * y);
    if (length > 0) {
      x /= length;
      y /= length;
    }

    const newV: SimVideo = {
      id: "v-" + Date.now(),
      title: newVideoTitle,
      category: newVideoCategory,
      creatorId: newVideoCreator,
      embedding: [x, y],
      views: 100,
      likes: 10,
      hoursAgo: 0
    };

    setVideos(prev => [newV, ...prev]);
    setNewVideoTitle("");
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
        <span>❖</span> Multi-Stage Video Recommendation Engine
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Explore spatial embeddings, candidate generation stages, multi-feature ranking, and real-time online learning vectors.
      </p>

      {/* Main Grid split */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "20px" }}>

        {/* Left column: User Info, Plot, Add Video */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* User Profile Coordinates */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h4 style={{ color: "#fff", margin: "0" }}>1. User Embedding Coordinates</h4>
              <button
                onClick={handleResetHistory}
                style={{
                  fontSize: "0.75rem",
                  padding: "3px 8px",
                  background: "rgba(239, 68, 68, 0.2)",
                  color: "#f87171",
                  border: "1px solid rgba(239, 68, 68, 0.4)",
                  borderRadius: "4px",
                  cursor: "pointer"
                }}
              >
                Reset User
              </button>
            </div>
            <div style={{ display: "flex", gap: "15px", alignItems: "center" }}>
              <div style={{
                flex: "1",
                padding: "10px",
                background: "rgba(0,0,0,0.3)",
                borderRadius: "8px",
                fontSize: "0.8rem",
                color: "#cbd5e1"
              }}>
                <div><strong>User:</strong> {user.name}</div>
                <div style={{ marginTop: "4px" }}>
                  <strong>Embedding:</strong> [{user.embedding[0].toFixed(2)}, {user.embedding[1].toFixed(2)}]
                </div>
                <div style={{ marginTop: "4px" }}>
                  <strong>Watch History Count:</strong> {user.watchHistory.length} videos
                </div>
              </div>

              {/* 2D Embedding visualization space */}
              <div style={{
                width: "100px",
                height: "100px",
                border: "1px dashed rgba(255,255,255,0.2)",
                borderRadius: "50%",
                position: "relative",
                background: "rgba(0,0,0,0.4)"
              }}>
                <div style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  fontSize: "0.6rem",
                  color: "rgba(255,255,255,0.2)"
                }}>
                  (0, 0)
                </div>
                {/* User point */}
                <div style={{
                  position: "absolute",
                  left: (user.embedding[0] + 1) * 50 + "%",
                  top: (1 - user.embedding[1]) * 50 + "%",
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  background: "#f43f5e",
                  transform: "translate(-50%, -50%)",
                  boxShadow: "0 0 8px #f43f5e"
                }} title="User Embedding" />
              </div>
            </div>
          </div>

          {/* Watch Options (Interactive Feedback modifiers) */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>2. Real-Time Telemetry Sandbox</h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem", color: "#cbd5e1" }}>
                <span>Watch Completion Retention:</span>
                <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{completionSlider}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={completionSlider}
                onChange={e => setCompletionSlider(Number(e.target.value))}
                style={{ cursor: "pointer" }}
              />
              <label style={{ display: "flex", alignItems: "center", gap: "8px", color: "#cbd5e1", fontSize: "0.8rem", cursor: "pointer", marginTop: "5px" }}>
                <input
                  type="checkbox"
                  checked={isLikedCheck}
                  onChange={e => setIsLikedCheck(e.target.checked)}
                />
                Like video on completion (upvotes catalog quality)
              </label>
            </div>
          </div>

          {/* Add Video to Catalog */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>3. Register New Video</h4>
            <form onSubmit={handleAddVideo} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input
                type="text"
                placeholder="Video Title"
                value={newVideoTitle}
                onChange={e => setNewVideoTitle(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
                required
              />
              <div style={{ display: "flex", gap: "10px" }}>
                <select
                  value={newVideoCategory}
                  onChange={e => setNewVideoCategory(e.target.value)}
                  style={{
                    flex: "1",
                    padding: "6px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value="Tech">Tech</option>
                  <option value="Gaming">Gaming</option>
                  <option value="Life">Life</option>
                </select>
                <select
                  value={newVideoCreator}
                  onChange={e => setNewVideoCreator(e.target.value)}
                  style={{
                    flex: "1",
                    padding: "6px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value="c1">Creator 1</option>
                  <option value="c2">Creator 2</option>
                  <option value="c4">Creator 4</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Set Spatial Coordinates (X / Y):</span>
                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>X:</span>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.1"
                    value={newVideoEmbedX}
                    onChange={e => setNewVideoEmbedX(Number(e.target.value))}
                    style={{ flex: "1" }}
                  />
                  <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Y:</span>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.1"
                    value={newVideoEmbedY}
                    onChange={e => setNewVideoEmbedY(Number(e.target.value))}
                    style={{ flex: "1" }}
                  />
                </div>
              </div>
              <button type="submit" style={{
                padding: "8px",
                background: "#10b981",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontWeight: "bold"
              }}>
                Add to Catalog
              </button>
            </form>
          </div>

        </div>

        {/* Right column: Pipelines Stages */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Recommendation Stages Visualization */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>4. Recommendations Serving Pipeline</h4>

            {/* Stage 1: Retrieval Pool */}
            <details open style={{ marginBottom: "10px", cursor: "pointer" }}>
              <summary style={{ color: "#8ab4f8", fontSize: "0.85rem", fontWeight: "bold" }}>
                Stage 1: Retrieval Pool ({retrievalPool.length} unwatched candidates)
              </summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px", background: "rgba(0,0,0,0.15)", padding: "8px", borderRadius: "6px" }}>
                {retrievalPool.slice(0, 4).map(item => (
                  <div key={item.video.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#cbd5e1" }}>
                    <span>{item.video.title.substring(0, 30)}...</span>
                    <span style={{ color: "#a5f3fc" }}>Cosine Sim: {item.sim.toFixed(2)}</span>
                  </div>
                ))}
                {retrievalPool.length > 4 && (
                  <div style={{ fontSize: "0.7rem", color: "#64748b", fontStyle: "italic" }}>
                    + {retrievalPool.length - 4} more candidates retrieved...
                  </div>
                )}
              </div>
            </details>

            {/* Stage 2: Heavyweight Ranking Model */}
            <details open style={{ marginBottom: "10px", cursor: "pointer" }}>
              <summary style={{ color: "#e9d5ff", fontSize: "0.85rem", fontWeight: "bold" }}>
                Stage 2: Heavyweight Scoring (Similarity 60%, Engagement 30%, Freshness 10%)
              </summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "8px", background: "rgba(0,0,0,0.15)", padding: "8px", borderRadius: "6px" }}>
                {rankedPool.slice(0, 3).map(item => (
                  <div key={item.video.id} style={{ fontSize: "0.75rem", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "4px" }}>
                    <div style={{ color: "#fff", display: "flex", justifyContent: "space-between" }}>
                      <span>{item.video.title.substring(0, 30)}...</span>
                      <span style={{ color: "#f472b6" }}>Score: {item.totalScore.toFixed(2)}</span>
                    </div>
                    <div style={{ color: "#94a3b8", fontSize: "0.65rem", display: "flex", gap: "10px", marginTop: "2px" }}>
                      <span>Sim factor: {((item.simScore + 1) / 2 * 0.6).toFixed(2)}</span>
                      <span>Engage: {(item.engagementScore * 0.3).toFixed(2)}</span>
                      <span>Fresh: {(item.freshnessScore * 0.1).toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </details>

            {/* Stage 3: Diversification filter outputs */}
            <div>
              <div style={{ color: "#86efac", fontSize: "0.85rem", fontWeight: "bold", marginBottom: "8px" }}>
                Stage 3: Diversified Recommendations (Max 2/Category, Max 1/Creator)
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {finalRecommendations.length === 0 ? (
                  <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.8rem", padding: "10px" }}>
                    No candidates passed the diversity filters! Try resetting user history.
                  </div>
                ) : (
                  finalRecommendations.map(item => (
                    <div key={item.video.id} style={{
                      padding: "10px",
                      background: "rgba(0,0,0,0.2)",
                      border: "1px solid rgba(255,255,255,0.05)",
                      borderRadius: "6px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}>
                      <div>
                        <h5 style={{ color: "#fff", margin: "0 0 4px 0", fontSize: "0.8rem" }}>{item.video.title}</h5>
                        <div style={{ display: "flex", gap: "8px", fontSize: "0.7rem", color: "#94a3b8" }}>
                          <span style={{ background: "rgba(255,255,255,0.06)", padding: "1px 4px", borderRadius: "3px" }}>
                            {item.video.category}
                          </span>
                          <span>Views: {item.video.views}</span>
                          <span>Likes: {item.video.likes}</span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleWatchVideo(item.video)}
                        style={{
                          padding: "5px 10px",
                          background: "#10b981",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer",
                          fontSize: "0.75rem",
                          fontWeight: "bold"
                        }}
                      >
                        Watch Video
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>

        </div>

      </div>

    </div>
  );
}
