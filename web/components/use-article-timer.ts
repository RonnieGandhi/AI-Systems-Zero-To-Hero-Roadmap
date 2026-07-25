"use client";

import { useEffect, useState } from "react";

/**
 * Client-side timer hook to track active reading seconds during the current page session.
 * Only increments when the tab/page is active and visible to the user.
 */
export function useArticleTimer(articleSlugOrId?: string) {
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);

  useEffect(() => {
    if (!articleSlugOrId) {
      setSessionSeconds(0);
      return;
    }

    setSessionSeconds(0);
    let seconds = 0;

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        seconds += 1;
        setSessionSeconds(seconds);
      }
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [articleSlugOrId]);

  return { sessionSeconds };
}
