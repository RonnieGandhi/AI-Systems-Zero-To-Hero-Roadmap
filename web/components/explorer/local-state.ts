import { useMemo, useSyncExternalStore } from "react";
import { TRACK_STORAGE_KEYS } from "@/lib/tracks";

export type StringMap = Record<string, string>;
export type BooleanMap = Record<string, boolean | number>;

function readStorageString(key: string): string {
  if (typeof window === "undefined") {
    return "";
  }

  return window.localStorage.getItem(key) ?? "";
}

function parseMap<T extends Record<string, unknown>>(value: string): T {
  if (!value) {
    return {} as T;
  }

  try {
    return JSON.parse(value) as T;
  } catch {
    return {} as T;
  }
}

function subscribeLocalState(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener("hld-local-state-updated", handler);
  window.addEventListener("popstate", handler);

  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("hld-local-state-updated", handler);
    window.removeEventListener("popstate", handler);
  };
}

export function emitLocalStorageUpdate(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new Event("hld-local-state-updated"));
}

export function saveMap<T extends Record<string, unknown>>(key: string, value: T): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(key, JSON.stringify(value));
  
  const storedUser = window.localStorage.getItem("tdr_user");
  if (storedUser) {
    syncProgressWithCloud();
  } else {
    const hideNudge = window.localStorage.getItem("tdr_hide_sync_nudge") === "true";
    if (!hideNudge) {
      const rawCount = window.localStorage.getItem("tdr_guest_actions") || "0";
      const count = parseInt(rawCount, 10) + 1;
      window.localStorage.setItem("tdr_guest_actions", count.toString());

      const milestones = [5, 10, 20, 35, 50, 75, 100, 150, 200];
      if (milestones.includes(count)) {
        window.dispatchEvent(new Event("tdr-show-login-nudge"));
      }
    }
  }
}

let syncTimeout: NodeJS.Timeout | null = null;

export function syncProgressWithCloud(): void {
  if (typeof window === "undefined") {
    return;
  }

  const storedUser = window.localStorage.getItem("tdr_user");
  if (!storedUser) {
    return; // Not logged in, bypass sync
  }

  let user: any = null;
  try {
    user = JSON.parse(storedUser);
  } catch {
    return;
  }

  if (!user || !user.id) {
    return;
  }

  if (syncTimeout) {
    clearTimeout(syncTimeout);
  }

  // Debounce cloud update by 1.5 seconds to batch multiple rapid state toggles
  syncTimeout = setTimeout(async () => {
    try {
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

      const progressMap: Record<string, any> = {};
      for (const key of keys) {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          try {
            progressMap[key] = JSON.parse(raw);
          } catch {
            progressMap[key] = {};
          }
        }
      }

      const res = await fetch("/api/progress", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ progress: progressMap }),
      });

      if (res.status === 401) {
        // Session expired or cookie deleted. Force local logout.
        window.localStorage.removeItem("tdr_user");
        window.dispatchEvent(new Event("tdr-auth-change"));
      }
    } catch (err) {
      console.error("Failed to sync local progress map to Supabase:", err);
    }
  }, 1500);
}

export function useLocalStorageMap<T extends Record<string, unknown>>(key: string): T {
  const raw = useSyncExternalStore(subscribeLocalState, () => readStorageString(key), () => "");
  return useMemo(() => parseMap<T>(raw), [raw]);
}
