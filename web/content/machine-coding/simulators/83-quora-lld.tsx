"use client";

import React, { useMemo, useState } from "react";

// Helper interfaces for Simulator React State
interface SimUser {
  id: string;
  name: string;
  interestedTopics: string[];
}

interface SimTopic {
  id: string;
  name: string;
  parentId?: string;
}

interface SimAnswer {
  id: string;
  questionId: string;
  authorId: string;
  content: string;
  upvotes: number;
  createdAt: number;
}

interface SimQuestion {
  id: string;
  title: string;
  body: string;
  authorId: string;
  topicIds: string[];
  views: number;
  followerCount: number;
  answers: SimAnswer[];
  createdAt: number; // offset hours
  duplicateOfId?: string;
}

// Interactive Simulator Component
export default function Simulator() {
  const [users, setUsers] = useState<SimUser[]>([
    { id: "u1", name: "Alice (Typescript Expert)", interestedTopics: ["tech", "programming", "ts"] },
    { id: "u2", name: "Bob (Java Developer)", interestedTopics: ["tech", "programming", "java"] },
    { id: "u3", name: "Charlie (DevOps Engineer)", interestedTopics: ["tech", "devops", "k8s"] },
    { id: "u4", name: "Dave (Novice)", interestedTopics: ["tech"] },
  ]);

  const [topics, setTopics] = useState<SimTopic[]>([
    { id: "tech", name: "Technology" },
    { id: "programming", name: "Programming", parentId: "tech" },
    { id: "ts", name: "TypeScript", parentId: "programming" },
    { id: "java", name: "Java", parentId: "programming" },
    { id: "devops", name: "DevOps", parentId: "tech" },
    { id: "k8s", name: "Kubernetes", parentId: "devops" },
  ]);

  const [questions, setQuestions] = useState<SimQuestion[]>([
    {
      id: "q1",
      title: "How to handle memory leaks in TypeScript?",
      body: "I am seeing memory leak issues when using closures in Node.js TypeScript projects. What are the best practices?",
      authorId: "u2",
      topicIds: ["ts", "programming"],
      views: 120,
      followerCount: 8,
      createdAt: 5, // 5 hours ago
      answers: [
        {
          id: "a1",
          questionId: "q1",
          authorId: "u1",
          content: "Use weak references (WeakMap/WeakSet) and ensure that you clean up event listeners inside lifecycle hooks.",
          upvotes: 6,
          createdAt: Date.now(),
        }
      ]
    },
    {
      id: "q2",
      title: "What is Garbage Collection in Java?",
      body: "Can anyone explain how G1GC works compared to ZGC?",
      authorId: "u1",
      topicIds: ["java", "programming"],
      views: 80,
      followerCount: 4,
      createdAt: 2, // 2 hours ago
      answers: []
    },
    {
      id: "q3",
      title: "How to configure ingress in Kubernetes?",
      body: "I am struggling to set up Nginx ingress controller in my minikube cluster.",
      authorId: "u1",
      topicIds: ["k8s", "devops"],
      views: 45,
      followerCount: 2,
      createdAt: 1, // 1 hour ago
      answers: []
    }
  ]);

  // Form states
  const [selectedFeedUserId, setSelectedFeedUserId] = useState("u1");
  const [newQuestionTitle, setNewQuestionTitle] = useState("");
  const [newQuestionBody, setNewQuestionBody] = useState("");
  const [newQuestionAuthorId, setNewQuestionAuthorId] = useState("u2");
  const [newQuestionTopicIds, setNewQuestionTopicIds] = useState(["ts"]);

  const [newAnswerContent, setNewAnswerContent] = useState("");
  const [newAnswerAuthorId, setNewAnswerAuthorId] = useState("u1");
  const [answeringQuestionId, setAnsweringQuestionId] = useState("q2");

  const [newTopicName, setNewTopicName] = useState("");
  const [newTopicParentId, setNewTopicParentId] = useState("");

  const [simulatedTimeOffset, setSimulatedTimeOffset] = useState<number>(0);

  // Helper: Tokenize & Similarity Check (Jaccard)
  const JaccardScore = (title1: string, title2: string) => {
    const tokenize = (s: string) => {
      const cleaned = s.replace(/[^a-zA-Z0-9\s]/g, "").toLowerCase();
      return new Set(cleaned.split(/\s+/).filter(t => t.length > 0));
    };
    const s1 = tokenize(title1);
    const s2 = tokenize(title2);
    if (s1.size === 0 && s2.size === 0) return 1.0;
    if (s1.size === 0 || s2.size === 0) return 0.0;
    const intersection = new Set([...s1].filter(x => s2.has(x)));
    const union = new Set([...s1, ...s2]);
    return intersection.size / union.size;
  };

  // Find duplicates of new title dynamically
  const potentialDuplicates = useMemo(() => {
    if (!newQuestionTitle.trim()) return [];
    return questions
      .filter(q => !q.duplicateOfId)
      .map(q => ({
        question: q,
        score: JaccardScore(newQuestionTitle, q.title)
      }))
      .filter(item => item.score >= 0.3)
      .sort((a, b) => b.score - a.score);
  }, [newQuestionTitle, questions]);

  // Recursively calculate subtopic answers & upvotes for a user
  const getDirectStats = (userId: string, topicId: string): { upvotes: number; answers: number } => {
    let directUpvotes = 0;
    let directAnswers = 0;

    questions.forEach(q => {
      if (q.topicIds.includes(topicId)) {
        q.answers.forEach(ans => {
          if (ans.authorId === userId) {
            directUpvotes += ans.upvotes;
            directAnswers += 1;
          }
        });
      }
    });

    return { upvotes: directUpvotes, answers: directAnswers };
  };

  const getRecursiveStats = (userId: string, topicId: string): { upvotes: number; answers: number } => {
    const direct = getDirectStats(userId, topicId);
    let upvotes = direct.upvotes;
    let answers = direct.answers;

    // Get subtopics
    const children = topics.filter(t => t.parentId === topicId);
    children.forEach(child => {
      const childStats = getRecursiveStats(userId, child.id);
      upvotes += childStats.upvotes * 0.5; // decay 50%
      answers += childStats.answers * 0.5;
    });

    return { upvotes, answers };
  };

  // Calculate Expertise score
  const getExpertiseScore = (userId: string, topicId: string): number => {
    const { upvotes, answers } = getRecursiveStats(userId, topicId);
    if (answers === 0) return 0.0;
    const smoothing = 2.0;
    return upvotes / (answers + smoothing);
  };

  // Solicitation Expert suggestions for a question
  const getSuggestedExperts = (questionId: string) => {
    const question = questions.find(q => q.id === questionId);
    if (!question) return [];

    return users
      .filter(u => u.id !== question.authorId)
      .map(u => {
        let maxScore = 0;
        let bestTopic = "";
        question.topicIds.forEach(tid => {
          const score = getExpertiseScore(u.id, tid);
          if (score > maxScore) {
            maxScore = score;
            bestTopic = topics.find(t => t.id === tid)?.name || tid;
          }
        });
        return { user: u, score: maxScore, bestTopic };
      })
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);
  };

  // Personalized Feed Generator
  const personalizedFeed = useMemo(() => {
    const user = users.find(u => u.id === selectedFeedUserId);
    if (!user) return [];

    const nowOffset = simulatedTimeOffset;

    return questions
      .filter(q => !q.duplicateOfId)
      .filter(q => q.authorId !== selectedFeedUserId)
      .filter(q => q.answers.every(a => a.authorId !== selectedFeedUserId))
      .filter(q => q.topicIds.some(t => user.interestedTopics.includes(t)))
      .map(q => {
        // Calculate max expertise in the question's topics
        let maxExpertise = 0;
        q.topicIds.forEach(tid => {
          maxExpertise = Math.max(maxExpertise, getExpertiseScore(selectedFeedUserId, tid));
        });

        // Time calculations with simulated aging
        const hoursElapsed = Math.max(0.1, q.createdAt + nowOffset);
        const urgency = (q.followerCount * 3.0 + q.views * 0.2) / Math.pow(hoursElapsed + 2.0, 1.2);
        const score = (maxExpertise * 10.0) + urgency;

        return { question: q, score, urgency, maxExpertise };
      })
      .sort((a, b) => b.score - a.score);
  }, [questions, selectedFeedUserId, users, simulatedTimeOffset]);

  // Handlers
  const handleAddTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicName.trim()) return;
    const newId = newTopicName.toLowerCase().replace(/\s+/g, "-");
    if (topics.some(t => t.id === newId)) return;

    setTopics(prev => [
      ...prev,
      {
        id: newId,
        name: newTopicName,
        parentId: newTopicParentId ? newTopicParentId : undefined,
      }
    ]);
    setNewTopicName("");
  };

  const handlePostQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestionTitle.trim()) return;

    const newQ: SimQuestion = {
      id: "q-" + Date.now(),
      title: newQuestionTitle,
      body: newQuestionBody,
      authorId: newQuestionAuthorId,
      topicIds: newQuestionTopicIds,
      views: 0,
      followerCount: 1,
      answers: [],
      createdAt: 0, // current relative time
    };

    setQuestions(prev => [newQ, ...prev]);
    setNewQuestionTitle("");
    setNewQuestionBody("");
  };

  const handleMergeDuplicate = (targetQId: string, primaryQId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === targetQId ? { ...q, duplicateOfId: primaryQId } : q))
    );
  };

  const handleAddAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAnswerContent.trim()) return;

    const newAns: SimAnswer = {
      id: "ans-" + Date.now(),
      questionId: answeringQuestionId,
      authorId: newAnswerAuthorId,
      content: newAnswerContent,
      upvotes: 0,
      createdAt: Date.now(),
    };

    setQuestions(prev =>
      prev.map(q => {
        if (q.id === answeringQuestionId) {
          return { ...q, answers: [...q.answers, newAns] };
        }
        return q;
      })
    );
    setNewAnswerContent("");
  };

  const handleUpvoteAnswer = (questionId: string, answerId: string) => {
    setQuestions(prev =>
      prev.map(q => {
        if (q.id === questionId) {
          return {
            ...q,
            answers: q.answers.map(ans =>
              ans.id === answerId ? { ...ans, upvotes: ans.upvotes + 1 } : ans
            )
          };
        }
        return q;
      })
    );
  };

  const handleFollowQuestion = (questionId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === questionId ? { ...q, followerCount: q.followerCount + 1 } : q))
    );
  };

  const handleViewQuestion = (questionId: string) => {
    setQuestions(prev =>
      prev.map(q => (q.id === questionId ? { ...q, views: q.views + 10 } : q))
    );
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
        <span>❖</span> Quora Engine Interactive Simulator
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Simulate real-time post creations, answers, recursive subtopic hierarchy updates, and Jaccard-based duplicates.
      </p>

      {/* Grid Panels */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "20px" }}>

        {/* Left Side: Creation Forms & Stats */}
        <div className="stack-md" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Topic Hierarchy Manager */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>1. Add Topic to Taxonomy</h4>
            <form onSubmit={handleAddTopic} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <input
                type="text"
                placeholder="Topic Name (e.g. Kotlin)"
                value={newTopicName}
                onChange={e => setNewTopicName(e.target.value)}
                style={{
                  flex: "1",
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              />
              <select
                value={newTopicParentId}
                onChange={e => setNewTopicParentId(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              >
                <option value="">No Parent</option>
                {topics.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button type="submit" className="button" style={{ padding: "6px 12px", background: "#38bdf8", color: "#000", border: "none", borderRadius: "6px", cursor: "pointer", fontWeight: "bold" }}>
                Add
              </button>
            </form>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "12px" }}>
              {topics.map(t => {
                const parent = topics.find(pt => pt.id === t.parentId);
                return (
                  <span key={t.id} style={{
                    fontSize: "0.75rem",
                    padding: "4px 8px",
                    background: "rgba(255,255,255,0.06)",
                    borderRadius: "4px",
                    color: "#cbd5e1"
                  }}>
                    {t.name} {parent ? `(parent: ${parent.name})` : ""}
                  </span>
                );
              })}
            </div>
          </div>

          {/* User Profile Expertise Scoring */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>2. Calculated Topic Expertise Scores</h4>
            <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "10px" }}>
              Scores cascade recursively up the hierarchy tree. Votes on subtopics boost parents by 50% decay factor.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {users.map(u => (
                <div key={u.id} style={{
                  padding: "8px 12px",
                  background: "rgba(0,0,0,0.2)",
                  borderRadius: "6px",
                  borderLeft: "3px solid #38bdf8"
                }}>
                  <div style={{ fontWeight: "bold", color: "#fff", fontSize: "0.85rem" }}>{u.name}</div>
                  <div style={{ display: "flex", gap: "10px", marginTop: "5px", flexWrap: "wrap" }}>
                    {topics.map(t => {
                      const score = getExpertiseScore(u.id, t.id);
                      if (score === 0) return null;
                      return (
                        <span key={t.id} style={{ fontSize: "0.7rem", color: "#a5f3fc" }}>
                          {t.name}: {score.toFixed(2)}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Question Creation & Duplicate Detector */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>3. Post a Question</h4>
            <form onSubmit={handlePostQuestion} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <select
                value={newQuestionAuthorId}
                onChange={e => setNewQuestionAuthorId(e.target.value)}
                style={{
                  padding: "6px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
              >
                {users.map(u => (
                  <option key={u.id} value={u.id}>As {u.name}</option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Question Title (e.g. TypeScript Memory leaks)"
                value={newQuestionTitle}
                onChange={e => setNewQuestionTitle(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff"
                }}
                required
              />
              {/* Duplicate Warnings */}
              {potentialDuplicates.length > 0 && (
                <div style={{
                  padding: "8px 12px",
                  background: "rgba(239, 68, 68, 0.15)",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                  borderRadius: "6px",
                  fontSize: "0.8rem",
                  color: "#f87171"
                }}>
                  <strong>⚠️ Potential Duplicate Detected (Jaccard match):</strong>
                  {potentialDuplicates.map(item => (
                    <div key={item.question.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px" }}>
                      <span>“{item.question.title}” ({(item.score * 100).toFixed(0)}% match)</span>
                      <button
                        type="button"
                        onClick={() => handleMergeDuplicate(item.question.id, "primary-dup")}
                        style={{
                          fontSize: "0.7rem",
                          padding: "2px 6px",
                          background: "#ef4444",
                          color: "#fff",
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer"
                        }}
                      >
                        Merge/Flag Duplicate
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                placeholder="Question Body/Context Details..."
                value={newQuestionBody}
                onChange={e => setNewQuestionBody(e.target.value)}
                style={{
                  padding: "6px 12px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: "6px",
                  color: "#fff",
                  height: "60px",
                  resize: "none"
                }}
              />
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {topics.map(t => {
                  const selected = newQuestionTopicIds.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => {
                        if (selected) {
                          setNewQuestionTopicIds(prev => prev.filter(id => id !== t.id));
                        } else {
                          setNewQuestionTopicIds(prev => [...prev, t.id]);
                        }
                      }}
                      style={{
                        fontSize: "0.75rem",
                        padding: "4px 8px",
                        background: selected ? "#38bdf8" : "rgba(255,255,255,0.06)",
                        color: selected ? "#000" : "#cbd5e1",
                        border: "none",
                        borderRadius: "4px",
                        cursor: "pointer"
                      }}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
              <button type="submit" className="button" style={{
                padding: "8px",
                background: "#10b981",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontWeight: "bold"
              }}>
                Post Question
              </button>
            </form>
          </div>

        </div>

        {/* Right Side: Questions Browsing, Feeds & Solicitations */}
        <div className="stack-md" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Personalized Feed View */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h4 style={{ color: "#fff", margin: "0" }}>4. Personalized Questions Feed</h4>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Select Feed User:</span>
                <select
                  value={selectedFeedUserId}
                  onChange={e => setSelectedFeedUserId(e.target.value)}
                  style={{
                    padding: "4px 8px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "4px",
                    color: "#fff",
                    fontSize: "0.8rem"
                  }}
                >
                  {users.map(u => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Time Slider to show aging decay */}
            <div style={{ display: "flex", gap: "10px", alignItems: "center", background: "rgba(0,0,0,0.2)", padding: "8px", borderRadius: "6px", marginBottom: "12px" }}>
              <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Age Feed (+ {simulatedTimeOffset} hrs):</span>
              <input
                type="range"
                min="0"
                max="72"
                value={simulatedTimeOffset}
                onChange={e => setSimulatedTimeOffset(Number(e.target.value))}
                style={{ flex: "1", cursor: "pointer" }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {personalizedFeed.length === 0 ? (
                <div style={{ textAlign: "center", color: "#94a3b8", fontSize: "0.85rem", padding: "20px" }}>
                  No matches in the user’s interested topics, or all questions are already answered.
                </div>
              ) : (
                personalizedFeed.map(item => {
                  const author = users.find(u => u.id === item.question.authorId);
                  return (
                    <div key={item.question.id} style={{
                      padding: "12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "8px",
                      border: "1px solid rgba(255,255,255,0.05)"
                    }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                        <h5 style={{ color: "#fff", margin: "0 0 6px 0", fontSize: "0.9rem" }}>{item.question.title}</h5>
                        <span style={{
                          fontSize: "0.7rem",
                          background: "#38bdf8",
                          color: "#000",
                          padding: "2px 6px",
                          borderRadius: "4px",
                          fontWeight: "bold"
                        }}>
                          Rank: {item.score.toFixed(1)}
                        </span>
                      </div>
                      <p style={{ color: "#94a3b8", fontSize: "0.75rem", margin: "0 0 8px 0" }}>
                        {item.question.body}
                      </p>
                      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", fontSize: "0.7rem", color: "#64748b" }}>
                        <span>By {author ? author.name : "Unknown"}</span>
                        <span>• {item.question.views} views</span>
                        <span>• {item.question.followerCount} followers</span>
                        <span>• Topics: {item.question.topicIds.map(tid => topics.find(t => t.id === tid)?.name).join(", ")}</span>
                      </div>
                      <div style={{ display: "flex", gap: "10px", marginTop: "10px", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            onClick={() => handleViewQuestion(item.question.id)}
                            style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(255,255,255,0.08)", color: "#cbd5e1", border: "none", borderRadius: "4px", cursor: "pointer" }}
                          >
                            +10 Views
                          </button>
                          <button
                            onClick={() => handleFollowQuestion(item.question.id)}
                            style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(255,255,255,0.08)", color: "#cbd5e1", border: "none", borderRadius: "4px", cursor: "pointer" }}
                          >
                            +1 Follower
                          </button>
                        </div>
                        <button
                          onClick={() => {
                            setAnsweringQuestionId(item.question.id);
                            setNewAnswerContent("");
                          }}
                          style={{ fontSize: "0.7rem", padding: "3px 8px", background: "#10b981", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
                        >
                          Answer
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Expert Solicitation Engine */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>5. Solicit Experts for Question</h4>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
              {questions.map(q => (
                <button
                  key={q.id}
                  onClick={() => setAnsweringQuestionId(q.id)}
                  style={{
                    fontSize: "0.75rem",
                    padding: "4px 8px",
                    background: answeringQuestionId === q.id ? "#38bdf8" : "rgba(255,255,255,0.06)",
                    color: answeringQuestionId === q.id ? "#000" : "#cbd5e1",
                    border: "none",
                    borderRadius: "4px",
                    cursor: "pointer"
                  }}
                >
                  {q.title.substring(0, 20)}...
                </button>
              ))}
            </div>

            {answeringQuestionId && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "8px" }}>
                  Suggested Experts ranked by cumulative expertise for selected question:
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {getSuggestedExperts(answeringQuestionId).length === 0 ? (
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>No matching experts with a positive score.</div>
                  ) : (
                    getSuggestedExperts(answeringQuestionId).map(item => (
                      <div key={item.user.id} style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "6px 10px",
                        background: "rgba(0,0,0,0.15)",
                        borderRadius: "4px",
                        fontSize: "0.75rem",
                        color: "#fff"
                      }}>
                        <span>{item.user.name}</span>
                        <span style={{ color: "#38bdf8" }}>Score: {item.score.toFixed(2)} ({item.bestTopic})</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Submit Answer Form & Answers List */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>6. Answer Submissions Panel</h4>
            {answeringQuestionId ? (
              <div className="stack-sm">
                <div style={{ fontSize: "0.85rem", color: "#38bdf8", fontWeight: "bold" }}>
                  Answering: “{questions.find(q => q.id === answeringQuestionId)?.title}”
                </div>
                <form onSubmit={handleAddAnswer} style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <select
                      value={newAnswerAuthorId}
                      onChange={e => setNewAnswerAuthorId(e.target.value)}
                      style={{
                        padding: "6px",
                        background: "rgba(0,0,0,0.3)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: "6px",
                        color: "#fff",
                        fontSize: "0.8rem"
                      }}
                    >
                      {users.map(u => (
                        <option key={u.id} value={u.id}>Answer as {u.name}</option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    placeholder="Write answer content..."
                    value={newAnswerContent}
                    onChange={e => setNewAnswerContent(e.target.value)}
                    style={{
                      padding: "6px 12px",
                      background: "rgba(0,0,0,0.3)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "6px",
                      color: "#fff",
                      height: "50px",
                      resize: "none"
                    }}
                    required
                  />
                  <button type="submit" style={{
                    padding: "6px",
                    background: "#10b981",
                    color: "#fff",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontWeight: "bold"
                  }}>
                    Submit Answer
                  </button>
                </form>

                {/* List Answers */}
                <div style={{ marginTop: "12px" }}>
                  <div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "6px", fontWeight: "bold" }}>Published Answers:</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {(questions.find(q => q.id === answeringQuestionId)?.answers || []).length === 0 ? (
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>No answers yet. Be the first to answer!</div>
                    ) : (
                      (questions.find(q => q.id === answeringQuestionId)?.answers || []).map(ans => {
                        const author = users.find(u => u.id === ans.authorId);
                        return (
                          <div key={ans.id} style={{
                            padding: "8px 12px",
                            background: "rgba(0,0,0,0.25)",
                            borderRadius: "6px",
                            border: "1px solid rgba(255,255,255,0.05)"
                          }}>
                            <div style={{ fontSize: "0.8rem", color: "#fff" }}>{ans.content}</div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px", fontSize: "0.7rem", color: "#94a3b8" }}>
                              <span>By {author ? author.name : "Unknown"}</span>
                              <button
                                onClick={() => handleUpvoteAnswer(answeringQuestionId, ans.id)}
                                style={{
                                  fontSize: "0.75rem",
                                  padding: "2px 8px",
                                  background: "#e2e8f0",
                                  color: "#0f172a",
                                  border: "none",
                                  borderRadius: "4px",
                                  cursor: "pointer",
                                  fontWeight: "bold",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "4px"
                                }}
                              >
                                <span>▲ Upvote</span>
                                <span style={{ background: "#cbd5e1", padding: "1px 4px", borderRadius: "3px", fontSize: "0.65rem" }}>{ans.upvotes}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

              </div>
            ) : (
              <div style={{ fontSize: "0.8rem", color: "#64748b", textAlign: "center" }}>
                Select a question from the feed or expert panel to manage answers.
              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
}
