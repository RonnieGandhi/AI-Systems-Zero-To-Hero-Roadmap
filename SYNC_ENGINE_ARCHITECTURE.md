# System Architecture: Offline-First Sync Engine & Growth Funnel

This document outlines the high-performance, cost-optimized, and conversion-friendly **Offline-First Synchronization Engine** and **Progressive Milestone Growth Nudge** architecture implemented on **The Design Round (TDR)**.

---

## 🚀 1. System Overview
The platform employs a **Local-First, Cloud-Synced architecture**. Browser `localStorage` is treated as the primary read/write target, enabling zero-latency interactions. Supabase handles the background persistence layer, enabling cross-device sync and progress protection with **$0 monthly infrastructure overhead** (under 50k MAUs).

```
[User Action: Solve / Star / Note]
              │
              ▼  (0ms Instant UX)
        (localStorage)
              │
              ├─► [Is Logged In?] ──► Yes (Debounced 1.5s) ──► [Background POST Sync]
              │
              └─► [Is Guest?] ──► Increment Counter ──► [Milestone Met? 5, 10, 20...] ──► [Show Login Nudge]
```

---

## 🛡️ 2. Secure Authentication Layer
To ensure synchronization is secure against Insecure Direct Object Reference (IDOR) attacks and session forgery, the sync API employs a strictly validated session mechanism:

1.  **HttpOnly Session Cookies (`tdr_session`)**: 
    During Google Sign-In, the backend verifies the ID Token and returns an encrypted, secure cookie set strictly to `sameSite: "lax"`.
2.  **HMAC Signature Verification**:
    The session cookie contains both the User ID and a cryptographic signature. The backend authenticates requests by verifying the HMAC SHA-256 signature against a private `SESSION_SECRET` before granting access.
3.  **Strict Security Posture**:
    All explicit client headers (like `x-user-id`) are ignored to prevent IDOR vulnerabilities. The API endpoint `/api/progress` relies exclusively on the verified, HttpOnly server-signed cookie.

---

## 🔄 3. State-Machine Sync & Merge Flow
To solve the classic sync resurrection problem (where a deleted or unchecked item on Device 1 is re-checked by the old cache on Device 2), we implemented a **State-Aware Synchronization Loop**:

*   **Flag (`tdr_sync_merged`)**: A browser-level session boolean that tracks whether the guest-to-cloud merge has occurred.
*   **Merge Type A: Guest Onboarding (First Sync)**:
    When a guest user logs in for the first time, `tdr_sync_merged` is `false`. We perform a **Union Merge**:
    *   **Checklists / Stars**: If solved locally OR in the cloud database, mark solved.
    *   **Custom Notes**: We compare local and cloud note strings, preserving the richer (longer) version.
    *   We write the merged master to both the client and Supabase, then set `tdr_sync_merged = true`.
*   **Merge Type B: Active Session Sync (Daily Use)**:
    Once logged in, `tdr_sync_merged` is `true`. **The cloud database is the absolute master record**. If a user unchecks a problem, unstars a pattern, or deletes their progress on Device 1, the change is written to Supabase. When Device 2 refreshes, it overwrites its local storage with the cloud master, propagating unsolves and deletes perfectly!

---

## 📈 4. Progressive Milestone Growth Nudge
To convert guest users into registered members without causing retention loss, we utilize a **Value-First Milestone Flow**:

1.  **Action Thresholds**:
    Instead of gating the very first click, we let guests build "skin in the game." We track cumulative guest actions (toggles, stars, notes) and prompt the Sync Nudge Modal at tighter progressive milestones:
    `Milestones = [5, 10, 20, 35, 50, 75, 100, 150, 200]`
2.  **Sleek Glassmorphic Modal**:
    A backdrop-blurred overlay that floats over the checklist. Inside, it mounts the official, secure **Google Sign-In Button** directly, ensuring a trusted 1-click register loop.
3.  **Temporary vs. Permanent Choices**:
    *   **"Continue as Guest"**: Closes the prompt. The user is nudged again when they hit the next progressive milestone.
    *   **"Don't show this message again" Checkbox**: If checked, `tdr_hide_sync_nudge` is saved as `true` in `localStorage`. The modal is permanently muted forever, maintaining a quiet power-guest experience.

---

## 5. Future-Proof Data Schema
Progress is stored as a single, compressed `JSONB` document inside the `users` table. This eliminates complex relational joins, saves DB storage, and requires **zero future migrations** if new sheets or tags are added to the platform:

```sql
CREATE TABLE IF NOT EXISTS public.users (
    id TEXT PRIMARY KEY,                       -- Google OAuth User ID (sub)
    email TEXT NOT NULL UNIQUE,                -- Verified Google Email Address
    name TEXT,                                 -- Display Name (from Google Profile)
    image_url TEXT,                            -- Avatar/Profile Image URL
    progress JSONB DEFAULT '{}'::jsonb,        -- Unified Offline-First Sync progress map
    last_login_at TIMESTAMPTZ DEFAULT NOW(),   -- Last login timestamp
    created_at TIMESTAMPTZ DEFAULT NOW()       -- Account creation timestamp
);
```

### Inner JSONB Progress Structure:
```json
{
  "hld-progress": { "01-parking-lot": true, "02-api-rate-limiter": true },
  "hld-starred": { "01-parking-lot": true },
  "hld-notes": { "01-parking-lot": "Redis cluster consistent hashing note..." },
  "machine-coding-problems-progress": { "01-parking-lot": true },
  "machine-coding-problems-starred": {},
  "machine-coding-problems-notes": {},
  "machine-coding-patterns-progress": {},
  "machine-coding-patterns-starred": {},
  "machine-coding-patterns-notes": {}
}
```

---

## 📂 6. File Architecture & Event Flow

The progressive milestone login prompt system spans three key files in the workspace:

1.  **Guest Action Tracker**: [local-state.ts](file:///c:/Users/Ronnie%20R%20Gandhi/Documents/HLD-Prep/web/components/explorer/local-state.ts)
    *   *Role*: Tracks and increments guest cumulative progress in local storage.
    *   *Event Trigger*: When a guest user hits one of the cumulative progressive milestones `[5, 10, 20, 35, 50, 75, 100, 150, 200]`, it dispatches a global browser event:
        ```typescript
        window.dispatchEvent(new Event("tdr-show-login-nudge"));
        ```

2.  **Sleek Glassmorphic Modal**: [sync-nudge-modal.tsx](file:///c:/Users/Ronnie%20R%20Gandhi/Documents/HLD-Prep/web/components/sync-nudge-modal.tsx)
    *   *Role*: Listens for `"tdr-show-login-nudge"` on the `window` context.
    *   *Dynamic rendering*: Integrates the official secure Google Identity Services button using `window.google.accounts.id.renderButton` once open.
    *   *Honors Opt-Out*: Updates `tdr_hide_sync_nudge = "true"` in local storage if the user selects the opt-out checkbox, permanently silencing future prompts.
    *   *Auto-Dismiss*: Listens for `"tdr-auth-change"` to instantly hide the modal when the user signs in successfully.

3.  **Global Mount point**: [layout.tsx](file:///c:/Users/Ronnie%20R%20Gandhi/Documents/HLD-Prep/web/app/layout.tsx)
    *   *Role*: Globally registers the `<SyncNudgeModal />` in Next.js inside the main body layout so it is active across all sheets, sub-menus, and problem tags.

