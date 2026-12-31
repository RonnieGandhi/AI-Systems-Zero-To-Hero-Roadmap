"use client";

import { useEffect, useRef, useState } from "react";
import { mergeProgressMaps } from "@/lib/progress-utils";
import { TRACK_STORAGE_KEYS } from "@/lib/tracks";

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    google?: any;
    __google_gis_initialized__?: boolean;
  }
}

export function GoogleOneTap() {
  const [user, setUser] = useState<{ id: string; name: string; email: string; picture: string } | null>(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        try {
          return JSON.parse(stored);
        } catch {
          localStorage.removeItem("tdr_user");
        }
      }
    }
    return null;
  });

  const userId = user?.id ?? null;
  const syncedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    function initGoogleOneTap() {
      if (userId) return; // Already authenticated, do not prompt again

      // Clear Google One Tap cooldown cookie on localhost to make local testing smooth and bypass 24h lockout
      if (typeof window !== "undefined" && window.location.hostname === "localhost") {
        document.cookie = "g_state=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
      }

      if (!window.google?.accounts?.id) {
        console.warn("Google Identity Services SDK failed to load.");
        return;
      }

      // Default to the official demo OAuth client ID if local env isn't defined yet
      const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";
      try {
        if (!window.__google_gis_initialized__) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response: { credential: string }) => {
              // Send the credential token to our native Next.js API Route Handler
              try {
                const res = await fetch("/api/auth/google", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ credential: response.credential }),
                });
                const data = await res.json();
                if (data.success) {
                  setUser(data.user);
                  localStorage.setItem("tdr_user", JSON.stringify(data.user));
                  window.dispatchEvent(new Event("tdr-auth-change"));
                } else {
                  console.error("Backend auth failed:", data.message);
                }
              } catch (err) {
                console.error("Failed to connect to authentication backend:", err);
              }
            },
            auto_select: false,
            cancel_on_tap_outside: false,
            use_fedcm_for_prompt: false, // Bypass buggy browser-native FedCM on localhost and use classic rock-solid iframe prompt
          });
          window.__google_gis_initialized__ = true;
        }
 
        // Display the One Tap prompt, catching skip events silently to maintain a pristine, log-free console
        window.google.accounts.id.prompt(() => {});
      } catch (e) {
        // We only keep the fatal initialization catch as an expected developer warning
        console.error("Error initializing Google One Tap:", e);
      }
    }

    // 1. Listen for manual logout events from the header/other components
    const handleAuthChange = () => {
      const stored = localStorage.getItem("tdr_user");
      if (!stored) {
        syncedUserIdRef.current = null;
        setUser(null);
      } else {
        try {
          const parsed = JSON.parse(stored);
          setUser((prev) => (prev && JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed));
        } catch {
          syncedUserIdRef.current = null;
          setUser(null);
        }
      }
    };
    window.addEventListener("tdr-auth-change", handleAuthChange);

    // 2. Inject the Google Identity Services script if not already present
    if (document.getElementById("google-gis-script")) {
      initGoogleOneTap();
    } else {
      const script = document.createElement("script");
      script.id = "google-gis-script";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = () => {
        initGoogleOneTap();
      };
      document.body.appendChild(script);
    }

    return () => {
      window.removeEventListener("tdr-auth-change", handleAuthChange);
    };
  }, [userId]);

  // Trigger cloud sync/merge once per logged-in user ID
  useEffect(() => {
    if (!userId) {
      syncedUserIdRef.current = null;
      return;
    }
    if (syncedUserIdRef.current === userId) return;
    syncedUserIdRef.current = userId;

    async function pullAndMergeProgress(currentUserId: string) {
      try {
        const res = await fetch("/api/progress", {
          headers: {},
        });

        if (syncedUserIdRef.current !== currentUserId) return;

        if (res.status === 401) {
          // Session expired or cookie deleted. Force local logout.
          syncedUserIdRef.current = null;
          localStorage.removeItem("tdr_user");
          window.dispatchEvent(new Event("tdr-auth-change"));
          return;
        }

        const data = await res.json();
        if (syncedUserIdRef.current !== currentUserId) return;

        if (data.success && data.progress) {
          const cloudProgress = data.progress;
          const keys = [
            "hld-progress",
            "hld-starred",
            "hld-notes",
            "hld-core-progress",
            "hld-core-starred",
            "hld-core-notes",
            "machine-coding-problems-progress",
            "machine-coding-problems-starred",
            "machine-coding-problems-notes",
            "machine-coding-patterns-progress",
            "machine-coding-patterns-starred",
            "machine-coding-patterns-notes",
            "technologies-progress",
            "technologies-starred",
            "technologies-notes",
            "playbooks-progress",
            "playbooks-starred",
            "playbooks-notes",
            ...TRACK_STORAGE_KEYS,
            "tdr_study_onboarding_v1",
          ];

          // Check if we already merged local guest data for this logged-in session
          const isSyncMerged = localStorage.getItem("tdr_sync_merged") === "true";

          let localChanged = false;
          let cloudNeedsUpdate = false;
          const mergedProgress: Record<string, any> = {};

          for (const key of keys) {
            const rawLocal = localStorage.getItem(key);
            const localMap = rawLocal ? JSON.parse(rawLocal) : {};
            const cloudMap = cloudProgress[key] || {};

            let mergedMap: Record<string, any> = {};

            if (isSyncMerged) {
              // Standard session load: trust the cloud as the absolute master record!
              // This guarantees that resets, unsolves, and deletes propagate immediately!
              mergedMap = { ...cloudMap };
            } else {
              // Initial login transition: perform union merge of guest data
              mergedMap = { ...cloudMap };

              if (key.endsWith("-progress")) {
                mergedMap = mergeProgressMaps(cloudMap, localMap);
                if (Object.entries(mergedMap).some(([id, val]) => cloudMap[id] !== val)) {
                  cloudNeedsUpdate = true;
                }
              } else if (key.endsWith("-starred")) {
                for (const [itemId, value] of Object.entries(localMap)) {
                  if (value === true && cloudMap[itemId] !== true) {
                    mergedMap[itemId] = true;
                    cloudNeedsUpdate = true;
                  }
                }
              } else if (key.endsWith("-notes")) {
                for (const [itemId, localNote] of Object.entries(localMap)) {
                  const cloudNote = cloudMap[itemId] || "";
                  if (typeof localNote === "string" && localNote.length > cloudNote.length) {
                    mergedMap[itemId] = localNote;
                    cloudNeedsUpdate = true;
                  }
                }
              } else if (key === "tdr_study_onboarding_v1") {
                if (!cloudMap.version && Object.keys(localMap).length > 0) {
                  mergedMap = { ...localMap };
                  cloudNeedsUpdate = true;
                }
              }
            }

            mergedProgress[key] = mergedMap;

            // Update local state if different
            if (JSON.stringify(localMap) !== JSON.stringify(mergedMap)) {
              localStorage.setItem(key, JSON.stringify(mergedMap));
              localChanged = true;
              if (key === "tdr_study_onboarding_v1") {
                window.dispatchEvent(new Event("tdr-study-onboarding-change"));
              }
            }
          }

          if (localChanged) {
            // Instantly notify UI observers to redraw progress circular charts and tables
            window.dispatchEvent(new Event("hld-local-state-updated"));
          }

          // Only push back to Supabase when the initial guest merge actually changed cloud state
          if (cloudNeedsUpdate) {
            const postRes = await fetch("/api/progress", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ progress: mergedProgress }),
            });
            if (postRes.ok) {
              localStorage.setItem("tdr_sync_merged", "true");
            }
          } else {
            localStorage.setItem("tdr_sync_merged", "true");
          }
        }
      } catch (err) {
        console.error("Failed to sync and merge offline-local progress with cloud:", err);
      }
    }

    pullAndMergeProgress(userId);
  }, [userId]);

  // Headless component; UI rendering is delegated to the SiteShell top navbar/header
  return null;
}
