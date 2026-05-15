export const title = "Podcast Player";
export const summary = "Design a podcast player supporting episode browsing, subscription management, playback with variable speed, download for offline, and listen history tracking.";
export const category = "Media";
export const difficulty = 3;
export const keyFocus = "State (Play/Pause), Playlists";
export const content = `# Podcast Player

## Problem statement

Design a podcast player supporting episode browsing, subscription management, playback with variable speed, download for offline, and listen history tracking.

## Core entities

- \`Podcast\` with feed URL, episodes list
- \`Episode\` with title, duration, audio URL, \`DownloadStatus\`
- \`Player\` with \`PlayerState\` (IDLE, PLAYING, PAUSED, BUFFERING) and playback position
- \`Subscription\` per user per podcast with notification preference
- \`ListenHistory\` tracking user + episode + completion percentage

## Key design decisions

- **State machine** on \`Player\`: transitions guarded (play from IDLE loads episode; pause only from PLAYING)
- Variable speed playback (0.5×–3×) is a player parameter, not a new state
- Downloaded episodes served from local storage; streaming falls back to remote URL

## Critical interview points

- Resume position: store last position per episode in \`ListenHistory\`; resume on reopen
- New episode notification: feed poller runs on schedule; new episode triggers push to subscribers
- Offline queue: episodes queued for download processed in background with retry on network failure

## Interview checklist

1. Model \`PlayerState\` transitions: IDLE → PLAYING → PAUSED
2. Implement \`play(episode)\` with resume-position lookup
3. Track listen progress; mark complete at 90%+ listened
4. Implement subscription with new-episode notification
5. Background download manager with retry and storage quota check`;
