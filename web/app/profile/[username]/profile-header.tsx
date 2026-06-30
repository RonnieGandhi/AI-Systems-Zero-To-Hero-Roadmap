"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

interface ProfileHeaderProps {
  user: {
    id: string;
    name: string;
    username: string;
    image_url: string;
    created_at: string;
  };
  tier: string;
}

export function ProfileHeader({ user, tier }: ProfileHeaderProps) {
  const router = useRouter();
  const [isOwner, setIsOwner] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editUsername, setEditUsername] = useState(user.username);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("tdr_user");
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && (parsed.username === user.username || parsed.id === user.id)) {
          setIsOwner(true);
        }
      } catch (e) { }
    }
  }, [user]);

  const handleSave = async () => {
    setError("");
    setIsSaving(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: editUsername }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.message || "Failed to update username");
        setIsSaving(false);
        return;
      }

      // Update local storage so Header matches
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        const parsed = JSON.parse(stored);
        parsed.username = data.username;
        localStorage.setItem("tdr_user", JSON.stringify(parsed));
      }

      setIsEditing(false);
      setIsSaving(false);

      // Navigate to new route to reflect changes
      if (data.username !== user.username) {
        router.push(`/profile/${data.username}`);
      } else {
        router.refresh();
      }
    } catch (err) {
      setError("Network error");
      setIsSaving(false);
    }
  };

  const joinDate = new Date(user.created_at).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric"
  });

  return (
    <div className="flex flex-col md:flex-row items-center md:items-start gap-8 bg-[color-mix(in_srgb,var(--line),transparent_70%)] border border-[var(--line)] p-8 sm:p-10 rounded-2xl w-full relative overflow-hidden">
      {/* Decorative background element */}
      <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 bg-[var(--primary)] opacity-5 blur-[100px] pointer-events-none rounded-full"></div>

      {/* Avatar */}
      <div className="shrink-0 relative z-10">
        <img
          src={user.image_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=random`}
          alt={user.name}
          className="w-32 h-32 sm:w-40 sm:h-40 rounded-full border-4 border-[var(--bg-panel)] shadow-xl"
          referrerPolicy="no-referrer"
        />
      </div>

      {/* Info */}
      <div className="flex-1 text-center md:text-left flex flex-col justify-center min-h-[160px] relative z-10 w-full mt-4 md:mt-0">
        <h1 className="text-3xl sm:text-4xl font-bold text-[var(--fg)] tracking-tight">{user.name}</h1>

        {isEditing ? (
          <div className="mt-4 flex flex-wrap items-center justify-center md:justify-start gap-2 w-full">
            <div className="flex items-center flex-1 min-w-[200px] max-w-sm">
              <span className="bg-[var(--bg-panel)] border border-[var(--line)] border-r-0 text-[var(--muted)] px-3 py-2 rounded-l-lg text-sm font-medium">@</span>
              <input
                type="text"
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="flex-1 bg-[var(--bg-panel)] border border-[var(--line)] text-[var(--fg)] px-3 py-2 text-sm outline-none focus:border-[var(--primary)] transition-colors rounded-r-lg min-w-0"
                maxLength={20}
                autoFocus
                placeholder="Username"
              />
            </div>
            <div className="flex items-center gap-2 mt-2 sm:mt-0">
              <button
                onClick={handleSave}
                disabled={isSaving || editUsername === user.username}
                className="px-4 py-2 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[color-mix(in_srgb,var(--primary),black_10%)] disabled:opacity-50 disabled:hover:bg-[var(--primary)] transition-colors shadow-sm"
              >
                {isSaving ? "Saving..." : "Save"}
              </button>
              <button
                onClick={() => { setIsEditing(false); setEditUsername(user.username); setError(""); }}
                className="px-4 py-2 bg-[var(--bg-panel)] border border-[var(--line)] text-[var(--fg)] rounded-lg text-sm font-medium hover:bg-[var(--bg-panel-hover)] transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-col sm:flex-row items-center justify-center md:justify-start gap-3">
            <p className="text-[var(--muted)] font-mono text-sm bg-[var(--bg-panel)] border border-[var(--line)] px-3 py-1 rounded-md">@{user.username}</p>
            {isOwner && (
              <button
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 bg-[var(--bg-panel)] border border-[var(--line)] rounded-md text-[var(--muted)] hover:text-[var(--primary)] hover:border-[var(--primary)] transition-all"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
                Edit Profile
              </button>
            )}
          </div>
        )}

        {error && <p className="text-red-400 text-xs mt-2 font-medium bg-red-400/10 px-3 py-1 rounded w-fit mx-auto md:mx-0 border border-red-400/20">{error}</p>}

        <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-4">
          {/* <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)] text-sm font-bold shadow-sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20"></path><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>
            {tier}
          </span> */}

          <span className="text-[var(--muted)] text-sm flex items-center gap-1.5 font-medium">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
            Joined {joinDate}
          </span>
        </div>
      </div>
    </div>
  );
}
