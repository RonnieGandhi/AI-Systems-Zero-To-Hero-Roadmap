"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

type Props = {
  xml: string;
};

export function DrawioDiagram({ xml }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    const handleMessage = (event: MessageEvent) => {
      // Ensure the message is from the iframe
      if (event.source !== iframe.contentWindow) return;

      try {
        const data = JSON.parse(event.data);
        if (data.event === "init") {
          setLoading(false);
          // Send the XML to the viewer
          iframe.contentWindow?.postMessage(
            JSON.stringify({
              action: "load",
              xml: xml,
            }),
            "*"
          );
        }
      } catch (e) {
        // Ignore parsing errors for non-JSON messages
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [xml]);

  const toggleFullscreen = () => {
    const elem = containerRef.current;
    if (!elem) return;

    if (!document.fullscreenElement) {
      elem.requestFullscreen().catch((err) => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      document.exitFullscreen();
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      
      // Give the browser a moment to resize before triggering fit
      setTimeout(() => {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({
            action: "zoom",
            zoom: "fit",
          }),
          "*"
        );
      }, 100);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className="drawio-wrap"
      style={{
        width: "100%",
        height: isFullscreen ? "100vh" : "1050px",
        background: "#0B0F19",
        borderRadius: isFullscreen ? "0" : "8px",
        overflow: "hidden",
        border: isFullscreen ? "none" : "1px solid #1E293B",
        position: "relative",
      }}
    >
      {loading && (
        <div style={{ position: "absolute", color: "#94A3B8", display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: "100%", background: "#0B0F19", zIndex: 10 }}>
          Loading diagram...
        </div>
      )}
      
      {/* Fullscreen Toggle Button */}
      <button
        onClick={toggleFullscreen}
        style={{
          position: "absolute",
          top: "12px",
          right: "12px",
          zIndex: 20,
          background: "rgba(15, 23, 42, 0.8)",
          border: "1px solid #1E293B",
          borderRadius: "4px",
          padding: "8px",
          color: "#94A3B8",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "all 0.2s",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = "#F8FAFC";
          e.currentTarget.style.borderColor = "#38BDF8";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = "#94A3B8";
          e.currentTarget.style.borderColor = "#1E293B";
        }}
        title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
      >
        {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
      </button>

      <iframe
        ref={iframeRef}
        src="https://viewer.diagrams.net/?embed=1&proto=json&spin=1&fit=1"
        style={{ width: "100%", height: "100%", border: "none" }}
        title="Draw.io Diagram"
      />
    </div>
  );
}
