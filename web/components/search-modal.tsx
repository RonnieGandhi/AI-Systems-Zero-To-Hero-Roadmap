"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { rankSearchResults, type SearchDocument } from "@/lib/search-index";
import { isTrackKey } from "@/lib/tracks";

type SearchItem = SearchDocument & {
  matchReason?: string;
};

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SearchItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<"All" | "Problems" | "Concepts" | "Sheets">("All");

  const inputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // 1. Fetch searchable items once when the modal is opened
  useEffect(() => {
    if (!isOpen) return;

    const fetchSearchItems = async () => {
      setIsLoading(true);
      try {
        const response = await fetch("/api/search");
        const data = await response.json();
        if (data.success && Array.isArray(data.items)) {
          setItems(data.items);
        }
      } catch (error) {
        console.error("Failed to load search index:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchSearchItems();
    setQuery("");
    setSelectedIndex(0);

    // Auto-focus input field
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);

    return () => clearTimeout(focusTimer);
  }, [isOpen]);

  // 2. Filter items based on query
  const filteredItems = useMemo(() => {
    const q = query.trim();
    if (!q) return [];

    let results = rankSearchResults(items, q, 25);

    if (activeTab === "Problems") {
      results = results.filter((i) => i.type === "hld-problem" || i.type === "lld-problem");
    } else if (activeTab === "Concepts") {
      results = results.filter((i) => i.type === "core-concept" || i.type === "technologies" || i.type === "playbooks" || i.type === "design-pattern" || i.type === "track-topic");
    } else if (activeTab === "Sheets") {
      results = results.filter((i) => i.type === "sheet");
    }

    return results;
  }, [items, query, activeTab]);

  const suggestedSheets = useMemo(() => {
    const sheets = items.filter((item) => item.type === "sheet");
    return [...sheets.slice(0, 3), ...sheets.filter((item) => isTrackKey(item.slug))];
  }, [items]);

  const suggestedContent = useMemo(() => {
    return items.filter((item) => item.type !== "sheet").slice(0, 3);
  }, [items]);

  // 3. Reset active index when query changes
  useEffect(() => {
    setSelectedIndex(0);
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [query]);

  // 4. Keyboard controls
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelectedIndex((prevIndex) =>
          filteredItems.length === 0 ? 0 : (prevIndex + 1) % filteredItems.length
        );
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelectedIndex((prevIndex) =>
          filteredItems.length === 0
            ? 0
            : (prevIndex - 1 + filteredItems.length) % filteredItems.length
        );
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (filteredItems.length > 0) {
          const selected = filteredItems[selectedIndex];
          if (selected) {
            router.push(selected.url);
            onClose();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, filteredItems, selectedIndex, onClose, router]);

  // 5. Scroll active item into view
  useEffect(() => {
    if (filteredItems.length === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const activeEl = container.querySelector(
      `[data-index="${selectedIndex}"]`
    ) as HTMLElement;

    if (activeEl) {
      const containerHeight = container.clientHeight;
      const activeHeight = activeEl.offsetHeight;
      const activeTop = activeEl.offsetTop;

      if (activeTop + activeHeight > container.scrollTop + containerHeight) {
        container.scrollTop = activeTop + activeHeight - containerHeight;
      } else if (activeTop < container.scrollTop) {
        container.scrollTop = activeTop;
      }
    }
  }, [selectedIndex, filteredItems]);

  // 6. Handle click outside
  const handleBackdropClick = (event: React.MouseEvent) => {
    if (modalRef.current && !modalRef.current.contains(event.target as Node)) {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="search-overlay" onClick={handleBackdropClick}>
      <div className="search-modal" ref={modalRef} role="dialog" aria-modal="true">
        {/* Search header */}
        <div className="search-input-wrap">
          <svg
            className="search-input-icon"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>

          <input
            ref={inputRef}
            type="text"
            className="search-input-field"
            placeholder="Search by name, alias, or company (e.g. uber, kafka, parking lot)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <span className="search-close-hint">ESC</span>
        </div>

        {/* Tabs (only show when there's a query to match the design) */}
        {query.trim().length > 0 && (
          <div className="search-tabs-container">
            <div className={`search-tab ${activeTab === "All" ? "active" : ""}`} onClick={() => setActiveTab("All")}>All</div>
            <div className={`search-tab ${activeTab === "Problems" ? "active" : ""}`} onClick={() => setActiveTab("Problems")}>Problems</div>
            <div className={`search-tab ${activeTab === "Concepts" ? "active" : ""}`} onClick={() => setActiveTab("Concepts")}>Concepts</div>
            <div className={`search-tab ${activeTab === "Sheets" ? "active" : ""}`} onClick={() => setActiveTab("Sheets")}>Sheets</div>
          </div>
        )}

        {/* Results Container */}
        <div className="search-results-container" ref={scrollContainerRef}>
          {isLoading ? (
            <div className="search-no-results">
              <svg
                className="animate-spin"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" strokeDasharray="40 20" />
              </svg>
              <span>Indexing pages...</span>
            </div>
          ) : !query.trim() ? (
            <div className="search-empty-state">
              {suggestedSheets.length > 0 && (
                <>
                  <div className="search-category-title">Top Sheets</div>
                  <div className="search-category-list">
                    {suggestedSheets.map((item) => (
                      <div
                        key={item.id}
                        className="search-category-item"
                        onClick={() => {
                          router.push(item.url);
                          onClose();
                        }}
                      >
                        <span>{item.title}</span>
                        <svg className="search-category-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {suggestedContent.length > 0 && (
                <>
                  <div className="search-category-title">Top Content</div>
                  <div className="search-category-list">
                    {suggestedContent.map((item) => (
                      <div
                        key={item.id}
                        className="search-category-item"
                        onClick={() => {
                          router.push(item.url);
                          onClose();
                        }}
                      >
                        <span>{item.title}</span>
                        <svg className="search-category-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="search-no-results">
              <span>No results found for &ldquo;{query}&rdquo;</span>
              <span style={{ fontSize: "0.85rem", opacity: 0.6 }}>
                Try searching for kafka, tinyurl, strategy, parking lot, solid, or consistent hashing.
              </span>
            </div>
          ) : (
            <div>
              {/* Group Title: dynamic based on query */}
              <div className="search-group-title">
                {`Search Results (${filteredItems.length})`}
              </div>

              {filteredItems.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <div
                    key={item.id}
                    data-index={idx}
                    className={`search-result-item ${
                      isSelected ? "search-result-item-selected" : ""
                    }`}
                    onClick={() => {
                      router.push(item.url);
                      onClose();
                    }}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <div className="search-result-main">
                      <div className="search-result-title-row">
                        <span
                          className={`search-badge-type ${
                            item.type === "hld-problem"
                              ? "search-badge-hld"
                              : item.type === "core-concept"
                              ? "search-badge-concept"
                              : item.type === "lld-problem"
                              ? "search-badge-lld"
                              : item.type === "track-topic"
                              ? "search-badge-concept"
                              : item.type === "sheet"
                              ? "search-badge-pattern"
                              : "search-badge-pattern"
                          }`}
                        >
                          {item.type === "hld-problem"
                            ? "HLD"
                            : item.type === "core-concept"
                            ? "Concept"
                            : item.type === "lld-problem"
                            ? "LLD"
                            : item.type === "track-topic"
                            ? "AI"
                            : item.type === "sheet"
                            ? "Sheet"
                            : "Pattern"}
                        </span>
                        <span className="search-result-title">{item.title}</span>
                        {"matchReason" in item && item.matchReason ? (
                          <span className="search-result-match">{item.matchReason}</span>
                        ) : null}
                      </div>
                      <span className="search-result-summary">{item.summary}</span>
                    </div>

                    <div className="search-result-meta">
                      <span className="search-badge-cat">{item.category}</span>
                      <svg
                        className="search-arrow"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M5 12h14" />
                        <path d="m12 5 7 7-7 7" />
                      </svg>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Search Footer */}
        <div className="search-footer">
          <div className="search-footer-shortcuts">
            <span className="search-shortcut-item">
              <span className="search-key">↵</span> to select
            </span>
            <span className="search-shortcut-item">
              <span className="search-key">↑</span>
              <span className="search-key">↓</span> to navigate
            </span>
            <span className="search-shortcut-item">
              <span className="search-key">esc</span> to close
            </span>
          </div>

          <div style={{ fontSize: "0.72rem", color: "var(--muted)", fontWeight: 500 }}>
            The Design Round Search
          </div>
        </div>
      </div>
    </div>
  );
}
