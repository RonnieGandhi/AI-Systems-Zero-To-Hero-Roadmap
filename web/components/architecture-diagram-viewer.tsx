"use client";

import { useEffect, useState } from "react";
import type { GraphDefinition } from "@/content/content-types";

export function ArchitectureDiagramViewer({ graph, svg }: { graph: GraphDefinition; svg: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.body.classList.add("diagram-viewer-open-body");
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("diagram-viewer-open-body");
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <figure className="architecture-figure">
      <button type="button" className="architecture-expand" onClick={() => setOpen(true)} aria-label={`Open ${graph.title} full screen`}>⛶</button>
      {/* Generated from validated, repository-owned graph data, never arbitrary HTML. */}
      <div className="architecture-inline" role="img" aria-label={graph.description} dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption>{graph.description} Select the expand control to inspect component responsibilities and labelled flows.</figcaption>
      {open ? (
        <div className="architecture-modal" role="dialog" aria-modal="true" aria-label={graph.title}>
          <div className="architecture-toolbar">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} disabled={zoom <= 0.5} aria-label="Zoom out">−</button>
            <button type="button" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} disabled={zoom >= 4} aria-label="Zoom in">+</button>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close diagram">×</button>
          </div>
          <div className="architecture-modal-viewport">
            <div style={{ zoom } as React.CSSProperties} dangerouslySetInnerHTML={{ __html: svg }} />
          </div>
        </div>
      ) : null}
    </figure>
  );
}
