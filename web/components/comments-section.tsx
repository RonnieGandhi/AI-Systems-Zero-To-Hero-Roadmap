"use client";

import React, { useState, useEffect, useRef } from "react";
import { MessageSquare, ChevronDown, ChevronUp, Reply, CornerDownRight, UserCircle2 } from "lucide-react";
import Link from "@/components/link";
import { usePathname } from "next/navigation";

interface UserStats {
  name?: string;
  username?: string;
  image_url?: string;
  created_at?: string;
  totalSolved?: number;
  sysDesignSolved?: number;
  mcSolved?: number;
  tier?: string;
  badge?: string;
}

interface UserInfo {
  id: string;
  name: string;
  username: string;
  image_url: string;
  stats?: UserStats;
}

interface Comment {
  id: string;
  content: string;
  upvotes: number;
  created_at: string;
  parent_id: string | null;
  users: UserInfo;
}

interface CommentsSectionProps {
  articleUrl?: string; // Optional override, defaults to current pathname
}

function UserHoverCard({
  user,
  children,
}: {
  user: UserInfo;
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleMouseEnter = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      setIsOpen(true);
    }, 200);
  };

  const handleMouseLeave = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      setIsOpen(false);
    }, 200);
  };

  const stats = user.stats;
  const username = user.username || "anonymous";
  const name = user.name || username;
  const joinedYear = stats?.created_at ? new Date(stats.created_at).getFullYear() : 2026;

  return (
    <div
      className="relative inline-block"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}

      {isOpen && (
        <div className="absolute bottom-full left-0 mb-2 z-50 w-72 p-4 rounded-2xl bg-[var(--bg-panel)] border border-[var(--line)] shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150 text-left pointer-events-auto">
          <div>
            {/* Header: Avatar, Name, Username, Rank */}
            <div className="flex items-start gap-3">
              <div className="relative shrink-0">
                {user.image_url ? (
                  <img
                    src={user.image_url}
                    alt={name}
                    className="w-12 h-12 rounded-full object-cover border-2 border-[var(--accent-2)] shadow-md"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[color-mix(in_srgb,var(--fg),transparent_92%)] text-[var(--muted)] flex items-center justify-center border-2 border-[var(--line)] shadow-md">
                    <UserCircle2 className="w-8 h-8" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm text-[var(--fg)] truncate">
                  {name}
                </div>
                <div className="text-xs text-[var(--muted)] truncate mb-1">
                  @{username}
                </div>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[color-mix(in_srgb,var(--accent-2),transparent_85%)] text-[var(--accent-2)] border border-[color-mix(in_srgb,var(--accent-2),transparent_70%)] shadow-sm">
                  {stats?.badge || stats?.tier || "🌱 Novice"}
                </span>
              </div>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[color-mix(in_srgb,var(--line),transparent_50%)] text-center">
              <div className="bg-[color-mix(in_srgb,var(--fg),transparent_97%)] p-2 rounded-xl border border-[color-mix(in_srgb,var(--line),transparent_60%)]">
                <div className="text-sm font-extrabold text-[var(--fg)]">
                  {stats?.totalSolved ?? 0}
                </div>
                <div className="text-[10px] text-[var(--muted)] font-medium">Solved</div>
              </div>

              <div className="bg-[color-mix(in_srgb,var(--fg),transparent_97%)] p-2 rounded-xl border border-[color-mix(in_srgb,var(--line),transparent_60%)]">
                <div className="text-sm font-extrabold text-[var(--accent-2)]">
                  {stats?.sysDesignSolved ?? 0}
                </div>
                <div className="text-[10px] text-[var(--muted)] font-medium">HLD</div>
              </div>

              <div className="bg-[color-mix(in_srgb,var(--fg),transparent_97%)] p-2 rounded-xl border border-[color-mix(in_srgb,var(--line),transparent_60%)]">
                <div className="text-sm font-extrabold text-[var(--fg)]">
                  {stats?.mcSolved ?? 0}
                </div>
                <div className="text-[10px] text-[var(--muted)] font-medium">LLD</div>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2 border-t border-[color-mix(in_srgb,var(--line),transparent_70%)] flex items-center justify-between text-xs">
              <span className="text-[11px] text-[var(--muted)]">Joined {joinedYear}</span>
              <Link
                href={`/profile/${username}`}
                className="font-semibold text-[var(--accent-2)] hover:underline flex items-center gap-1 text-[11px]"
              >
                View Profile &rarr;
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CommentsSection({ articleUrl }: CommentsSectionProps) {
  const pathname = usePathname();
  const activeUrl = articleUrl || pathname;

  const [comments, setComments] = useState<Comment[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [newComment, setNewComment] = useState("");
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expandedReplies, setExpandedReplies] = useState<Record<string, boolean>>({});
  const [isOpen, setIsOpen] = useState(true);

  const containerRef = useRef<HTMLDivElement>(null);
  const fetchedUrlRef = useRef<string | null>(null);
  const [visibleUrl, setVisibleUrl] = useState<string | null>(null);

  // Defer fetching comments until the discussion section is near the viewport
  useEffect(() => {
    if (!activeUrl || visibleUrl === activeUrl) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      const id = window.setTimeout(() => setVisibleUrl(activeUrl), 0);
      return () => window.clearTimeout(id);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleUrl(activeUrl);
          observer.disconnect();
        }
      },
      { rootMargin: "300px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [activeUrl, visibleUrl]);

  useEffect(() => {
    if (!activeUrl || visibleUrl !== activeUrl || fetchedUrlRef.current === activeUrl) return;
    fetchedUrlRef.current = activeUrl;

    let cancelled = false;
    let completed = false;
    (async () => {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/comments?url=${encodeURIComponent(activeUrl)}`);
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (!cancelled && data.success) {
            setComments(data.comments || []);
            completed = true;
          }
        }
      } catch (err) {
        console.error("Failed to fetch comments:", err);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (!completed && fetchedUrlRef.current === activeUrl) {
        fetchedUrlRef.current = null;
      }
    };
  }, [activeUrl, visibleUrl]);

  const toggleReplies = (commentId: string) => {
    setExpandedReplies((prev) => ({
      ...prev,
      [commentId]: !prev[commentId],
    }));
  };

  const submitComment = async (parentId: string | null, content: string) => {
    if (!content.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: activeUrl,
          content,
          parent_id: parentId,
        }),
      });

      const data = await res.json();
      if (data.success && data.comment) {
        setComments((prev) => [...prev, data.comment]);
        if (parentId) {
          setReplyingTo(null);
          setReplyContent("");
          setExpandedReplies((prev) => ({ ...prev, [parentId]: true }));
        } else {
          setNewComment("");
        }
      } else if (res.status === 401) {
        alert("Please log in to leave a comment.");
      } else {
        alert("Error posting comment: " + (data.message || "Unknown error"));
      }
    } catch (err) {
      console.error("Error posting comment:", err);
      alert("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const rootComments = comments.filter((c) => !c.parent_id);
  const replies = comments.filter((c) => c.parent_id);

  const getRepliesFor = (parentId: string) => replies.filter((r) => r.parent_id === parentId);

  return (
    <div ref={containerRef} className="mt-8 border border-[var(--line)] rounded-xl bg-[var(--bg-panel)] shadow-sm overflow-hidden">
      <button
        type="button"
        className={`w-full p-4 sm:p-5 bg-[color-mix(in_srgb,var(--fg),transparent_98%)] text-left ${isOpen ? "border-b border-[var(--line)]" : ""}`}
        onClick={() => setIsOpen((value) => !value)}
        aria-expanded={isOpen}
        aria-controls="discussion-content"
      >
        <div className="flex items-center gap-3">
          <div
            style={{ width: "40px", height: "40px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
            className="bg-[rgba(12,143,139,0.12)] text-[var(--accent-2)] rounded-lg shadow-inner ring-1 ring-[rgba(12,143,139,0.05)]"
          >
            <MessageSquare size={20} strokeWidth={2} />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-[var(--fg)] !m-0 text-base">
              <span className="prose-section-title">Discussion</span>
            </h3>
            <p className="text-sm text-[var(--muted)] m-0">
              Share your thoughts, ask questions, or help others.
            </p>
          </div>
          {isOpen ? (
            <ChevronUp className="shrink-0 text-[var(--muted)]" size={20} aria-hidden="true" />
          ) : (
            <ChevronDown className="shrink-0 text-[var(--muted)]" size={20} aria-hidden="true" />
          )}
        </div>
      </button>

      {/* Main Discussion Content */}
      <div id="discussion-content" className="p-4 sm:p-5 bg-[color-mix(in_srgb,var(--bg),transparent_50%)]" hidden={!isOpen}>
        {/* Main Comment Input */}
        <div className="mb-8">
          <div className="flex gap-3">
            <div className="flex-1">
              <textarea
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="What are your thoughts?"
                className="w-full min-h-[100px] p-3 text-sm bg-[color-mix(in_srgb,var(--fg),transparent_97%)] text-[var(--fg)] border border-[color-mix(in_srgb,var(--fg),transparent_90%)] rounded-lg focus:ring-1 focus:ring-[var(--accent-2)] focus:border-[var(--accent-2)] outline-none resize-y placeholder-[var(--muted)] placeholder:opacity-70 transition-all shadow-inner hover:border-[color-mix(in_srgb,var(--fg),transparent_80%)]"
              />
              <div className="mt-2 flex justify-end">
                <button
                  onClick={() => submitComment(null, newComment)}
                  disabled={isSubmitting || !newComment.trim()}
                  className="px-4 py-2 text-[0.85rem] font-semibold text-[var(--bg)] bg-[var(--accent)] border border-transparent rounded-xl hover:bg-transparent hover:border-[var(--accent)] hover:text-[var(--accent)] hover:shadow-[0_0_15px_rgba(12,143,139,0.3)] transition-all duration-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer flex items-center gap-2"
                >
                  {isSubmitting ? "Posting..." : "Post Comment"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Comments List */}
        <div className="space-y-6">
          {isLoading && (
            <div className="text-center py-8 text-[var(--muted)] text-sm animate-pulse">
              Loading comments...
            </div>
          )}

          {!isLoading && comments.length === 0 && (
            <div className="text-center py-12 px-4 rounded-xl border border-dashed border-[var(--line)] bg-[var(--bg-panel)]">
              <div style={{ display: "flex", justifyContent: "center", marginBottom: "12px" }}>
                <MessageSquare size={32} strokeWidth={2} className="text-[color-mix(in_srgb,var(--muted),transparent_50%)]" />
              </div>
              <p className="text-[var(--muted)] text-sm">No comments yet. Be the first to start the discussion!</p>
            </div>
          )}

          {rootComments.map((comment) => {
            const commentReplies = getRepliesFor(comment.id);
            const hasReplies = commentReplies.length > 0;
            const isRepliesExpanded = Boolean(expandedReplies[comment.id]);

            return (
              <div key={comment.id} className="group pb-4 border-b border-[color-mix(in_srgb,var(--line),transparent_60%)] last:border-0">
                <CommentItem comment={comment} />

                {/* Reply Action */}
                <div className="ml-11 mt-2 flex items-center gap-4">
                  <button
                    onClick={() => setReplyingTo(replyingTo === comment.id ? null : comment.id)}
                    className="flex items-center gap-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--accent-2)] transition-colors"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    Reply
                  </button>
                </div>

                {/* Reply Input Form */}
                {replyingTo === comment.id && (
                  <div className="ml-11 mt-3 mb-4 flex gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="flex-1">
                      <textarea
                        autoFocus
                        value={replyContent}
                        onChange={(e) => setReplyContent(e.target.value)}
                        placeholder={`Replying to ${comment.users.name || comment.users.username}...`}
                        className="w-full min-h-[80px] p-3 text-sm bg-[color-mix(in_srgb,var(--fg),transparent_97%)] text-[var(--fg)] border border-[color-mix(in_srgb,var(--fg),transparent_90%)] rounded-lg focus:ring-1 focus:ring-[var(--accent-2)] focus:border-[var(--accent-2)] outline-none resize-y placeholder-[var(--muted)] placeholder:opacity-70 transition-all shadow-inner"
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyContent("");
                          }}
                          className="px-3 py-1.5 hover:bg-[color-mix(in_srgb,var(--fg),transparent_90%)] text-[var(--muted)] text-xs font-medium rounded-md transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => submitComment(comment.id, replyContent)}
                          disabled={isSubmitting || !replyContent.trim()}
                          className="px-3 py-1.5 bg-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--fg),transparent_20%)] text-[var(--bg)] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium rounded-md transition-colors"
                        >
                          {isSubmitting ? "Replying..." : "Reply"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* YouTube-style Show/Hide Replies Toggle */}
                {hasReplies && (
                  <div className="ml-11 mt-2">
                    <button
                      onClick={() => toggleReplies(comment.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-2)] hover:underline focus:outline-none transition-colors"
                    >
                      {isRepliesExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          Hide {commentReplies.length} {commentReplies.length === 1 ? "reply" : "replies"}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          Show {commentReplies.length} {commentReplies.length === 1 ? "reply" : "replies"}
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Nested Replies Thread (Collapsible) */}
                {hasReplies && isRepliesExpanded && (
                  <div className="ml-5 pl-5 border-l-2 border-[color-mix(in_srgb,var(--accent-2),transparent_70%)] mt-3 space-y-4 animate-in fade-in duration-200">
                    {commentReplies.map((reply) => (
                      <div key={reply.id} className="relative">
                        <CornerDownRight className="w-4 h-4 text-[color-mix(in_srgb,var(--muted),transparent_40%)] absolute -left-[27px] top-3" />
                        <CommentItem comment={reply} isReply />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CommentItem({ comment, isReply = false }: { comment: Comment; isReply?: boolean }) {
  const date = new Date(comment.created_at).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const username = comment.users.username || "anonymous";

  return (
    <div className="flex gap-3">
      {/* Avatar & Profile Link with Zero-Latency UserHoverCard */}
      <UserHoverCard user={comment.users}>
        <Link href={`/profile/${username}`} className="relative shrink-0 group/avatar block">
          {comment.users.image_url ? (
            <img
              src={comment.users.image_url}
              alt={comment.users.name || username}
              className={`rounded-full object-cover border border-[var(--line)] transition-transform group-hover/avatar:scale-105 ${isReply ? "w-8 h-8" : "w-10 h-10"}`}
            />
          ) : (
            <div className={`rounded-full bg-[color-mix(in_srgb,var(--fg),transparent_95%)] text-[var(--muted)] flex items-center justify-center border border-[var(--line)] transition-transform group-hover/avatar:scale-105 ${isReply ? "w-8 h-8" : "w-10 h-10"}`}>
              <UserCircle2 className="w-2/3 h-2/3" />
            </div>
          )}
        </Link>
      </UserHoverCard>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 mb-1 flex-wrap">
          <UserHoverCard user={comment.users}>
            <Link
              href={`/profile/${username}`}
              className="font-medium text-sm text-[var(--fg)] hover:text-[var(--accent-2)] hover:underline transition-colors truncate block"
            >
              {comment.users.name || username}
            </Link>
          </UserHoverCard>

          <span className="text-xs text-[color-mix(in_srgb,var(--muted),transparent_20%)] truncate">
            @{username}
          </span>
          <span className="text-[10px] text-[color-mix(in_srgb,var(--muted),transparent_40%)] ml-auto sm:ml-0">
            {date}
          </span>
        </div>
        <p className="text-sm text-[color-mix(in_srgb,var(--fg),transparent_10%)] leading-relaxed whitespace-pre-wrap break-words">
          {comment.content}
        </p>
      </div>
    </div>
  );
}
