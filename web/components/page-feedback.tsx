"use client";

import { useState, useRef } from "react";
import { usePathname } from "next/navigation";

export function PageFeedback() {
  const pathname = usePathname();
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [feedbackText, setFeedbackText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>, starValue: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    // If hovering over the left half, it's a .5 rating. Otherwise full star.
    const isHalf = x < rect.width / 2;
    setHoverRating(starValue - (isHalf ? 0.5 : 0));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (rating === 0 && !feedbackText.trim()) return;

    setIsSubmitting(true);
    setSubmitError(null);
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
        body: JSON.stringify({
          feedback: feedbackText.trim() || `Rated ${rating} stars (No text feedback provided)`,
          url: pathname,
          email,
          rating
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSubmitSuccess(true);
      } else {
        setSubmitError(data.message || "Failed to submit feedback.");
      }
    } catch (err) {
      console.error("Feedback submission error:", err);
      setSubmitError("An error occurred while submitting feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitSuccess) {
    return (
      <div className="relative w-full max-w-2xl mx-auto my-4 p-10 rounded-3xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.06)] bg-[var(--bg-panel)] isolate flex flex-col items-center justify-center text-center animate-fade-in"
        style={{
          background: "linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 100%), var(--bg-panel)"
        }}
      >
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[70%] h-[150px] bg-[var(--accent)] rounded-[100%] blur-[100px] opacity-[0.15] pointer-events-none -z-10" />

        <div className="w-16 h-16 bg-[rgba(12,143,139,0.12)] border border-[rgba(12,143,139,0.3)] text-[var(--accent-2)] rounded-full flex items-center justify-center mb-4 shadow-inner ring-4 ring-[rgba(12,143,139,0.05)]">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-8 h-8">
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
        </div>
        <h3 className="text-[1.3rem] font-bold text-[var(--fg)] tracking-tight">Feedback Logged</h3>
        <p className="text-[0.9rem] text-[var(--muted)] mt-1.5 max-w-[40ch] leading-relaxed">
          Thank you! Your input helps keep these blueprints accurate and deeply insightful.
        </p>
      </div>
    );
  }

  const currentDisplayRating = hoverRating || rating;

  const ratingLabels: Record<number, string> = {
    0.5: "Needs major work",
    1.0: "Not helpful",
    1.5: "Missing key details",
    2.0: "Could be better",
    2.5: "Decent, but flawed",
    3.0: "Good, solid baseline",
    3.5: "Very helpful",
    4.0: "Great insights",
    4.5: "Excellent!",
    5.0: "Flawless blueprint"
  };

  return (
    <div className="relative w-full max-w-2xl mx-auto my-4 p-6 md:p-8 rounded-3xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.08)] bg-[var(--bg-panel)] isolate flex flex-col items-center"
      style={{
        background: "linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 100%), var(--bg-panel)"
      }}
    >
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[70%] h-[150px] bg-[var(--accent)] rounded-[100%] blur-[100px] opacity-10 pointer-events-none -z-10 transition-opacity duration-500"
        style={{ opacity: currentDisplayRating > 0 ? 0.15 : 0.05 }} />

      <div className="text-[var(--accent)] text-[0.7rem] tracking-widest font-bold select-none uppercase mb-2">
        Help Us Improve
      </div>
      <h3 className="text-[1.35rem] font-bold text-[var(--fg)] mb-2 text-center tracking-tight">
        How helpful was this walkthrough?
      </h3>
      <p className="text-[0.88rem] text-[var(--muted)] text-center mb-5 max-w-[48ch]">
        Click a star to rate. We actively use this feedback to refine and update our system design content.
      </p>

      <div className="flex flex-col items-center gap-3 w-full mb-4" onMouseLeave={() => setHoverRating(0)}>
        <div className="flex gap-2.5" ref={containerRef}>
          {[1, 2, 3, 4, 5].map((star) => {
            const isFullyActive = currentDisplayRating >= star;
            const isHalfActive = currentDisplayRating === star - 0.5;
            const isActive = isFullyActive || isHalfActive;

            return (
              <button
                key={star}
                type="button"
                className={`relative w-11 h-11 transition-transform duration-200 cursor-pointer ${isActive ? 'scale-110' : 'scale-100 hover:scale-105'} focus:outline-none`}
                onMouseMove={(e) => handleMouseMove(e, star)}
                onClick={() => {
                  setRating(hoverRating);
                  if (submitError) setSubmitError(null);
                }}
                aria-label={`Rate ${star} stars`}
              >
                {/* Background empty star */}
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className={`absolute inset-0 w-full h-full transition-colors duration-200 ${isActive ? 'text-transparent' : 'text-[color-mix(in_srgb,var(--fg),transparent_90%)] hover:text-[color-mix(in_srgb,var(--fg),transparent_80%)]'}`}
                >
                  <path fillRule="evenodd" d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z" clipRule="evenodd" />
                </svg>

                {/* Foreground filled star with clip-path for half-stars */}
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="absolute inset-0 w-full h-full text-[var(--accent-2)] drop-shadow-[0_0_8px_rgba(12,143,139,0.5)] transition-all duration-200"
                  style={{
                    clipPath: isFullyActive
                      ? "polygon(0 0, 100% 0, 100% 100%, 0 100%)"
                      : isHalfActive
                        ? "polygon(0 0, 50% 0, 50% 100%, 0 100%)"
                        : "polygon(0 0, 0 0, 0 100%, 0 100%)"
                  }}
                >
                  <path fillRule="evenodd" d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z" clipRule="evenodd" />
                </svg>
              </button>
            );
          })}
        </div>

        <div className="h-6 flex items-center justify-center">
          <span className={`text-[0.85rem] font-medium transition-opacity duration-200 ${currentDisplayRating > 0 ? 'opacity-100 text-[var(--accent-2)]' : 'opacity-0'}`}>
            {currentDisplayRating > 0 ? `${currentDisplayRating} - ${ratingLabels[currentDisplayRating]}` : "Placeholder"}
          </span>
        </div>
      </div>

      <div className={`w-full overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${rating > 0 || feedbackText.length > 0 ? 'max-h-[300px] opacity-100 mt-2' : 'max-h-0 opacity-0'}`}>
        <form onSubmit={handleSubmit} className="w-full flex flex-col gap-3">
          <div className="relative group">
            <textarea
              className="w-full h-28 rounded-2xl border border-[color-mix(in_srgb,var(--fg),transparent_90%)] bg-[color-mix(in_srgb,var(--fg),transparent_97%)] text-[var(--fg)] p-4 text-[0.9rem] focus:outline-none focus:border-[var(--accent-2)] focus:ring-1 focus:ring-[var(--accent-2)] transition-all duration-200 resize-none placeholder-[var(--muted)] placeholder:opacity-50 shadow-inner group-hover:border-[color-mix(in_srgb,var(--fg),transparent_80%)]"
              placeholder="Any specific thoughts? Tell us what you liked or how we can improve..."
              value={feedbackText}
              onChange={(e) => {
                setFeedbackText(e.target.value);
                if (submitError) setSubmitError(null);
              }}
              disabled={isSubmitting}
            />
          </div>

          {submitError && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.2)] text-red-400 text-[0.85rem] mt-1 animate-fade-in">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5 shrink-0">
                <path fillRule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
              </svg>
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex justify-between items-center mt-1">
            <span className="text-[0.75rem] text-[var(--muted)] px-2">
              Optional but highly appreciated!
            </span>
            <button
              type="submit"
              className="px-6 py-2.5 text-[0.85rem] font-semibold text-[var(--bg)] bg-[var(--accent)] border border-transparent rounded-xl hover:bg-transparent hover:border-[var(--accent)] hover:text-[var(--accent)] hover:shadow-[0_0_15px_rgba(12,143,139,0.3)] transition-all duration-300 disabled:opacity-40 disabled:pointer-events-none cursor-pointer flex items-center gap-2"
              disabled={isSubmitting || (rating === 0 && !feedbackText.trim())}
            >
              {isSubmitting ? (
                <>
                  <svg className="animate-spin h-4 w-4 text-current" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Submitting...
                </>
              ) : (
                "Send Feedback"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
