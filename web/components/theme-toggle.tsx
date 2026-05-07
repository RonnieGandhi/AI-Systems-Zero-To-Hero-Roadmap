"use client";

import { useEffect, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

function readInitialTheme(): Theme {
  if (typeof window === "undefined") {
    return "light";
  }

  const stored = window.localStorage.getItem("hld-theme");
  if (stored === "dark" || stored === "light") {
    return stored;
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener("hld-theme-updated", handler);

  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("hld-theme-updated", handler);
  };
}

function emitThemeUpdate(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new Event("hld-theme-updated"));
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readInitialTheme, () => "light");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme(): void {
    const nextTheme: Theme = theme === "light" ? "dark" : "light";
    window.localStorage.setItem("hld-theme", nextTheme);
    emitThemeUpdate();
  }

  return (
    <div className="theme-menu">
      <button
        type="button"
        className={theme === "dark" ? "theme-menu-trigger theme-menu-trigger-dark" : "theme-menu-trigger"}
        onClick={toggleTheme}
        aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        {theme === "dark" ? (
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="theme-icon">
            <path d="M12 3.25a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V4a.75.75 0 0 1 .75-.75Zm0 15a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V19a.75.75 0 0 1 .75-.75Zm8-7a.75.75 0 0 1 .75.75.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5H20Zm-15 0a.75.75 0 0 1 .75.75.75.75 0 0 1-.75.75H3.5a.75.75 0 0 1 0-1.5H5Zm11.01-5.26a.75.75 0 0 1 1.06 0l1.06 1.06a.75.75 0 1 1-1.06 1.06l-1.06-1.06a.75.75 0 0 1 0-1.06Zm-9.07 9.07a.75.75 0 0 1 1.06 0l1.06 1.06a.75.75 0 1 1-1.06 1.06l-1.06-1.06a.75.75 0 0 1 0-1.06Zm10.13 1.06a.75.75 0 0 1 1.06 1.06l-1.06 1.06a.75.75 0 0 1-1.06-1.06l1.06-1.06Zm-9.07-9.07a.75.75 0 0 1 0 1.06L6.88 8.11a.75.75 0 0 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 0ZM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="theme-icon">
            <path d="M14.5 3.5a.75.75 0 0 1 .86.92 7.75 7.75 0 1 0 4.22 10.7.75.75 0 0 1 1.4.54A9.25 9.25 0 1 1 13.95 3.7a.75.75 0 0 1 .55-.2Z" />
          </svg>
        )}
        <span className="theme-hover-label" suppressHydrationWarning>
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </span>
      </button>
    </div>
  );
}
