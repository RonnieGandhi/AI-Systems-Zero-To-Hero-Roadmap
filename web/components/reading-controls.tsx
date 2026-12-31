"use client";

import { useEffect, useState } from "react";

const FOCUS_KEY = "reading-focus";
const NAV_KEY = "reading-nav-hidden";
const SIZE_KEY = "reading-size";
const FONT_KEY = "reading-font";
const SIZES = ["s", "m", "l", "xl"] as const;
type Size = (typeof SIZES)[number];

function read(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function readValue(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: boolean | string) {
  try {
    localStorage.setItem(key, typeof value === "string" ? value : value ? "1" : "0");
  } catch {}
}

/** Focus view and side-menu toggles for article pages. Both only flip attributes that CSS reacts to. */
export function ReadingControls() {
  const [focus, setFocus] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [size, setSize] = useState<Size>("m");
  const [sans, setSans] = useState(false);

  useEffect(() => {
    // Saved choices are applied after hydration so server and client markup match.
    const frame = requestAnimationFrame(() => {
      setFocus(read(FOCUS_KEY));
      setNavHidden(read(NAV_KEY));
      const saved = readValue(SIZE_KEY) as Size | null;
      if (saved && SIZES.includes(saved)) setSize(saved);
      setSans(read(FONT_KEY));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-focus", focus);
    root.toggleAttribute("data-nav-hidden", navHidden);
    return () => {
      root.removeAttribute("data-focus");
      root.removeAttribute("data-nav-hidden");
    };
  }, [focus, navHidden]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.text = size;
    root.dataset.font = sans ? "sans" : "serif";
    return () => {
      delete root.dataset.text;
      delete root.dataset.font;
    };
  }, [size, sans]);

  function step(delta: number) {
    const next = SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size) + delta))];
    write(SIZE_KEY, next);
    setSize(next);
  }

  useEffect(() => {
    if (!focus) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setFocus(false);
      write(FOCUS_KEY, false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [focus]);

  return (
    <div className="reading-controls" role="toolbar" aria-label="Reading options">
      <span className="reading-size">
        <button type="button" onClick={() => step(-1)} disabled={size === SIZES[0]} aria-label="Smaller text">
          A−
        </button>
        <button type="button" onClick={() => step(1)} disabled={size === SIZES[SIZES.length - 1]} aria-label="Larger text">
          A+
        </button>
      </span>
      <button
        type="button"
        onClick={() => {
          write(FONT_KEY, !sans);
          setSans(!sans);
        }}
      >
        {sans ? "Serif" : "Sans"}
      </button>
      <button
        type="button"
        className="reading-nav-toggle"
        aria-pressed={navHidden}
        onClick={() => {
          write(NAV_KEY, !navHidden);
          setNavHidden(!navHidden);
        }}
      >
        {navHidden ? "Show menu" : "Hide menu"}
      </button>
      <button
        type="button"
        className="reading-focus-toggle"
        aria-pressed={focus}
        onClick={() => {
          write(FOCUS_KEY, !focus);
          setFocus(!focus);
        }}
      >
        {focus ? "Exit focus" : "Focus"}
      </button>
    </div>
  );
}
