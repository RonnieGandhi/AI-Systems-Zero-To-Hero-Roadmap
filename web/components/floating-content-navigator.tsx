"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";

type Props = {
  prevHref: string | null;
  prevTitle: string | null;
  nextHref: string | null;
  nextTitle: string | null;
};

export function FloatingContentNavigator({ prevHref, prevTitle, nextHref, nextTitle }: Props) {
  const router = useRouter();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input or textarea
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }

      if (e.key === "ArrowLeft" && prevHref) {
        router.push(prevHref);
      } else if (e.key === "ArrowRight" && nextHref) {
        router.push(nextHref);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [prevHref, nextHref, router]);

  return (
    <>
      {prevHref && (
        <Link
          prefetch={false}
          href={prevHref}
          className="floating-nav-btn prev"
          aria-label={`Previous: ${prevTitle}`}
        >
          <div className="floating-nav-tooltip">
            <span className="tooltip-eyebrow">Previous</span>
            <span className="tooltip-title">{prevTitle}</span>
          </div>
          <div className="floating-nav-circle">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="nav-icon"
            >
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
          </div>
        </Link>
      )}

      {nextHref && (
        <Link
          prefetch={false}
          href={nextHref}
          className="floating-nav-btn next"
          aria-label={`Next: ${nextTitle}`}
        >
          <div className="floating-nav-tooltip">
            <span className="tooltip-eyebrow">Next</span>
            <span className="tooltip-title">{nextTitle}</span>
          </div>
          <div className="floating-nav-circle">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="nav-icon"
            >
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </div>
        </Link>
      )}
    </>
  );
}
