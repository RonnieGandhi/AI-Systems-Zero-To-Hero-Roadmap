"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  chart: string;
};

let mermaidInitialised = false;

async function renderChart(chart: string): Promise<string> {
  const mermaid = (await import("mermaid")).default;

  if (!mermaidInitialised) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "dark",
      // useMaxWidth: false gives every diagram type a fixed pixel size, which the zoom control scales.
      sequence: { useMaxWidth: false, wrap: true, actorMargin: 40 },
      state: { useMaxWidth: false },
      flowchart: {
        nodeSpacing: 40,
        rankSpacing: 45,
        curve: "basis",
        htmlLabels: true,
        padding: 14,
        useMaxWidth: false,
      },
      themeVariables: {
        primaryColor: "#162828",
        primaryTextColor: "#d4eded",
        primaryBorderColor: "#2d5555",
        lineColor: "#4a9090",
        secondaryColor: "#0f1f1f",
        tertiaryColor: "#0d1e1e",
        background: "#0b1414",
        mainBkg: "#162828",
        nodeBorder: "#2d5555",
        clusterBkg: "#0f1f1f",
        titleColor: "#7ecece",
        edgeLabelBackground: "#0b1414",
        fontFamily: "inherit",
        fontSize: "14px",
      },
    });
    mermaidInitialised = true;
  }

  const id = `mermaid-${Math.random().toString(36).slice(2)}`;
  const { svg } = await mermaid.render(id, chart);
  // Strip Mermaid's injected inline style (contains max-width) so nodes render at full natural size.
  // The CSS zoom property on the inner container handles scaling instead.
  return svg.replace(/(<svg\b[^>]*?)\s+style="[^"]*"/i, "$1");
}

const STEP = 0.2;
const MIN_FIT_ZOOM = 0.5;
const VIEWPORT_PADDING = 50;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export function MermaidDiagram({ chart }: Props) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitZoom, setFitZoom] = useState(1);
  const loadingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    renderChart(chart)
      .then((rendered) => {
        if (cancelled) return;
        // Start wide diagrams scaled to the column; below MIN_FIT_ZOOM the labels stop being readable.
        const width = Number(rendered.match(/viewBox="\S+ \S+ ([\d.]+) /)?.[1]);
        const available = loadingRef.current?.clientWidth;
        if (width && available) {
          const fit = +Math.max(MIN_FIT_ZOOM, Math.min(1, (available - VIEWPORT_PADDING) / width)).toFixed(2);
          setFitZoom(fit);
          setZoom(fit);
        }
        setSvg(rendered);
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [chart]);

  const zoomIn  = useCallback(() => setZoom((z) => Math.min(MAX_ZOOM, +(z + STEP).toFixed(2))), []);
  const zoomOut = useCallback(() => setZoom((z) => Math.max(MIN_ZOOM, +(z - STEP).toFixed(2))), []);
  const zoomReset = useCallback(() => setZoom(fitZoom), [fitZoom]);

  if (error) {
    return (
      <pre className="mermaid-fallback">
        <code>{chart}</code>
      </pre>
    );
  }

  if (!svg) {
    return <div ref={loadingRef} className="mermaid-loading">Rendering diagram…</div>;
  }

  return (
    <div className="mermaid-wrap">
      {/* Zoom controls — CSS `zoom` (not transform:scale) so the layout box resizes and scrollbars appear */}
      <div className="mermaid-controls">
        <button type="button" className="mermaid-zoom-btn" onClick={zoomOut} aria-label="Zoom out" disabled={zoom <= MIN_ZOOM}>−</button>
        <button type="button" className="mermaid-zoom-level" onClick={zoomReset} title="Reset zoom">{Math.round(zoom * 100)}%</button>
        <button type="button" className="mermaid-zoom-btn" onClick={zoomIn}  aria-label="Zoom in"  disabled={zoom >= MAX_ZOOM}>+</button>
      </div>

      <div className="mermaid-viewport">
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised SVG from mermaid */}
        <div
          className="mermaid-svg-inner"
          style={{ zoom } as React.CSSProperties}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </div>
  );
}
