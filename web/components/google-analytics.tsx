"use client";

import { useEffect, useRef, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";

// Suppress duplicate click events for the same element within this window (ms).
const CLICK_DEDUPE_MS = 500;

function AnalyticsTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

  // The inline init script (gtag config with default send_page_view) emits the
  // FIRST page view itself, after `config`, so ordering/attribution is correct
  // and it can't be lost to an effect-vs-script race. This effect then handles
  // only SUBSEQUENT client-side route changes, skipping its initial mount.
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (!GA_ID || GA_ID === "G-XXXXXXXXXX") return;

    // Skip the mount run; the init script already counted the landing page.
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (typeof window !== "undefined" && (window as any).gtag) {
      const query = searchParams.toString();
      const url = pathname + (query ? `?${query}` : "");
      (window as any).gtag("event", "page_view", {
        page_path: url,
        page_location: window.location.href,
        page_title: document.title,
      });
    }
  }, [pathname, searchParams, GA_ID]);

  // Track global clicks on the entire document (event delegation)
  useEffect(() => {
    if (!GA_ID || GA_ID === "G-XXXXXXXXXX") return;

    // Dedupe state: last tracked element + timestamp. Kept in closure so it
    // resets cleanly if the listener is ever re-attached.
    let lastEl: Element | null = null;
    let lastTime = 0;

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target;
      // e.target may be a non-Element node; closest() only exists on Element.
      if (!(target instanceof Element)) return;

      // Find closest clickable element
      const clickable = target.closest(
        "a, button, input[type='submit'], [role='button'], .cursor-pointer, .prose-section-heading, .circular-tracker-wrap, .accordion-toggle-wrap"
      );
      if (!clickable) return;

      // Dedupe: ignore repeat clicks on the same element within the window.
      const now = Date.now();
      if (clickable === lastEl && now - lastTime < CLICK_DEDUPE_MS) return;
      lastEl = clickable;
      lastTime = now;

      const ariaLabel = clickable.getAttribute("aria-label") || "";
      const titleAttr = clickable.getAttribute("title") || "";
      const textContent = clickable.textContent?.trim().slice(0, 100) || "";
      const href = clickable.getAttribute("href") || "";
      const id = clickable.id || "";
      const tagName = clickable.tagName.toLowerCase();
      // Use getAttribute("class"): on SVG elements .className is an
      // SVGAnimatedString object, not a string.
      const className = clickable.getAttribute("class") || "";

      // Build event label with proper spacing and readable format
      const labelParts: string[] = [];
      if (ariaLabel) {
        labelParts.push(ariaLabel);
        if (titleAttr) labelParts.push(titleAttr);
      } else if (titleAttr) {
        labelParts.push(titleAttr);
      } else if (textContent) {
        labelParts.push(textContent);
      }

      // For links without title, include URL path
      if (tagName === "a" && href && !titleAttr && !ariaLabel) {
        try {
          const urlPath = new URL(href, window.location.origin).pathname;
          if (urlPath && urlPath !== "/") labelParts.push(urlPath);
        } catch {
          // If URL parsing fails, use href as-is
          if (href) labelParts.push(href);
        }
      }

      const label = labelParts.length > 0 ? labelParts.join(" - ") : "unlabeled";

      if (typeof window !== "undefined" && (window as any).gtag) {
        (window as any).gtag("event", "click", {
          event_category: "global_click",
          event_label: label,
          element_id: id,
          element_href: href,
          element_tag: tagName,
          element_class: className,
          element_aria_label: ariaLabel,
          element_title: titleAttr,
          element_text: textContent,
          page_path: window.location.pathname,
          page_title: document.title,
        });
      }
    };

    document.addEventListener("click", handleGlobalClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleGlobalClick, { capture: true });
    };
  }, [GA_ID]);

  if (!GA_ID || GA_ID === "G-XXXXXXXXXX") {
    return null;
  }

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          // Default send_page_view (true): gtag sends the FIRST page view here,
          // right after config, so it's never lost to a race and is correctly
          // attributed. The route-change effect handles every navigation after.
          gtag('config', '${GA_ID}');
        `}
      </Script>
    </>
  );
}

export function GoogleAnalytics() {
  return (
    <Suspense fallback={null}>
      <AnalyticsTracker />
    </Suspense>
  );
}