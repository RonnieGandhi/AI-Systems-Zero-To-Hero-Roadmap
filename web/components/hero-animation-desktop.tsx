"use client";

import React, { useState, useEffect } from "react";
import "./hero-premium.css";
import { TypewriterText } from "./typewriter-text";

export function HeroAnimationDesktop() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % 3);
    }, 9000); 
    return () => clearInterval(interval);
  }, []);

  const getStackClass = (index: number) => {
    if (index === activeIndex) return "stack-front";
    if (index === (activeIndex + 1) % 3) return "stack-middle";
    return "stack-back";
  };

  const isFront = (index: number) => index === activeIndex;

  return (
    <div className="hero-premium-wrapper hidden lg:flex">
      <div className="hero-premium-glow" />

      {/* Stack Container */}
      <div style={{ position: "absolute", left: "55%", top: "60%", width: "420px", height: "500px", transform: "translate(-50%, -50%)" }}>

        {/* CARD 1: System Design */}
        <div className={`glass-card-premium ${getStackClass(0)}`}>
          <span className="premium-eyebrow">System Design</span>
          <h3 className="premium-title">Distributed<br/>Cache</h3>
          
          <div className="premium-badge-row">
            <span className="premium-badge" style={{ borderColor: 'rgba(74, 222, 128, 0.4)', color: '#4ade80' }}>Level: Senior</span>
            <span className="premium-badge">arch25</span>
          </div>

          <div className="premium-code-block" style={{ marginTop: '1rem', background: 'rgba(255,255,255,0.02)' }}>
            <div style={{ color: 'rgba(255,255,255,0.4)', marginBottom: '0.75rem', fontSize: '0.8rem' }}>// CORE PROMPT</div>
            <TypewriterText text="Design a distributed in-memory cache system (like Redis) supporting TTL, horizontal scaling, and high availability." delay={500} speed={25} isActive={isFront(0)} />
          </div>
        </div>

        {/* CARD 2: Machine Coding */}
        <div className={`glass-card-premium ${getStackClass(1)}`}>
          <span className="premium-eyebrow">Machine Coding</span>
          <h3 className="premium-title">File System</h3>
          
          <div className="premium-badge-row">
            <span className="premium-badge" style={{ borderColor: 'rgba(248, 113, 113, 0.4)', color: '#f87171' }}>Level: Staff</span>
            <span className="premium-badge">maco30</span>
          </div>

          <div className="premium-code-block" style={{ marginTop: '1rem' }}>
            <div className="code-line"><span className="code-keyword">abstract class</span> <span className="code-func">FileSystemNode</span> {"{"}</div>
            <div className="code-line" style={{ paddingLeft: '1rem' }}><span className="code-keyword">protected</span> name: <span className="code-func">string</span>;</div>
            <div className="code-line" style={{ paddingLeft: '1rem', display: 'flex' }}>
               <span className="code-keyword" style={{ marginRight: '0.5rem' }}>protected</span>
               <div style={{ flex: 1 }}>
                 <TypewriterText text="isDirectory: boolean;" delay={1000} speed={40} isActive={isFront(1)} />
               </div>
            </div>
            <div className="code-line">{"}"}</div>
            <div className="code-line" style={{ marginTop: '1rem' }}><span className="code-keyword">class</span> <span className="code-func">File</span> <span className="code-keyword">extends</span> FileSystemNode {"{"}</div>
            <div className="code-line" style={{ paddingLeft: '1rem', display: 'flex' }}>
               <div style={{ flex: 1 }}>
                 <TypewriterText text="private content: byte[];" delay={2500} speed={40} isActive={isFront(1)} />
               </div>
            </div>
            <div className="code-line">{"}"}</div>
          </div>
        </div>

        {/* CARD 3: Core Concept */}
        <div className={`glass-card-premium ${getStackClass(2)}`}>
          <span className="premium-eyebrow">Core Concept</span>
          <h3 className="premium-title">Merkle Tree</h3>
          
          <div className="premium-badge-row">
            <span className="premium-badge" style={{ borderColor: 'rgba(96, 165, 250, 0.4)', color: '#60a5fa' }}>Cryptography</span>
            <span className="premium-badge">Anti-entropy</span>
          </div>

          <div className="premium-code-block" style={{ marginTop: '1rem', background: 'transparent', boxShadow: 'none', border: 'none', padding: '0' }}>
            <div style={{ width: '100%', height: '120px', border: '1px dashed rgba(255,255,255,0.1)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '1.5rem', background: 'rgba(96, 165, 250, 0.05)', color: '#60a5fa', fontFamily: 'var(--font-sora)', fontWeight: 600 }}>
               [ Root Hash ]
            </div>
            <div style={{ color: 'rgba(255,255,255,0.9)', fontSize: '0.9rem', lineHeight: '1.6' }}>
              <TypewriterText text="A cryptographic tree where every leaf node is the hash of a data block, enabling fast synchronization." delay={500} speed={30} isActive={isFront(2)} />
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
