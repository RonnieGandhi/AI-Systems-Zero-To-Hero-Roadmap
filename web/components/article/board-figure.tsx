"use client";

import { useEffect, useState } from "react";

/** A whiteboard image that opens full screen, optionally showing a larger board than the inline crop. */
const darkOf = (file: string) => file.replace(/\.svg$/, ".dark.svg");

export function BoardFigure({ src, fullSrc, alt }: { src: string; fullSrc?: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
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
  }, [open]);

  function show() {
    setZoom(1);
    setOpen(true);
  }

  return (
    <span className="board-figure">
      <button type="button" className="board-open" onClick={show} aria-label={`Open full screen: ${alt}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, no optimisation needed or billed */}
        <img className="board-light" src={src} alt={alt} loading="lazy" decoding="async" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="board-dark" src={darkOf(src)} alt={alt} loading="lazy" decoding="async" />
        <span className="board-hint">{fullSrc ? "Open the full board" : "Tap to zoom"}</span>
      </button>
      {open ? (
        <span className="wb-diagram wb-open" role="dialog" aria-label={alt}>
          <span className="wb-toolbar">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Zoom out">
              −
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Zoom in">
              +
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </span>
          <span className="wb-scroll board-scroll">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="board-light" src={fullSrc ?? src} alt={alt} loading="lazy" style={{ width: `${zoom * 100}%` }} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="board-dark" src={darkOf(fullSrc ?? src)} alt={alt} loading="lazy" style={{ width: `${zoom * 100}%` }} />
          </span>
        </span>
      ) : null}
    </span>
  );
}
