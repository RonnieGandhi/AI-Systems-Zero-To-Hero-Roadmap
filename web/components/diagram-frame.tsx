"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Copy and full-screen zoom around a server-drawn diagram. */
export function DiagramFrame({ children, source, label }: { children: ReactNode; source: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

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

  async function copy() {
    await navigator.clipboard.writeText(source);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <figure className={open ? "wb-diagram wb-open" : "wb-diagram"} aria-label={label}>
      <div className="wb-toolbar">
        {open ? (
          <>
            <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Zoom out">
              −
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Zoom in">
              +
            </button>
          </>
        ) : null}
        <button type="button" onClick={copy}>
          {copied ? "Copied" : "Copy text"}
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setOpen((value) => !value);
          }}
        >
          {open ? "Close" : "Full screen"}
        </button>
      </div>
      <div className="wb-scroll">
        <div className="wb-canvas" style={open ? { zoom } : undefined}>
          {children}
        </div>
      </div>
    </figure>
  );
}
