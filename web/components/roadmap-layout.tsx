"use client";

import Link from "@/components/link";
import React from "react";

type RoadmapStep = {
  title: string;
  description: string;
  links: Array<{
    label: string;
    href: string;
  }>;
};

type RoadmapLayoutProps = {
  title: string;
  subtitle: string;
  steps: RoadmapStep[];
};

export function RoadmapLayout({ title, subtitle, steps }: RoadmapLayoutProps) {
  return (
    <section className="stack-lg" style={{ marginTop: "2rem" }}>
      <header className="sheet-hero stack-sm">
        <div className="sheet-heading">
          <p className="eyebrow">Structured Roadmap</p>
          <h1 className="sheet-title">{title}</h1>
        </div>
        <p className="lead sheet-subtitle">{subtitle}</p>
      </header>

      <div className="grouped-stack">
        {steps.map((step, index) => (
          <section key={index} className="group-card stack-sm">
            <header className="group-head">
              <div className="group-head-main">
                <div className="group-toggle">
                  <span className="step-number" style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "28px",
                    height: "28px",
                    borderRadius: "50%",
                    background: "var(--fg)",
                    color: "var(--bg)",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    marginRight: "0.75rem"
                  }}>
                    {index + 1}
                  </span>
                  <h3>{step.title}</h3>
                </div>
              </div>
            </header>
            <div className="group-content">
              <p style={{ color: "var(--muted)", marginBottom: "1.5rem", lineHeight: 1.6 }}>{step.description}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {step.links.map((link, linkIndex) => (
                  <Link 
                    key={linkIndex} 
                    prefetch={false}
                    href={link.href}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      padding: "1rem",
                      background: "color-mix(in srgb, var(--bg-panel), transparent 40%)",
                      border: "1px solid var(--line)",
                      borderRadius: "8px",
                      color: "var(--fg)",
                      textDecoration: "none",
                      fontWeight: 500,
                      transition: "all 0.2s"
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "var(--bg-panel)";
                      e.currentTarget.style.borderColor = "var(--fg)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "color-mix(in srgb, var(--bg-panel), transparent 40%)";
                      e.currentTarget.style.borderColor = "var(--line)";
                    }}
                  >
                    <span style={{ marginRight: "0.5rem" }}>👉</span> {link.label}
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
