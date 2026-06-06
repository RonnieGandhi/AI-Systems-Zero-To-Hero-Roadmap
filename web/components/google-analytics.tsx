"use client";

import { useEffect, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";

// Suppress duplicate click events for the same element within this window (ms).
const CLICK_DEDUPE_MS = 500;

// GA4 truncates most text-valued event parameters at ~100 characters and may
// drop the whole param if it's too long. Stay safely under the limit.
const PARAM_MAX_LEN = 100;

function truncate(value: string, max = PARAM_MAX_LEN): string {
  if (!value) return "";
  return value.length > max ? value.slice(0, max - 1) + "…" : value;
}

// Ensures window.gtag exists regardless of whether the GA library script has
// finished loading. gtag() simply pushes its arguments onto window.dataLayer,
// and the GA library drains that queue once it loads — so defining the stub
// ourselves removes the race between this component's effects and the <Script>
// tag. This is what fixes the previously-dropped initial page_view.
function ensureGtag(): ((...args: unknown[]) => void) | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== "function") {
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
  }
  return w.gtag as (...args: unknown[]) => void;
}

function AnalyticsTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const enabled = !!GA_ID && GA_ID !== "G-XXXXXXXXXX";

  // One-time GA bootstrap. Declared before the page-view effect so it runs
  // first on mount; combined with the gtag stub, config is guaranteed to be
  // queued before any page_view fires, even if the GA library is still loading.
  useEffect(() => {
    if (!enabled) return;
    const gtag = ensureGtag();
    if (!gtag) return;

    gtag("js", new Date());
    // Disable automatic page view; we trigger page_view manually below so that
    // Next.js client-side route changes are tracked accurately.
    gtag("config", GA_ID, { send_page_view: false });
  }, [enabled, GA_ID]);

  // Send page view on route change (and initial load).
  useEffect(() => {
    if (!enabled) return;
    const gtag = ensureGtag();
    if (!gtag) return;

    const query = searchParams.toString();
    const url = pathname + (query ? `?${query}` : "");

    // Small timeout so document.title is updated by Next.js, and to safely
    // cancel the duplicate fire during React Strict Mode mount.
    const timer = setTimeout(() => {
      gtag("event", "page_view", {
        page_path: url,
        page_location: window.location.href,
        page_title: document.title,
      });
    }, 100);

    return () => clearTimeout(timer);
  }, [pathname, searchParams, enabled, GA_ID]);

  // Track global clicks on the entire document (event delegation).
  useEffect(() => {
    if (!enabled) return;

    // Dedupe state: last tracked element + timestamp. Kept in closure so it
    // resets cleanly if the listener is ever re-attached.
    let lastEl: Element | null = null;
    let lastTime = 0;

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target;
      // e.target may be a non-Element node; closest() only exists on Element.
      if (!(target instanceof Element)) return;

      // Find closest clickable element. Common click roles and tracking attrs.
      const clickable = target.closest(
        "a, button, input[type='submit'], input[type='button'], [role='button'], [role='link'], [role='tab'], .cursor-pointer, .prose-section-heading, .circular-tracker-wrap, .accordion-toggle-wrap, [data-event-label], [data-track]"
      );
      if (!clickable) return;

      // Dedupe: ignore repeat clicks on the same element within the window.
      const now = Date.now();
      if (clickable === lastEl && now - lastTime < CLICK_DEDUPE_MS) return;
      lastEl = clickable;
      lastTime = now;

      const ariaLabel = clickable.getAttribute("aria-label") || "";
      const titleAttr = clickable.getAttribute("title") || "";
      const dataLabel =
        clickable.getAttribute("data-event-label") ||
        clickable.getAttribute("data-track") ||
        "";
      const href = clickable.getAttribute("href") || "";
      const id = clickable.id || "";
      const tagName = clickable.tagName.toLowerCase();
      // Use getAttribute("class"): on SVG elements .className is an
      // SVGAnimatedString object, not a string.
      const className = clickable.getAttribute("class") || "";

      // 1. Clean text content: collapse whitespace/newlines and cap length.
      const rawText = clickable.textContent || "";
      const cleanText = rawText.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
      const textContent =
        cleanText.length > 50 ? cleanText.substring(0, 50) + "..." : cleanText;

      // 2. Determine primary label.
      let primaryLabel = dataLabel || ariaLabel || titleAttr || textContent;
      if (!primaryLabel) {
        if (tagName === "a") primaryLabel = "link";
        else if (tagName === "button") primaryLabel = "button";
        else primaryLabel = "interactive_element";
      }

      // 3. Handle URLs consistently.
      let urlPath = "";
      if (href) {
        try {
          const urlObj = new URL(href, window.location.origin);
          urlPath = urlObj.pathname + urlObj.search;
        } catch {
          // Fallback for relative paths or javascript:void(0).
          urlPath = href;
        }
      }

      // If it's a link, use its destination. If it's a button/accordion, 
      // use the current page path so the label shows WHERE it was clicked.
      const contextUrl = (urlPath && urlPath !== "#") ? urlPath : window.location.pathname;

      // 4. Construct the final readable event label.
      let eventLabel = primaryLabel;
      if (contextUrl && contextUrl !== "/" && !eventLabel.includes(contextUrl)) {
        eventLabel = `${eventLabel} -> ${contextUrl}`;
      }

      const gtag = ensureGtag();
      if (!gtag) return;

      // Every text-valued param is truncated so GA4 doesn't silently drop it.
      gtag("event", "ui_click", {
        event_category: "ui_interaction",
        event_label: truncate(eventLabel),

        // GA4 standard parameters for clicks.
        link_url: truncate(href),
        link_text: truncate(textContent),
        link_classes: truncate(className),
        link_id: truncate(id),

        // Custom dimensions.
        element_tag: tagName,
        element_aria_label: truncate(ariaLabel),
        element_title: truncate(titleAttr),
        page_path: truncate(window.location.pathname),
        page_title: truncate(document.title),
      });
    };

    document.addEventListener("click", handleGlobalClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleGlobalClick, { capture: true });
    };
  }, [enabled]);

  if (!enabled) return null;

  // Only the GA library script is rendered here. The dataLayer/gtag bootstrap
  // and config now live in the effects above (via ensureGtag), so there's no
  // ordering dependency between this <Script> and the tracking effects.
  return (
    <Script
      src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
      strategy="afterInteractive"
    />
  );
}

export function GoogleAnalytics() {
  return (
    <Suspense fallback={null}>
      <AnalyticsTracker />
    </Suspense>
  );
}