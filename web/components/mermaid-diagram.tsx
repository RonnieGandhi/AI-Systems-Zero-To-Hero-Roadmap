"use client";

import { useCallback, useEffect, useState } from "react";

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
      flowchart: {
        nodeSpacing: 60,
        rankSpacing: 90,
        curve: "basis",
        htmlLabels: true,
        padding: 24,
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
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export function MermaidDiagram({ chart }: Props) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    renderChart(chart)
      .then((rendered) => { if (!cancelled) setSvg(rendered); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [chart]);

  const zoomIn  = useCallback(() => setZoom((z) => Math.min(MAX_ZOOM, +(z + STEP).toFixed(2))), []);
  const zoomOut = useCallback(() => setZoom((z) => Math.max(MIN_ZOOM, +(z - STEP).toFixed(2))), []);
  const zoomReset = useCallback(() => setZoom(1), []);

  if (error) {
    return (
      <pre className="mermaid-fallback">
        <code>{chart}</code>
      </pre>
    );
  }

  if (!svg) {
    return <div className="mermaid-loading">Rendering diagram…</div>;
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
