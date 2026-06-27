"use client";

import React from "react";
import "./hero-premium.css";
import { TypewriterText } from "./typewriter-text";

export function HeroAnimationMobile() {
  return (
    <div className="absolute inset-0 flex justify-center items-center lg:hidden opacity-30 pointer-events-none -z-10 overflow-hidden">
      {/* A single central glow that pulses behind the text */}
      <div className="hero-premium-glow" style={{ width: "250px", height: "250px", filter: "blur(80px)" }} />
      
      {/* A single beautiful blurred card sitting in the background */}
      <div 
        className="hero-layer layer-1" 
        style={{ 
          position: "absolute",
          top: "15%",
          left: "50%",
          transform: "translateX(-50%)",
          animation: "none",
          width: "280px",
          backdropFilter: "blur(40px)",
        }}
      >
        <div className="mini-page">
          <span className="mini-eyebrow">System Design Problem</span>
          <h3 className="mini-title">Design a Distributed Cache (Redis / Memcached)</h3>
          
          <div className="mini-tags">
            <span className="mini-tag">arch25</span>
            <span className="mini-tag">caching</span>
          </div>

          <div className="mini-level-row">
            <span className="mini-level-label">LEVEL EXPECTED:</span>
            <span className="mini-level">Entry</span>
            <span className="mini-level active">Senior</span>
            <span className="mini-level">Staff</span>
          </div>

          <div className="mini-content-box">
            <div className="mini-box-header">
              <span>🟢</span>
              <span>Interview Setup</span>
            </div>
            <div className="mini-box-header muted" style={{ fontSize: "0.55rem", marginTop: "0.4rem" }}>
              <span>⚙️</span>
              <span>Interview Prompt</span>
            </div>
            <div style={{ fontSize: "0.45rem", lineHeight: "1.4", color: "var(--muted)", marginTop: "0.2rem" }}>
              <TypewriterText text="Design a distributed in-memory cache system (like Redis Cluster) that supports get/set with TTL, horizontal scaling, and high availability." delay={500} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
