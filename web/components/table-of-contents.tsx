"use client";

import React, { useEffect, useState } from "react";

const TOC_SELECTOR = ".problem-content-layout h2, .problem-content-layout h3, .problem-content-layout [data-toc]";

interface TocItem {
  id: string;
  title: string;
  level: number;
  icon?: string | null;
}

interface Props {
  initialItems?: TocItem[];
}

export function TableOfContents({ initialItems = [] }: Props) {
  const [activeId, setActiveId] = useState<string>("");
  const [items, setItems] = useState<TocItem[]>(initialItems);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    // This runs exactly once when the component mounts. 
    // By passing a dynamic key (like pathname) to this component from the parent, 
    // React guarantees it mounts *after* the new DOM is injected!
    const buildToc = () => {
      const headingElements = Array.from(
        document.querySelectorAll(TOC_SELECTOR)
      ).filter((el) => !el.closest(".build-this-answer, .wb-diagram, .depth-item > .prose-section-body")) as HTMLElement[];

      const newItems: TocItem[] = [];

      headingElements.forEach((el, index) => {
        const isH2 = el.tagName.toLowerCase() === "h2";
        let title = el.dataset.toc || el.textContent || "";
        let icon: string | null = null;

        if (isH2) {
          const titleSpan = el.querySelector(".prose-section-title");
          const iconSpan = el.querySelector(".prose-section-icon");
          if (titleSpan) title = titleSpan.textContent || title;
          if (iconSpan) icon = iconSpan.textContent;
        }

        if (!el.id) {
          el.id = `toc-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${index}`;
        }

        newItems.push({
          id: el.id,
          title,
          level: isH2 ? 2 : 3,
          icon,
        });
      });

      setItems(newItems);
    };

    buildToc();

    const handleScroll = () => {
      const headings = (Array.from(document.querySelectorAll(TOC_SELECTOR)) as HTMLElement[]).filter(
        (el) => el.getClientRects().length > 0 && !el.closest(".depth-item > .prose-section-body")
      );

      let currentActiveId = headings.length > 0 ? headings[0].id : "";
      const threshold = window.innerHeight * 0.5;

      for (const el of headings) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= threshold) {
          currentActiveId = el.id;
        } else {
          break;
        }
      }

      if (currentActiveId) {
        setActiveId(currentActiveId);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Auto-scroll the TOC container so the active item is always visible
  useEffect(() => {
    if (activeId) {
      const activeLinkEl = document.querySelector(`.toc-nav a[href="#${activeId}"]`) as HTMLElement;
      const tocNavEl = document.querySelector('.toc-nav') as HTMLElement;

      if (activeLinkEl && tocNavEl) {
        // Scroll only the TOC container, not the whole window
        const linkTop = activeLinkEl.offsetTop;
        const linkHeight = activeLinkEl.offsetHeight;
        const navHeight = tocNavEl.clientHeight;

        const targetScroll = linkTop - (navHeight / 2) + (linkHeight / 2);

        tocNavEl.scrollTo({
          top: targetScroll,
          behavior: 'smooth'
        });
      }
    }
  }, [activeId]);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      const details = el.closest("details");
      if (details) details.open = true;
      const yOffset = -100;
      const targetY = el.getBoundingClientRect().top + window.scrollY + yOffset;
      const startY = window.scrollY;
      const distance = targetY - startY;
      const duration = 200; // Fast 200ms scroll instead of native ~600ms
      let startTime: number | null = null;

      const animation = (currentTime: number) => {
        if (startTime === null) startTime = currentTime;
        const timeElapsed = currentTime - startTime;
        const progress = Math.min(timeElapsed / duration, 1);

        // ease-out-cubic formula for a snappy start and soft finish
        const ease = 1 - Math.pow(1 - progress, 3);

        window.scrollTo(0, startY + distance * ease);

        if (timeElapsed < duration) {
          requestAnimationFrame(animation);
        }
      };

      requestAnimationFrame(animation);
      setActiveId(id); // Optimistic update
    }
  };

  // Do not return null when empty to prevent layout shift on hydration

  return (
    <>
    {items.length > 1 ? (
      <button type="button" className="toc-mobile-button" onClick={() => setSheetOpen(true)}>
        Contents
      </button>
    ) : null}
    {sheetOpen ? (
      <div className="toc-sheet" onClick={() => setSheetOpen(false)}>
        <ul>
          {items.map((item) => (
            <li key={item.id} className={item.level === 3 ? "toc-sheet-sub" : undefined}>
              <a
                href={`#${item.id}`}
                onClick={(e) => {
                  setSheetOpen(false);
                  handleClick(e, item.id);
                }}
              >
                {item.title}
              </a>
            </li>
          ))}
        </ul>
      </div>
    ) : null}
    <nav className="toc-nav sticky top-24 w-64 max-h-[calc(100vh-8rem)] overflow-y-auto hidden lg:block shrink-0">
      <h3 className="text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--muted)] mb-6 pb-2 border-b border-[color-mix(in_srgb,var(--line),transparent_80%)]">
        Table of Content
      </h3>
      <ul className="space-y-1 border-l-2 border-[var(--line)] relative mt-6">
        {(() => {
          // Find the ID of the currently active H2 group
          const activeIndex = items.findIndex(i => i.id === activeId);
          let activeGroupH2Id = "";
          if (activeIndex !== -1) {
            if (items[activeIndex].level === 2) {
              activeGroupH2Id = items[activeIndex].id;
            } else {
              for (let i = activeIndex - 1; i >= 0; i--) {
                if (items[i].level === 2) {
                  activeGroupH2Id = items[i].id;
                  break;
                }
              }
            }
          }

          let currentH2Id = "";

          return items.map((item) => {
            if (item.level === 2) {
              currentH2Id = item.id;
            }

            // Only show H3 if it belongs to the active H2 group
            const isVisible = item.level === 2 || currentH2Id === activeGroupH2Id;
            if (!isVisible) return null;

            const isActive = activeId === item.id;
            const isH2 = item.level === 2;

            return (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(e) => handleClick(e, item.id)}
                  className={`toc-link block -ml-[2px] border-l-2 py-1 text-sm transition-all duration-200 ${isH2 ? "pl-4 font-medium" : "pl-10 text-xs"
                    } ${isActive
                      ? "toc-link-active"
                      : "border-transparent text-[var(--muted)]"
                    }`}
                >
                  {item.icon && <span className="mr-2">{item.icon}</span>}
                  {item.title}
                </a>
              </li>
            );
          });
        })()}
      </ul>
    </nav>
    </>
  );
}
