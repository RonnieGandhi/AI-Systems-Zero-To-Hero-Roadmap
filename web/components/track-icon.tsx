import type { TrackKey } from "@/lib/tracks";

export function TrackIcon({ track, size = 16 }: { track: TrackKey; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {track === "ai-infra" ? (
        <>
          <rect x="5" y="5" width="14" height="14" rx="2" />
          <rect x="9" y="9" width="6" height="6" />
          <path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4" />
        </>
      ) : (
        <>
          <rect x="4" y="8" width="16" height="12" rx="3" />
          <path d="M12 4v4M2 14h2M20 14h2M9 13v2M15 13v2" />
          <circle cx="12" cy="3" r="1" />
        </>
      )}
    </svg>
  );
}
