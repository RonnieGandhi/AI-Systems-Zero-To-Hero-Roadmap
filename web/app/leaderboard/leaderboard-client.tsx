"use client";

import { useState, useEffect } from "react";
import Link from "@/components/link";

export interface LeaderboardUser {
  id: string;
  name: string;
  username: string;
  image_url: string;
  xp_score: number;
  weekly_xp_score: number;
  stats: {
    badge: string;
    sysDesignSolved: number;
    mcSolved: number;
    aiSolved: number;
  };
}

function getAvatarUrl(user?: LeaderboardUser | null): string {
  if (user?.image_url && user.image_url.trim().length > 0) {
    return user.image_url;
  }
  const name = user?.name || "User";
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`;
}

interface LeaderboardClientProps {
  allTimeUsers: LeaderboardUser[];
  weeklyUsers: LeaderboardUser[];
}

export function LeaderboardClient({ allTimeUsers, weeklyUsers }: LeaderboardClientProps) {
  const [timeframe, setTimeframe] = useState<"weekly" | "all-time">("weekly");
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [showXpInfo, setShowXpInfo] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("tdr_user");
    if (stored) {
      try {
        setCurrentUser(JSON.parse(stored));
      } catch (e) { }
    }
  }, []);

  const currentList = timeframe === "weekly" ? weeklyUsers : allTimeUsers;
  const top3 = currentList.slice(0, 3);
  const rest = currentList.slice(3);

  // Find current user's rank
  let myRank = -1;
  let myData: LeaderboardUser | null = null;
  if (currentUser) {
    const idx = currentList.findIndex(u => u.username === currentUser.username);
    if (idx !== -1) {
      myRank = idx + 1;
      myData = currentList[idx];
    }
  }

  return (
    <div className="w-full flex flex-col items-center min-h-screen bg-[var(--bg)] pb-24">
      {/* Header & Toggle */}
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-8 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold text-[var(--fg)] flex items-center gap-3">
              <span role="img" aria-label="trophy">🏆</span> Leaderboard
            </h1>
            <p className="text-[var(--text-secondary)] mt-2">Ranked by Total XP. Complete deeper dives to earn more XP.</p>
          </div>

          <div className="flex bg-[var(--bg-panel)] border border-[var(--line)] rounded-lg p-1 shrink-0">
            <button
              onClick={() => setTimeframe("weekly")}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${timeframe === "weekly" ? "bg-[var(--primary)] text-white shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
            >
              This Week
            </button>
            <button
              onClick={() => setTimeframe("all-time")}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${timeframe === "all-time" ? "bg-[var(--primary)] text-white shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
            >
              All Time
            </button>
          </div>
        </div>

        <button
          onClick={() => setShowXpInfo(!showXpInfo)}
          className="text-sm text-[var(--primary)] font-medium self-start hover:underline flex items-center gap-1"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path></svg>
          How is XP calculated?
        </button>

        {showXpInfo && (
          <div className="bg-[var(--bg-panel)] border border-[var(--primary)]/30 rounded-xl p-4 text-sm text-[var(--text-secondary)] animate-in fade-in slide-in-from-top-2">
            <p className="mb-2"><strong className="text-[var(--fg)]">Experience Points (XP)</strong> reward high-quality learning, not just rushing through content.</p>
            <ul className="list-disc pl-5 space-y-1">
              <li><strong>What Counts:</strong> XP is earned from System Design and Machine Coding problems and AI stack topics (not core concepts or design patterns).</li>
              <li><strong>Time & Depth:</strong> You earn ~10 XP per minute of active reading, capped at 30 minutes per problem (minimum 15 XP per solved problem).</li>
              <li><strong>Difficulty Multipliers:</strong> Medium problems give 1.5x XP. Hard/Staff problems give 2.0x XP.</li>
              <li><strong>AI Stack Topics:</strong> The first chapter of each track gives 1.0x XP, the last gives 2.0x and the rest give 1.5x.</li>
            </ul>
          </div>
        )}
      </div>

      {/* Podium */}
      {top3.length > 0 && (
        <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 mb-12 flex justify-center items-end gap-2 sm:gap-6 h-64">
          {/* Rank 2 (Silver) */}
          {top3[1] && (
            <div className="flex flex-col items-center w-1/3 max-w-[140px]">
              <Link href={`/profile/${top3[1].username}`} className="relative mb-3 group block">
                <img src={getAvatarUrl(top3[1])} alt={top3[1].name} className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-4 border-gray-300 shadow-[0_0_15px_rgba(209,213,219,0.5)] object-cover bg-white transition-transform group-hover:scale-105" />
                <div className="absolute -bottom-2 -right-2 bg-gray-300 text-gray-800 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm border-2 border-[var(--bg)]">2</div>
              </Link>
              <div className="text-center bg-[color-mix(in_srgb,var(--line),transparent_70%)] border border-gray-300/30 rounded-t-lg w-full pt-4 pb-2 px-2 h-24">
                <Link href={`/profile/${top3[1].username}`} className="text-xs sm:text-sm font-bold text-[var(--fg)] truncate w-full block hover:underline hover:text-[var(--primary)]">
                  {top3[1].name}
                </Link>
                <div className="text-[10px] sm:text-xs text-[var(--primary)] font-semibold mt-1">{timeframe === 'weekly' ? top3[1].weekly_xp_score : top3[1].xp_score} XP</div>
              </div>
            </div>
          )}

          {/* Rank 1 (Gold) */}
          {top3[0] && (
            <div className="flex flex-col items-center w-1/3 max-w-[160px] z-10">
              <Link href={`/profile/${top3[0].username}`} className="relative mb-3 group block">
                <div className="absolute -inset-1 bg-gradient-to-r from-yellow-300 to-yellow-600 rounded-full blur opacity-50"></div>
                <img src={getAvatarUrl(top3[0])} alt={top3[0].name} className="relative w-20 h-20 sm:w-28 sm:h-28 rounded-full border-4 border-yellow-400 shadow-[0_0_25px_rgba(250,204,21,0.6)] object-cover bg-white transition-transform group-hover:scale-105" />
                <div className="absolute -bottom-2 -right-2 bg-gradient-to-br from-yellow-300 to-yellow-600 text-yellow-950 w-10 h-10 rounded-full flex items-center justify-center font-bold text-lg border-2 border-[var(--bg)] shadow-sm">1</div>
              </Link>
              <div className="text-center bg-[color-mix(in_srgb,var(--line),transparent_70%)] border border-yellow-400/30 rounded-t-xl w-full pt-4 pb-2 px-2 h-32">
                <Link href={`/profile/${top3[0].username}`} className="text-sm sm:text-base font-bold text-[var(--fg)] truncate w-full block hover:underline hover:text-yellow-500">
                  {top3[0].name}
                </Link>
                <div className="text-xs sm:text-sm text-yellow-600 font-bold mt-1">{timeframe === 'weekly' ? top3[0].weekly_xp_score : top3[0].xp_score} XP</div>
              </div>
            </div>
          )}

          {/* Rank 3 (Bronze) */}
          {top3[2] && (
            <div className="flex flex-col items-center w-1/3 max-w-[140px]">
              <Link href={`/profile/${top3[2].username}`} className="relative mb-3 group block">
                <img src={getAvatarUrl(top3[2])} alt={top3[2].name} className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-4 border-orange-400 shadow-[0_0_15px_rgba(251,146,60,0.4)] object-cover bg-white transition-transform group-hover:scale-105" />
                <div className="absolute -bottom-2 -right-2 bg-gradient-to-br from-orange-300 to-orange-500 text-orange-950 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm border-2 border-[var(--bg)]">3</div>
              </Link>
              <div className="text-center bg-[color-mix(in_srgb,var(--line),transparent_70%)] border border-orange-400/30 rounded-t-lg w-full pt-4 pb-2 px-2 h-20">
                <Link href={`/profile/${top3[2].username}`} className="text-xs sm:text-sm font-bold text-[var(--fg)] truncate w-full block hover:underline hover:text-orange-400">
                  {top3[2].name}
                </Link>
                <div className="text-[10px] sm:text-xs text-[var(--primary)] font-semibold mt-1">{timeframe === 'weekly' ? top3[2].weekly_xp_score : top3[2].xp_score} XP</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ranks Table */}
      <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 flex flex-col gap-3">
        {rest.map((user, i) => {
          const rank = i + 4; // Start from 4
          const stats = user.stats;

          return (
            <div key={user.id} className={`flex items-center gap-4 bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl p-3 sm:p-4 hover:border-[var(--primary)]/50 transition-colors ${user.username === currentUser?.username ? 'ring-2 ring-[var(--primary)] border-transparent' : ''}`}>
              <div className="w-8 text-center font-bold text-lg text-[var(--muted)] shrink-0">{rank}</div>
              <Link href={`/profile/${user.username}`} className="shrink-0 group/avatar block">
                <img src={getAvatarUrl(user)} alt={user.name} className="w-10 h-10 sm:w-12 sm:h-12 rounded-full object-cover bg-white shrink-0 border border-[var(--line)] transition-transform group-hover/avatar:scale-105" />
              </Link>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Link href={`/profile/${user.username}`} className="font-semibold text-sm sm:text-base text-[var(--fg)] truncate hover:underline hover:text-[var(--primary)]">
                    {user.name}
                  </Link>
                </div>
                <div className="text-xs text-[var(--muted)] flex items-center gap-2 mt-0.5">
                  <span>HLD: {stats.sysDesignSolved}</span>
                  <span className="w-1 h-1 rounded-full bg-[var(--line)]"></span>
                  <span>LLD: {stats.mcSolved}</span>
                  {stats.aiSolved > 0 ? (
                    <>
                      <span className="w-1 h-1 rounded-full bg-[var(--line)]"></span>
                      <span>AI: {stats.aiSolved}</span>
                    </>
                  ) : null}
                </div>
              </div>
              <div className="font-bold text-sm sm:text-lg text-[var(--primary)] shrink-0 text-right">
                {timeframe === 'weekly' ? user.weekly_xp_score : user.xp_score} <span className="text-xs font-medium text-[var(--muted)]">XP</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Sticky "Me" Footer */}
      {currentUser && myData && myRank > 3 && (
        <div className="fixed bottom-0 left-0 right-0 p-4 z-50 pointer-events-none">
          <div className="max-w-4xl mx-auto w-full flex justify-center">
            <div className="bg-[var(--bg-panel)] border border-[var(--primary)] shadow-[0_0_20px_rgba(0,0,0,0.1)] rounded-xl p-3 sm:p-4 flex items-center gap-4 w-full pointer-events-auto shadow-2xl relative overflow-hidden backdrop-blur-md">
              <div className="absolute inset-0 bg-gradient-to-r from-[var(--primary)]/10 to-transparent pointer-events-none"></div>

              <div className="w-8 text-center font-bold text-lg text-[var(--primary)] shrink-0">#{myRank}</div>
              <Link href={`/profile/${myData.username}`} className="shrink-0 group/avatar block z-10">
                <img src={getAvatarUrl(myData)} alt={myData.name} className="w-10 h-10 sm:w-12 sm:h-12 rounded-full object-cover bg-white shrink-0 border-2 border-[var(--primary)] transition-transform group-hover/avatar:scale-105" />
              </Link>
              <div className="flex-1 min-w-0 z-10">
                <Link href={`/profile/${myData.username}`} className="font-semibold text-sm sm:text-base text-[var(--fg)] truncate hover:underline hover:text-[var(--primary)] block">
                  You
                </Link>
                <div className="text-xs text-[var(--muted)] flex items-center gap-2 mt-0.5">
                  Keep going! Complete a problem to climb the ranks.
                </div>
              </div>
              <div className="font-bold text-sm sm:text-lg text-[var(--primary)] shrink-0 text-right z-10">
                {timeframe === 'weekly' ? myData.weekly_xp_score : myData.xp_score} <span className="text-xs font-medium text-[var(--muted)]">XP</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
