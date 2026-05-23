"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";

type SearchItem = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  difficulty: number;
  type: "hld-problem" | "core-concept" | "lld-problem" | "design-pattern";
  url: string;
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
    const q = query.trim().toLowerCase();
    if (!q) {
      // Suggest some top items when search query is empty
      // Return a balanced subset of 8 items across all 4 content types
      const suggestedHld = items.filter((item) => item.type === "hld-problem").slice(0, 3);
      const suggestedConcepts = items.filter((item) => item.type === "core-concept").slice(0, 2);
      const suggestedLld = items.filter((item) => item.type === "lld-problem").slice(0, 2);
      const suggestedPatterns = items.filter((item) => item.type === "design-pattern").slice(0, 1);
      return [...suggestedHld, ...suggestedConcepts, ...suggestedLld, ...suggestedPatterns];
    }

    return items.filter((item) => {
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      );
    });
  }, [items, query]);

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
            placeholder="Search problems, design patterns, categories..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <span className="search-close-hint">ESC</span>
        </div>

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
                {!query ? "Suggested Topics" : `Search Results (${filteredItems.length})`}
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
                              : "search-badge-pattern"
                          }`}
                        >
                          {item.type === "hld-problem"
                            ? "HLD"
                            : item.type === "core-concept"
                            ? "Concept"
                            : item.type === "lld-problem"
                            ? "LLD"
                            : "Pattern"}
                        </span>
                        <span className="search-result-title">{item.title}</span>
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
