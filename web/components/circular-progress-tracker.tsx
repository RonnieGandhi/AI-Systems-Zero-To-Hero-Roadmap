"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";

export function CircularProgressTracker() {
  const pathname = usePathname();
  const [percent, setPercent] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [totalSections, setTotalSections] = useState(0);
  const [showScrollTracker, setShowScrollTracker] = useState(false);
  const [showToggleBtn, setShowToggleBtn] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    // Restrict floating controls strictly to study detail pages
    const isContentPage =
      pathname.match(/^\/(?:system-design\/)?core-concepts\/[^/]+$/) ||
      pathname.match(/^\/(?:system-design\/|machine-coding\/)?problems\/[^/]+$/) ||
      pathname.match(/^\/machine-coding\/design-patterns\/[^/]+$/);

    if (!isContentPage) {
      setShowScrollTracker(false);
      setShowToggleBtn(false);
      return;
    }

    const handleScroll = () => {
      // Find all system design / machine coding section cards
      let sections = Array.from(document.querySelectorAll(".prose-section-card"));

      // Fallback: If no sections are found, find h2 tags inside article or markdown
      if (sections.length === 0) {
        sections = Array.from(document.querySelectorAll("article h2, .markdown h2"));
      }

      setTotalSections(sections.length);

      // Only show the floating scroll tracker if we have sections AND we scrolled down a bit
      if (sections.length > 0 && window.scrollY > 150) {
        setShowScrollTracker(true);
      } else {
        setShowScrollTracker(false);
      }

      // Always show the toggle button if we have sections on the page
      if (sections.length > 0) {
        setShowToggleBtn(true);
      } else {
        setShowToggleBtn(false);
      }

      if (sections.length === 0) {
        setPercent(0);
        setActiveCount(0);
        return;
      }

      // Check how many sections have crossed the viewport threshold (e.g. 35% viewport height)
      const threshold = window.innerHeight * 0.35;
      let crossed = 0;

      sections.forEach((section) => {
        const rect = section.getBoundingClientRect();
        if (rect.top <= threshold) {
          crossed++;
        }
      });

      setActiveCount(crossed);

      // Squeeze precision: if user scrolled to the absolute bottom, count as 100% complete
      const isAtBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 50;

      if (isAtBottom) {
        setPercent(100);
        setActiveCount(sections.length);
      } else {
        const calculatedPercent = (crossed / sections.length) * 100;
        setPercent(calculatedPercent);
      }
    };

    // Attach listeners
    window.addEventListener("scroll", handleScroll);
    window.addEventListener("resize", handleScroll);

    // Initial calculation with short timeout to ensure content has rendered fully
    const timer = setTimeout(handleScroll, 300);

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
      clearTimeout(timer);
    };
  }, [pathname]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  if (!showToggleBtn) return null;

  // SVG parameters
  const radius = 20;
  const circumference = 2 * Math.PI * radius; // ~125.66
  const strokeDashoffset = circumference - (percent / 100) * circumference;

  return (
    <>
      {/* Circular Progress Tracker */}
      {showScrollTracker && (
        <div
          className={`circular-tracker-wrap ${isHovered ? "tracker-hovered" : ""}`}
          onClick={scrollToTop}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          title="Scroll to Top"
          aria-label={`Reading progress: ${Math.round(percent)}%. Click to scroll to top.`}
          style={{ bottom: "1.5rem" }}
        >
          <svg className="tracker-svg" width="56" height="56" viewBox="0 0 56 56">
            {/* Background track circle */}
            <circle
              className="tracker-track"
              cx="28"
              cy="28"
              r={radius}
              strokeWidth="3"
            />
            {/* Active progress circle */}
            <circle
              className="tracker-progress"
              cx="28"
              cy="28"
              r={radius}
              strokeWidth="3.5"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              transform="rotate(-90 28 28)"
            />
          </svg>

          <div className="tracker-center">
            {isHovered ? (
              <svg
                className="tracker-arrow"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="19" x2="12" y2="5"></line>
                <polyline points="5 12 12 5 19 12"></polyline>
              </svg>
            ) : (
              <span className="tracker-text">
                {activeCount}/{totalSections}
              </span>
            )}
          </div>
        </div>
      )}
    </>
  );
}
