"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Shows the design drawing inline and the whole board, with its side panels, full screen. */
export function BoardFrame({
  children,
  focus,
  full,
  label,
  hint = "Open the full board",
}: { children: ReactNode; focus: string; full: string; label: string; hint?: string }) {
  // Cap the inline size so a narrow board does not blow its text up past the body type.
  const widest = Math.round(Number(focus.split(" ")[2]) * 0.66);
  // A very wide one scrolls sideways before its text gets too small to read.
  const narrowest = Math.round(Number(focus.split(" ")[2]) * 0.5);
  const canvas = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    canvas.current?.querySelector("svg")?.setAttribute("viewBox", open ? full : focus);
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, focus, full]);

  return (
    <figure className={open ? "board-live wb-diagram wb-open" : "board-live"} aria-label={label}>
      {open ? (
        <div className="wb-toolbar">
          <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Zoom out">
            −
          </button>
          <button type="button" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      ) : null}
      <div className={open ? "wb-scroll board-scroll" : "board-inline"}>
        <span
          ref={canvas}
          className="board-canvas"
          style={open ? { width: `${zoom * 100}%` } : ({ "--board-max": `${widest}px`, "--board-min": `${narrowest}px` } as React.CSSProperties)}
          onClick={() => {
            if (open) return;
            setZoom(1);
            setOpen(true);
          }}
        >
          {children}
        </span>
      </div>
      {open ? null : (
        <button
          type="button"
          className="board-hint"
          onClick={() => {
            setZoom(1);
            setOpen(true);
          }}
        >
          {hint}
        </button>
      )}
    </figure>
  );
}
