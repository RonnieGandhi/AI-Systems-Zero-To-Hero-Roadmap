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
  const [isHoveredToggle, setIsHoveredToggle] = useState(false);
  const [anyOpen, setAnyOpen] = useState(false);

  // Feedback popup states
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [userName, setUserName] = useState("");

  const checkSectionStates = () => {
    const openCount = document.querySelectorAll(".prose-section-open").length;
    setAnyOpen(openCount > 0);
  };

  useEffect(() => {
    // Restrict floating controls strictly to study detail pages (skip home, sheets, list hubs)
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

      checkSectionStates();
    };

    // Attach listeners
    window.addEventListener("scroll", handleScroll);
    window.addEventListener("resize", handleScroll);

    const handleSectionClick = () => {
      setTimeout(checkSectionStates, 50);
    };
    window.addEventListener("click", handleSectionClick);

    // Initial calculation with short timeout to ensure content has rendered fully
    const timer = setTimeout(handleScroll, 300);

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
      window.removeEventListener("click", handleSectionClick);
      clearTimeout(timer);
    };
  }, [pathname]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const toggleAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    const openCount = document.querySelectorAll(".prose-section-open").length;
    // If any section is open, collapse all. Else expand all.
    const shouldOpen = openCount === 0;

    const event = new CustomEvent("toggle-all-sections", {
      detail: { open: shouldOpen },
    });
    window.dispatchEvent(event);
    setAnyOpen(shouldOpen);
  };

  useEffect(() => {
    if (!showToggleBtn) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+E or Cmd+E to toggle expand/collapse
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
        // Ignore if user is typing in an input/textarea
        if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) return;
        
        e.preventDefault();
        const openCount = document.querySelectorAll(".prose-section-open").length;
        const shouldOpen = openCount === 0;
        const event = new CustomEvent("toggle-all-sections", {
          detail: { open: shouldOpen },
        });
        window.dispatchEvent(event);
        setAnyOpen(shouldOpen);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showToggleBtn]);

  const handleFeedbackClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowFeedbackModal(true);
    setFeedbackText("");
    setSubmitSuccess(false);

    try {
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        const parsed = JSON.parse(stored);
        setUserName(parsed.name || "");
      } else {
        setUserName("");
      }
    } catch (err) {
      setUserName("");
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackText.trim()) return;

    setIsSubmitting(true);
    const url = window.location.pathname;
    let email = "";

    try {
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        const parsed = JSON.parse(stored);
        email = parsed.email || "";
      }
    } catch (err) {
      // safe fallback
    }

    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ feedback: feedbackText, url, email }),
      });

      const data = await res.json();
      if (data.success) {
        setSubmitSuccess(true);
        setTimeout(() => {
          setShowFeedbackModal(false);
          setSubmitSuccess(false);
          setFeedbackText("");
        }, 2200);
      } else {
        alert("Failed to submit feedback: " + data.message);
      }
    } catch (err) {
      console.error("Feedback submission error:", err);
      alert("An error occurred while submitting feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!showToggleBtn) return null;

  // SVG parameters
  const radius = 20;
  const circumference = 2 * Math.PI * radius; // ~125.66
  const strokeDashoffset = circumference - (percent / 100) * circumference;

  return (
    <>
      {/* Page Level Feedback Button */}
      <div
        className="accordion-toggle-wrap"
        onClick={handleFeedbackClick}
        title="Send Page Feedback"
        aria-label="Send page feedback"
        style={{
          bottom: showScrollTracker ? "10.0rem" : "5.75rem",
          transition: "bottom 300ms cubic-bezier(0.16, 1, 0.3, 1), transform 300ms cubic-bezier(0.16, 1, 0.3, 1), border-color 300ms ease, box-shadow 300ms ease",
        }}
      >
        <svg
          className="toggle-btn-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>

      {/* Accordion Global Toggle Button */}
      <div
        className="accordion-toggle-wrap"
        onClick={toggleAll}
        title={anyOpen ? "Collapse All Sections (Ctrl+E)" : "Expand All Sections (Ctrl+E)"}
        aria-label={anyOpen ? "Collapse all sections" : "Expand all sections"}
        style={{
          bottom: showScrollTracker ? "5.75rem" : "1.5rem",
          transition: "bottom 300ms cubic-bezier(0.16, 1, 0.3, 1), transform 300ms cubic-bezier(0.16, 1, 0.3, 1), border-color 300ms ease, box-shadow 300ms ease",
        }}
      >
        {anyOpen ? (
          /* Fold Less / Collapse All Icon */
          <svg
            className="toggle-btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 20l5-5 5 5" />
            <path d="M7 4l5 5 5-5" />
          </svg>
        ) : (
          /* Unfold More / Expand All Icon */
          <svg
            className="toggle-btn-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 15l5 5 5-5" />
            <path d="M7 9l5-5 5 5" />
          </svg>
        )}
      </div>

      {/* Circular Progress Tracker */}
      {showScrollTracker && (
        <div
          className={`circular-tracker-wrap ${isHovered ? "tracker-hovered" : ""}`}
          onClick={scrollToTop}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          title="Scroll to Top"
          aria-label={`Reading progress: ${Math.round(percent)}%. Click to scroll to top.`}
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

      {/* Premium Custom Feedback Modal */}
      {showFeedbackModal && (
        <>
          <style dangerouslySetInnerHTML={{
            __html: `
            @keyframes fadeIn {
              from { opacity: 0; }
              to { opacity: 1; }
            }
            @keyframes scaleUp {
              from { transform: scale(0.95); opacity: 0; }
              to { transform: scale(1); opacity: 1; }
            }
            .animate-fade-in {
              animation: fadeIn 200ms ease forwards;
            }
            .animate-scale-up {
              animation: scaleUp 250ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
            }
          `}} />

          <div
            className="fixed inset-0 flex items-center justify-center z-[9999] p-4 animate-fade-in"
            onClick={() => setShowFeedbackModal(false)}
          >
            {/* Backdrop blur overlay */}
            <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" />

            {/* Modal Container */}
            <div
              className="relative w-full max-w-[420px] rounded-2xl border border-[var(--line)] bg-[var(--bg-panel)] shadow-2xl p-6 overflow-hidden z-[10000] animate-scale-up"
              style={{
                background: "color-mix(in srgb, var(--bg-panel) 95%, transparent)",
                backdropFilter: "blur(16px)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button
                className="absolute top-4 right-4 text-[var(--muted)] hover:text-[var(--accent)] transition-colors duration-150 p-1.5 rounded-full hover:bg-[rgba(255,255,255,0.06)] cursor-pointer"
                onClick={() => setShowFeedbackModal(false)}
                aria-label="Close modal"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>

              {submitSuccess ? (
                /* Success View */
                <div className="flex flex-col items-center justify-center py-6 text-center animate-fade-in">
                  <div className="w-16 h-16 bg-[rgba(12,143,139,0.12)] border border-[rgba(12,143,139,0.3)] text-[var(--accent-2)] rounded-full flex items-center justify-center mb-4 shadow-inner">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-8 h-8">
                      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                    </svg>
                  </div>
                  <h3 className="text-[1.2rem] font-bold text-[var(--fg)] tracking-tight">Feedback Logged!</h3>
                  <p className="text-[0.88rem] text-[var(--muted)] mt-1.5 max-w-[32ch] leading-relaxed">
                    {userName ? (
                      <>Thank you, <strong>{userName.split(" ")[0]}</strong>! Your suggestions have been recorded and will help make these walk-throughs even sharper.</>
                    ) : (
                      <>Thank you! Your suggestions have been recorded and will help keep these blueprints flawless.</>
                    )}
                  </p>
                </div>
              ) : (
                /* Input Form View */
                <form onSubmit={handleSubmitFeedback} className="flex flex-col gap-4 animate-fade-in">
                  <div className="flex flex-col gap-1">
                    <div className="text-[var(--accent)] text-[0.7rem] tracking-widest font-bold select-none">
                      Help Us Improve
                    </div>
                    <h3 className="text-[1.25rem] font-bold text-[var(--fg)] tracking-tight leading-tight">
                      Share Feedback
                    </h3>
                    <p className="text-[0.82rem] text-[var(--muted)]">
                      Found an edge case or a typo or need more depth? Suggest changes below to keep these blueprints as helpful as possible.
                    </p>
                  </div>

                  <textarea
                    className="w-full h-32 rounded-xl border border-[var(--line)] bg-[rgba(0,0,0,0.12)] text-[var(--fg)] p-3 text-[0.88rem] focus:outline-none focus:border-[var(--accent-2)] focus:ring-1 focus:ring-[var(--accent-2)] transition-all duration-150 resize-none placeholder-[var(--muted)] placeholder:opacity-50"
                    placeholder="Your feedback, suggestions, or identified bugs..."
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    disabled={isSubmitting}
                    required
                    autoFocus
                  />

                  <div className="flex justify-end gap-2.5 mt-1">
                    <button
                      type="button"
                      className="px-4 py-2 text-[0.85rem] font-medium text-[var(--muted)] border border-transparent rounded-lg hover:bg-[rgba(255,255,255,0.04)] transition-all duration-150 cursor-pointer"
                      onClick={() => setShowFeedbackModal(false)}
                      disabled={isSubmitting}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 text-[0.85rem] font-semibold text-[var(--bg)] bg-[var(--accent)] border border-transparent rounded-lg hover:bg-transparent hover:border-[var(--accent)] hover:text-[var(--accent)] transition-all duration-200 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                      disabled={isSubmitting || !feedbackText.trim()}
                    >
                      {isSubmitting ? "Submitting..." : "Submit Notes"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
