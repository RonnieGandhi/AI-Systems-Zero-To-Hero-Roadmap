"use client";

import { useEffect, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";

function AnalyticsTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

  // Track page views on route changes
  useEffect(() => {
    if (!GA_ID || GA_ID === "G-XXXXXXXXXX") return;

    if (typeof window !== "undefined" && (window as any).gtag) {
      const url = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
      (window as any).gtag("config", GA_ID, {
        page_path: url,
      });
    }
  }, [pathname, searchParams, GA_ID]);

  // Track global clicks on the entire document (event delegation)
  useEffect(() => {
    if (!GA_ID || GA_ID === "G-XXXXXXXXXX") return;

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target) return;

      // Find closest clickable element
      const clickable = target.closest(
        "a, button, input[type='submit'], [role='button'], .cursor-pointer, .prose-section-heading, .circular-tracker-wrap, .accordion-toggle-wrap"
      );
      if (!clickable) return;

      const ariaLabel = clickable.getAttribute("aria-label") || "";
      const titleAttr = clickable.getAttribute("title") || "";
      const textContent = clickable.textContent?.trim().slice(0, 100) || "";
      const label = ariaLabel || titleAttr || textContent || "unlabeled";
      
      const id = clickable.id || "";
      const href = clickable.getAttribute("href") || "";
      const tagName = clickable.tagName.toLowerCase();
      const className = clickable.className || "";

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
          gtag('config', '${GA_ID}', {
            page_path: window.location.pathname,
          });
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
