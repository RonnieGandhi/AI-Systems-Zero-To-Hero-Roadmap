"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  src: string;
  alt?: string;
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(2))));
}

export function DiagramImage({ src, alt = "" }: Props) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [naturalSize, setNaturalSize] = useState({ width: 1600, height: 1000 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({ active: false, x: 0, y: 0, left: 0, top: 0 });

  const zoomAt = useCallback((nextZoom: number, clientX?: number, clientY?: number) => {
    const viewport = viewportRef.current;
    const previousZoom = zoom;
    const next = clampZoom(nextZoom);

    if (!viewport || clientX == null || clientY == null) {
      setZoom(next);
      return;
    }

    const rect = viewport.getBoundingClientRect();
    const offsetX = clientX - rect.left;
    const offsetY = clientY - rect.top;
    const diagramX = (viewport.scrollLeft + offsetX) / previousZoom;
    const diagramY = (viewport.scrollTop + offsetY) / previousZoom;

    setZoom(next);
    requestAnimationFrame(() => {
      viewport.scrollLeft = diagramX * next - offsetX;
      viewport.scrollTop = diagramY * next - offsetY;
    });
  }, [zoom]);

  const fitToScreen = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const fit = Math.min(
      (viewport.clientWidth - 32) / naturalSize.width,
      (viewport.clientHeight - 32) / naturalSize.height,
      1
    );
    setZoom(clampZoom(fit));
    requestAnimationFrame(() => {
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    });
  }, [naturalSize.height, naturalSize.width]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if ((event.key === "+" || event.key === "=") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        zoomAt(zoom + ZOOM_STEP);
      }
      if (event.key === "-" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        zoomAt(zoom - ZOOM_STEP);
      }
      if (event.key === "0" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setZoom(1);
      }
    };

    document.body.classList.add("diagram-viewer-open-body");
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.classList.remove("diagram-viewer-open-body");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, zoom, zoomAt]);

  useEffect(() => {
    if (open) requestAnimationFrame(fitToScreen);
  }, [fitToScreen, open]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    dragRef.current = {
      active: true,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    const drag = dragRef.current;
    if (!viewport || !drag.active) return;

    viewport.scrollLeft = drag.left - (event.clientX - drag.x);
    viewport.scrollTop = drag.top - (event.clientY - drag.y);
  };

  const stopDragging = (event: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    dragRef.current.active = false;
    if (viewport?.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
  };

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomAt(zoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP), event.clientX, event.clientY);
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    zoomAt(Math.max(zoom * 1.8, zoom + 1), event.clientX, event.clientY);
  };

  return (
    <>
      <span className="diagram-wrap">
        <button
          type="button"
          className="diagram-open-btn"
          onClick={() => setOpen(true)}
          aria-label="Open diagram full screen"
          title="Open full screen"
        >
          ⛶
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          className="diagram-img"
          onLoad={(event) => {
            const img = event.currentTarget;
            setNaturalSize({
              width: img.naturalWidth || img.clientWidth || 1600,
              height: img.naturalHeight || img.clientHeight || 1000,
            });
          }}
        />
      </span>

      {open ? (
        <div className="diagram-viewer" role="dialog" aria-modal="true" aria-label={alt || "Diagram viewer"}>
          <div className="diagram-viewer-toolbar">
            <button type="button" className="diagram-tool-btn" onClick={() => zoomAt(zoom - ZOOM_STEP)} aria-label="Zoom out" title="Zoom out" disabled={zoom <= MIN_ZOOM}>−</button>
            <button type="button" className="diagram-tool-level" onClick={fitToScreen} title="Fit to screen">{Math.round(zoom * 100)}%</button>
            <button type="button" className="diagram-tool-btn" onClick={() => zoomAt(zoom + ZOOM_STEP)} aria-label="Zoom in" title="Zoom in" disabled={zoom >= MAX_ZOOM}>+</button>
            <button type="button" className="diagram-tool-btn diagram-tool-wide" onClick={fitToScreen} aria-label="Fit to screen" title="Fit to screen">⌖</button>
            <button type="button" className="diagram-tool-btn diagram-tool-wide" onClick={() => setZoom(1)} aria-label="Actual size" title="Actual size">1:1</button>
            <button type="button" className="diagram-tool-btn diagram-tool-close" onClick={() => setOpen(false)} aria-label="Close viewer" title="Close">x</button>
          </div>

          <div
            ref={viewportRef}
            className="diagram-viewer-viewport"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={stopDragging}
            onPointerCancel={stopDragging}
            onWheel={onWheel}
            onDoubleClick={onDoubleClick}
          >
            <div
              className="diagram-viewer-stage"
              style={{
                width: naturalSize.width * zoom,
                height: naturalSize.height * zoom,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={alt}
                className="diagram-viewer-img"
                draggable={false}
                style={{
                  width: naturalSize.width * zoom,
                  height: naturalSize.height * zoom,
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
