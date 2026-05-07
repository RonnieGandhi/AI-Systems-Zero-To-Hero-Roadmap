import { useMemo, useSyncExternalStore } from "react";

export type StringMap = Record<string, string>;
export type BooleanMap = Record<string, boolean>;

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

  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("hld-local-state-updated", handler);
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
}

export function useLocalStorageMap<T extends Record<string, unknown>>(key: string): T {
  const raw = useSyncExternalStore(subscribeLocalState, () => readStorageString(key), () => "");
  return useMemo(() => parseMap<T>(raw), [raw]);
}
