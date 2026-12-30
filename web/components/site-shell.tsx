"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    google?: any;
    __google_gis_initialized__?: boolean;
  }
}
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { SectionSwitcher, type SwitcherItem } from "@/components/section-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { CircularProgressTracker } from "@/components/circular-progress-tracker";
import { SearchModal } from "@/components/search-modal";
import { StudyPathBanner } from "@/components/study-path-banner";
import { TrackIcon } from "@/components/track-icon";
import { getTrack, getTrackFromPath, TRACK_SERIES_NAME, TRACKS } from "@/lib/tracks";

const HLD_SHEETS: readonly SwitcherItem[] = [
  {
    key: "arch25",
    label: "Arch 25",
    href: "/system-design/sheets/arch25",
    description: "Crash sheet for broad HLD readiness.",
  },
  {
    key: "arch50",
    label: "Arch 50",
    href: "/system-design/sheets/arch50",
    description: "Serious SDE2/Senior prep across core and advanced systems.",
  },
  {
    key: "arch75",
    label: "Arch 75",
    href: "/system-design/sheets/arch75",
    description: "Overprepared track with high-signal variants and specialization.",
  },
  {
    key: "archAll",
    label: "Arch All",
    href: "/system-design/sheets/archAll",
    description: "Complete list of all available problems.",
  },
] as const;

const SYSTEM_MENU = [...HLD_SHEETS] as const;

const MACO_SHEETS: readonly SwitcherItem[] = [
  {
    key: "maco30",
    label: "MaCo 30",
    href: "/machine-coding/sheets/maco30",
    description: "Core 30 machine-coding problems — highest ROI for interviews.",
  },
  {
    key: "maco60",
    label: "MaCo 60",
    href: "/machine-coding/sheets/maco60",
    description: "MaCo 30 plus extended coverage across all categories.",
  },
  {
    key: "macoAll",
    label: "MaCo All",
    href: "/machine-coding/sheets/macoAll",
    description: "Complete list of all machine-coding problems.",
  },
] as const;

const MACHINE_CODING_MENU = [...MACO_SHEETS] as const;

const TRACK_MENU: readonly SwitcherItem[] = TRACKS.map((track) => ({
  key: track.key,
  label: track.name,
  href: track.href,
  description: track.description,
}));

function getSelectedHldSheet(pathname: string): (typeof HLD_SHEETS)[number] {
  const exactActive = HLD_SHEETS.find((sheet) => pathname === sheet.href);
  if (exactActive) {
    return exactActive;
  }

  const match = pathname.match(/^\/(?:system-design\/sheets|sheets)\/([^/]+)/);
  if (match?.[1]) {
    const key = match[1] as (typeof HLD_SHEETS)[number]["key"];
    const byKey = HLD_SHEETS.find((sheet) => sheet.key === key);
    if (byKey) {
      return byKey;
    }
  }

  const active = HLD_SHEETS.find((sheet) => pathname.startsWith(`${sheet.href}/`));
  return active ?? HLD_SHEETS[0];
}

function isSystemDesignPath(pathname: string): boolean {
  return ["/system-design/problems", "/system-design/sheets", "/tags", "/system-design/core-concepts"].some((prefix) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isPrepPlanPath(pathname: string): boolean {
  return pathname === "/prep-plan" || pathname.startsWith("/prep-plan/");
}

function getSelectedMachineCodingSheet(pathname: string): (typeof MACO_SHEETS)[number] {
  const exactActive = MACO_SHEETS.find((sheet) => pathname === sheet.href);
  if (exactActive) {
    return exactActive;
  }

  const active = MACO_SHEETS.find((sheet) => pathname.startsWith(`${sheet.href}/`));
  return active ?? MACO_SHEETS[0];
}

export interface SiteShellProps {
  children: React.ReactNode;
  showSectionSwitcher?: boolean;
  sidebar?: React.ReactNode;
  isHomePage?: boolean;
}

export function SiteShell({
  children,
  showSectionSwitcher = true,
  sidebar,
  isHomePage = false,
}: SiteShellProps) {
  const pathname = usePathname();
  const currentPath = pathname ?? "";
  const activeTrack = getTrackFromPath(currentPath);
  const isTrackSheetPage = activeTrack?.href === currentPath;
  const isArticlePage = currentPath.includes("/problems/") || currentPath.includes("/core-concepts/") || currentPath.includes("/design-patterns/") || (Boolean(activeTrack) && !isTrackSheetPage);

  const [mounted, setMounted] = useState(false);
  const [isMac, setIsMac] = useState(true);
  const [isGettingStartedOpen, setIsGettingStartedOpen] = useState(!isArticlePage);
  const [isInterviewRoundsOpen, setIsInterviewRoundsOpen] = useState(!isArticlePage);

  useEffect(() => {
    setIsGettingStartedOpen(!isArticlePage);
    setIsInterviewRoundsOpen(!isArticlePage);
  }, [isArticlePage]);

  const [user, setUser] = useState<{ name: string; email: string; picture: string; username?: string } | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSigninOpen, setIsSigninOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isNavDropdownOpen, setIsNavDropdownOpen] = useState(false);
  const [isSheetsDropdownOpen, setIsSheetsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const signinRef = useRef<HTMLDivElement>(null);
  const navDropdownRef = useRef<HTMLDivElement>(null);
  const sheetsDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setIsMac(navigator.platform.toUpperCase().indexOf('MAC') >= 0 || /Mac|iPod|iPhone|iPad/.test(navigator.userAgent));
    }
    const timer = setTimeout(() => {
      setMounted(true);
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === "object") {
            // If the user object is missing the username field (e.g. from an old session),
            // fetch it silently in the background so they don't have to log out.
            if (!parsed.username) {
              fetch("/api/user/profile")
                .then(res => res.json())
                .then(data => {
                  if (data.success && data.username) {
                    const updatedUser = { ...parsed, username: data.username };
                    setUser(updatedUser);
                    localStorage.setItem("tdr_user", JSON.stringify(updatedUser));
                  } else {
                    setUser(parsed);
                  }
                })
                .catch(() => setUser(parsed));
            } else {
              setUser(parsed);
            }
          } else {
            localStorage.removeItem("tdr_user");
          }
        } catch {
          localStorage.removeItem("tdr_user");
        }
      }
    }, 0);

    const handleAuthChange = () => {
      const updated = localStorage.getItem("tdr_user");
      if (!updated) {
        setUser(null);
      } else {
        try {
          setUser(JSON.parse(updated));
        } catch {
          setUser(null);
        }
      }
    };

    window.addEventListener("tdr-auth-change", handleAuthChange);

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setIsProfileOpen(false);
      }
      if (signinRef.current && !signinRef.current.contains(target)) {
        setIsSigninOpen(false);
      }
      if (navDropdownRef.current && !navDropdownRef.current.contains(target)) {
        setIsNavDropdownOpen(false);
      }
      if (sheetsDropdownRef.current && !sheetsDropdownRef.current.contains(target)) {
        setIsSheetsDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("tdr-auth-change", handleAuthChange);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (isSigninOpen && window.google?.accounts?.id) {
      try {
        const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";

        if (!window.__google_gis_initialized__) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: async (response: { credential: string }) => {
              try {
                const res = await fetch("/api/auth/google", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ credential: response.credential }),
                });
                const data = await res.json();
                if (data.success) {
                  setUser(data.user);
                  localStorage.setItem("tdr_user", JSON.stringify(data.user));
                  window.dispatchEvent(new Event("tdr-auth-change"));
                  setIsSigninOpen(false);
                } else {
                  console.error("Backend auth failed:", data.message);
                }
              } catch (err) {
                console.error("Failed to connect to authentication backend:", err);
              }
            },
            use_fedcm_for_prompt: false,
          });
          window.__google_gis_initialized__ = true;
        }

        window.google.accounts.id.renderButton(
          document.getElementById("google-signin-btn-container"),
          {
            theme: "outline",
            size: "large",
            width: 220,
            shape: "pill",
          }
        );
      } catch (e) {
        console.error("Failed to render Google sign-in button:", e);
      }
    }
  }, [isSigninOpen]);

  const handleLogout = async () => {
    localStorage.removeItem("tdr_user");
    localStorage.removeItem("tdr_sync_merged");
    if (window.google?.accounts?.id) {
      window.google.accounts.id.disableAutoSelect();
    }
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch (e) {
      console.error("Failed to clear secure session:", e);
    }
    window.dispatchEvent(new Event("tdr-auth-change"));
    setIsProfileOpen(false);
  };

  const prepPlanActive = isPrepPlanPath(currentPath);
  const guideActive = currentPath === "/guide" || currentPath.startsWith("/guide/");
  const systemActive = isSystemDesignPath(currentPath) || (currentPath === "/system-design");
  const machineCodingActive = currentPath === "/machine-coding" || currentPath.startsWith("/machine-coding/");

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  const machineCodingDesignPatternsActive =
    currentPath === "/machine-coding/design-patterns" || currentPath.startsWith("/machine-coding/design-patterns/");
  const machineCodingSheetActive = machineCodingActive && !machineCodingDesignPatternsActive;
  const selectedMachineCodingSheet = getSelectedMachineCodingSheet(currentPath);
  const coreActive =
    currentPath === "/core-concepts" ||
    currentPath.startsWith("/core-concepts/") ||
    currentPath === "/system-design/core-concepts" ||
    currentPath.startsWith("/system-design/core-concepts/");
  const selectedHldSheet = getSelectedHldSheet(currentPath);
  const leaderboardActive = currentPath === "/leaderboard";
  const sheetActive = !coreActive;
  const sectionDescription = coreActive
    ? "Build foundational distributed-systems concepts before deep dives."
    : selectedHldSheet.description;

  const isSystemDesignListPage =
    currentPath.startsWith("/system-design/sheets/") ||
    currentPath.startsWith("/sheets/") ||
    currentPath === "/system-design/core-concepts" ||
    currentPath === "/core-concepts";

  const isMachineCodingListPage =
    currentPath.startsWith("/machine-coding/sheets/") ||
    currentPath === "/machine-coding/design-patterns";

  const shouldShowSystemDesignSwitcher = showSectionSwitcher && systemActive && isSystemDesignListPage;
  const shouldShowMachineCodingSwitcher = showSectionSwitcher && machineCodingActive && isMachineCodingListPage;
  const shouldShowTrackSwitcher = showSectionSwitcher && isTrackSheetPage;

  const sidebarContent = (
    <div
      className="flex-1 flex flex-col overflow-y-auto pb-4 w-full h-full"
      style={{ maskImage: 'linear-gradient(to bottom, black 95%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, black 95%, transparent 100%)' }}
      onClick={(e) => {
        if ((e.target as HTMLElement).tagName === 'A') {
          setIsMobileSidebarOpen(false);
        }
      }}
    >
      <div className="pt-4 px-4 pb-4 border-b border-[var(--line)] flex flex-col shrink-0">
        <h3
          onClick={() => setIsGettingStartedOpen(!isGettingStartedOpen)}
          className={`text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] text-center cursor-pointer flex items-center justify-center gap-2 group transition-colors hover:opacity-80 ${isGettingStartedOpen ? 'mb-2 pb-4 border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]' : 'pb-0'}`}
        >
          Getting Started
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 opacity-50 group-hover:opacity-100 ${isGettingStartedOpen ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
        </h3>
        <div className={`flex flex-col gap-1.5 overflow-hidden transition-all duration-300 ease-in-out ${isGettingStartedOpen ? 'max-h-[300px] opacity-100' : 'max-h-0 opacity-0'}`}>
          <Link
            prefetch={false}
            href="/prep-plan"
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${prepPlanActive
              ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
              }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="M9 14l2 2 4-4" /></svg>
            Prep Plan
          </Link>
          <Link
            prefetch={false}
            href="/guide"
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${guideActive
              ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
              }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>
            Study Guide
          </Link>
          <Link
            prefetch={false}
            href="/leaderboard"
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${leaderboardActive
              ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
              }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></svg>
            Leaderboard
          </Link>
        </div>
      </div>

      <div className="pt-4 px-4 pb-4 border-b border-[var(--line)] flex flex-col shrink-0">
        <h3
          onClick={() => setIsInterviewRoundsOpen(!isInterviewRoundsOpen)}
          className={`text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] text-center cursor-pointer flex items-center justify-center gap-2 group transition-colors hover:opacity-80 ${isInterviewRoundsOpen ? 'mb-2 pb-4 border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]' : 'pb-0'}`}
        >
          Interview Rounds
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 opacity-50 group-hover:opacity-100 ${isInterviewRoundsOpen ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
        </h3>
        <div className={`flex flex-col gap-1.5 overflow-hidden transition-all duration-300 ease-in-out ${isInterviewRoundsOpen ? 'max-h-[300px] opacity-100' : 'max-h-0 opacity-0'}`}>
          <Link
            prefetch={false}
            href="/system-design/sheets/arch25"
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${systemActive && !prepPlanActive
              ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
              }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
            System Design (HLD)
          </Link>
          <Link
            prefetch={false}
            href="/machine-coding/sheets/maco30"
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${machineCodingActive
              ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
              }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>
            Machine Coding (LLD)
          </Link>
          {TRACKS.map((track) => (
            <Link
              key={track.key}
              prefetch={false}
              href={track.href}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${activeTrack?.key === track.key
                ? 'bg-[color-mix(in_srgb,var(--primary),transparent_85%)] text-[var(--primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
                }`}
            >
              <TrackIcon track={track.key} />
              {track.name}
            </Link>
          ))}

          <div className="px-3 py-2 mt-1 rounded-lg text-sm font-medium text-[var(--text-muted)] cursor-not-allowed flex items-center justify-between border border-transparent">
            <div className="flex items-center gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
              Behavioral
            </div>
            <span className="text-[9px] uppercase tracking-wider font-bold bg-[var(--bg-panel)] px-1.5 py-0.5 rounded border border-[var(--line)]">Soon</span>
          </div>
        </div>
      </div>

      {/* Contextual Sheet List (if on a sheet page without a specific problem list) */}
      {isSystemDesignListPage && !sidebar && (
        <div className="pt-4 px-4 pb-4 flex flex-col gap-1.5 shrink-0">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] mb-4 pb-4 text-center border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]">
            System Design Sheet
          </h3>
          {HLD_SHEETS.map(sheet => (
            <Link
              key={sheet.key}
              prefetch={false}
              href={sheet.href}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${selectedHldSheet.key === sheet.key
                ? 'bg-[var(--bg-panel-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
                }`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
              {sheet.label}
            </Link>
          ))}
        </div>
      )}

      {isMachineCodingListPage && !sidebar && (
        <div className="pt-4 px-4 pb-4 flex flex-col gap-1.5 shrink-0">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] mb-4 pb-4 text-center border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]">
            Machine Coding Sheet
          </h3>
          {MACO_SHEETS.map(sheet => (
            <Link
              key={sheet.key}
              prefetch={false}
              href={sheet.href}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${selectedMachineCodingSheet.key === sheet.key
                ? 'bg-[var(--bg-panel-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
                }`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
              {sheet.label}
            </Link>
          ))}
        </div>
      )}

      {isTrackSheetPage && !sidebar && (
        <div className="pt-4 px-4 pb-4 flex flex-col gap-1.5 shrink-0">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.15em] text-[var(--primary)] mb-4 pb-4 text-center border-b border-[color-mix(in_srgb,var(--line),transparent_50%)]">
            AI Stack Sheet
          </h3>
          {TRACKS.map(track => (
            <Link
              key={track.key}
              prefetch={false}
              href={track.href}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${activeTrack?.key === track.key
                ? 'bg-[var(--bg-panel-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)]'
                }`}
            >
              <TrackIcon track={track.key} size={14} />
              {track.name}
            </Link>
          ))}
        </div>
      )}

      {/* Contextual Problem List (if active) */}
      {sidebar && (
        <div className="flex-1 min-h-0 pt-4">
          {sidebar}
        </div>
      )}
    </div>
  );

  return (
    <div className="page-wrap">
      {/* ── BANNER ── */}
      <div className="relative z-50 bg-gradient-to-r from-[#0d9488] to-[#0891b2] text-white text-xs sm:text-sm py-2 px-4 text-center font-medium shadow-sm flex items-center justify-center gap-2">
        <span role="img" aria-label="fire">🔥</span>
        <span className="hidden sm:inline"><strong className="text-[#ffe066] tracking-wide drop-shadow-sm">Flash Sale: 100% off.</strong> (Just kidding, it's FREE.)</span>
        <span className="sm:hidden"><strong className="text-[#ffe066] tracking-wide drop-shadow-sm">100% Free.</strong> No paywalls, just good vibes!</span>
      </div>

      <header className="relative z-50 site-header flex items-center justify-between">
        <div className="flex items-center justify-start flex-none sm:flex-1 gap-2">
          {!isHomePage && (
            <button
              type="button"
              className="lg:hidden p-1.5 -ml-1 text-[var(--text-secondary)] hover:bg-[var(--bg-panel-hover)] hover:text-[var(--text-primary)] rounded-md transition-colors cursor-pointer"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
            </button>
          )}
          <Link prefetch={false} href="/" className="brand" aria-label="The Design Round home">
            <Image src="/logo.png" alt="TDR" width={40} height={40} priority className="sm:w-12 sm:h-12" />
            <span className="brand-name hidden lg:inline">The Design Round</span>
          </Link>
        </div>

        {/* ── CENTER NAVIGATION ── */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* ── INTERVIEW ROUNDS DROPDOWN ── */}
          <div
            className="relative flex justify-center shrink-0 py-2 cursor-pointer"
            ref={navDropdownRef}
            onPointerEnter={(e) => e.pointerType === "mouse" && setIsNavDropdownOpen(true)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setIsNavDropdownOpen(false)}
          >
            <button
              onClick={() => setIsNavDropdownOpen(!isNavDropdownOpen)}
              className="cursor-pointer flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-colors text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)]"
            >
              <span className="hidden sm:inline">Interview Rounds</span>
              <span className="sm:hidden">Rounds</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 ${isNavDropdownOpen ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>

            {isNavDropdownOpen && (
              <div className="absolute top-full left-1/2 -translate-x-1/2 mt-0 w-64 bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl shadow-xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="p-2 flex flex-col gap-1">
                  <Link
                    prefetch={false}
                    href="/system-design/sheets/arch25"
                    onClick={() => setIsNavDropdownOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                  >
                    <div className="bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] p-1.5 rounded-md">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                    </div>
                    System Design (HLD)
                  </Link>
                  <Link
                    prefetch={false}
                    href="/machine-coding/sheets/maco30"
                    onClick={() => setIsNavDropdownOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                  >
                    <div className="bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] p-1.5 rounded-md">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>
                    </div>
                    Machine Coding (LLD)
                  </Link>
                  {TRACKS.map((track) => (
                    <Link
                      key={track.key}
                      prefetch={false}
                      href={track.href}
                      onClick={() => setIsNavDropdownOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                    >
                      <div className="bg-[color-mix(in_srgb,var(--primary),transparent_90%)] text-[var(--primary)] p-1.5 rounded-md">
                        <TrackIcon track={track.key} />
                      </div>
                      {track.name}
                    </Link>
                  ))}
                  <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-[color-mix(in_srgb,var(--fg),transparent_60%)] cursor-not-allowed">
                    <div className="bg-[color-mix(in_srgb,var(--line),transparent_50%)] p-1.5 rounded-md">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                    </div>
                    Behavioral
                    <span className="ml-auto text-[9px] uppercase tracking-wider font-bold bg-[var(--bg-panel)] px-1.5 py-0.5 rounded border border-[var(--line)]">Soon</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── SHEETS DROPDOWN ── */}
          <div
            className="relative hidden sm:flex justify-center shrink-0 py-2 cursor-pointer"
            ref={sheetsDropdownRef}
            onPointerEnter={(e) => e.pointerType === "mouse" && setIsSheetsDropdownOpen(true)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setIsSheetsDropdownOpen(false)}
          >
            <button
              onClick={() => setIsSheetsDropdownOpen(!isSheetsDropdownOpen)}
              className="cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold transition-colors text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)]"
            >
              <span>Sheets</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 ${isSheetsDropdownOpen ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>

            {isSheetsDropdownOpen && (
              <div className="absolute top-full left-1/2 -translate-x-1/2 mt-0 w-max min-w-[12rem] bg-[var(--bg-panel)] border border-[var(--line)] rounded-xl shadow-xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="p-2 flex flex-col gap-1 max-h-[70vh] overflow-y-auto">
                  <div className="px-3 pt-2 pb-1 text-[10px] uppercase font-bold text-[var(--muted)] tracking-wider">System Design (HLD)</div>
                  {SYSTEM_MENU.map((sheet) => (
                    <Link
                      key={sheet.key}
                      prefetch={false}
                      href={sheet.href}
                      onClick={() => setIsSheetsDropdownOpen(false)}
                      className="flex flex-col px-3 py-2 rounded-lg text-sm transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                    >
                      <span className="font-medium">{sheet.label}</span>
                    </Link>
                  ))}

                  <div className="px-3 pt-3 pb-1 text-[10px] uppercase font-bold text-[var(--muted)] tracking-wider border-t border-[var(--line)] mt-1">Machine Coding (LLD)</div>
                  {MACHINE_CODING_MENU.map((sheet) => (
                    <Link
                      key={sheet.key}
                      prefetch={false}
                      href={sheet.href}
                      onClick={() => setIsSheetsDropdownOpen(false)}
                      className="flex flex-col px-3 py-2 rounded-lg text-sm transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                    >
                      <span className="font-medium">{sheet.label}</span>
                    </Link>
                  ))}

                  <div className="px-3 pt-3 pb-1 text-[10px] uppercase font-bold text-[var(--muted)] tracking-wider border-t border-[var(--line)] mt-1">{TRACK_SERIES_NAME}</div>
                  {TRACKS.map((track) => (
                    <Link
                      key={track.key}
                      prefetch={false}
                      href={track.href}
                      onClick={() => setIsSheetsDropdownOpen(false)}
                      className="flex flex-col px-3 py-2 rounded-lg text-sm transition-colors text-[var(--fg)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)] hover:text-[var(--primary)]"
                    >
                      <span className="font-medium">{track.title}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ── LEADERBOARD LINK ── */}
          <Link
            prefetch={false}
            href="/leaderboard"
            className="cursor-pointer flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold transition-colors !text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary),transparent_90%)]"
          >
            <span className="hidden sm:inline !text-[var(--primary)]">Leaderboard</span>
            <span className="sm:hidden !text-[var(--primary)]">Rank</span>
          </Link>
        </div>

        <div className="header-actions flex items-center justify-end flex-none sm:flex-1 gap-1.5 sm:gap-3">
          {mounted && (
            <button
              type="button"
              className="nav-search-btn hidden sm:flex items-center justify-between w-48 lg:w-64 px-3 py-1.5 rounded-full bg-[color-mix(in_srgb,var(--bg-panel),transparent_10%)] border border-[var(--line)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-panel-hover)] transition-colors"
              onClick={() => setIsSearchOpen(true)}
              title={`Search Prep Content (${isMac ? '⌘K' : 'Ctrl+K'})`}
              aria-label="Search Prep Content"
            >
              <div className="flex items-center gap-2">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <span className="text-sm font-medium">Search</span>
              </div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-[var(--line)] bg-[var(--bg-panel)] text-[var(--muted)] tracking-widest hidden lg:inline-block">
                {isMac ? "⌘K" : "Ctrl+K"}
              </span>
            </button>
          )}

          {mounted && (
            <button
              type="button"
              className="nav-search-btn flex sm:hidden items-center justify-center w-9 h-9 rounded-full bg-[color-mix(in_srgb,var(--bg-panel),transparent_10%)] border border-[var(--line)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-panel-hover)] transition-colors"
              onClick={() => setIsSearchOpen(true)}
              title={`Search Prep Content (${isMac ? '⌘K' : 'Ctrl+K'})`}
              aria-label="Search Prep Content"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>
          )}

          {mounted && (
            user ? (
              <div className="profile-menu" ref={dropdownRef}>
                <button
                  type="button"
                  className="profile-menu-trigger"
                  onClick={() => setIsProfileOpen(!isProfileOpen)}
                  aria-label="User profile menu"
                >
                  <img
                    src={user.picture}
                    alt={user.name}
                    className="profile-dp"
                    referrerPolicy="no-referrer"
                  />
                </button>

                {isProfileOpen && (
                  <div className="profile-dropdown">
                    <div className="profile-dropdown-info">
                      <span className="profile-dropdown-name">{user.name}</span>
                      <span className="profile-dropdown-email">{user.email}</span>
                    </div>
                    {user.username && (
                      <Link
                        href={`/profile/${user.username}`}
                        className="profile-dropdown-link flex items-center gap-2 px-3 py-2 text-sm text-[var(--fg)] hover:bg-[var(--bg-panel-hover)] transition-colors w-full"
                        onClick={() => setIsProfileOpen(false)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                        Profile
                      </Link>
                    )}
                    <div className="profile-dropdown-divider"></div>
                    <button
                      type="button"
                      className="profile-dropdown-logout"
                      onClick={handleLogout}
                    >
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="signin-menu" ref={signinRef}>
                <button
                  type="button"
                  className="signin-button"
                  onClick={() => setIsSigninOpen(!isSigninOpen)}
                >
                  Sign In
                </button>

                {isSigninOpen && (
                  <div className="signin-dropdown">
                    <span className="signin-dropdown-title">Sign in to The Design Round</span>
                    <div id="google-signin-btn-container" className="google-btn-wrapper"></div>
                  </div>
                )}
              </div>
            )
          )}
          <ThemeToggle />
        </div>
      </header>

      <div className="app-body">
        {/* ── MOBILE SIDEBAR DRAWER ── */}
        {!isHomePage && isMobileSidebarOpen && (
          <div className="fixed inset-0 z-[100] lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
              onClick={() => setIsMobileSidebarOpen(false)}
            />
            <aside className="relative w-72 max-w-[85vw] bg-[var(--bg)] border-r border-[var(--line)] flex flex-col h-full shadow-2xl animate-in slide-in-from-left duration-300">
              <div className="p-4 border-b border-[var(--line)] flex items-center justify-between shrink-0">
                <Link prefetch={false} href="/" className="flex items-center gap-2" aria-label="The Design Round home" onClick={() => setIsMobileSidebarOpen(false)}>
                  <Image src="/logo.png" alt="TDR" width={28} height={28} priority />
                  <span className="font-bold text-[15px] tracking-tight text-[var(--fg)]">The Design Round</span>
                </Link>
                <button
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className="p-2 -mr-2 text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--bg-panel-hover)] rounded-md transition-colors"
                  aria-label="Close navigation menu"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
              </div>
              {sidebarContent}
            </aside>
          </div>
        )}

        {!isHomePage && (
          <aside className="w-64 shrink-0 border-r border-[var(--line)] hidden lg:flex flex-col sticky top-[72px] h-[calc(100vh-72px)]">
            {sidebarContent}
          </aside>
        )}
        <main className="main-content flex flex-col">
          <StudyPathBanner />
          {shouldShowSystemDesignSwitcher ? (
            <div className="w-full flex justify-center pb-6">
              <SectionSwitcher
                leftItems={SYSTEM_MENU}
                selectedLeftItem={selectedHldSheet}
                leftActive={sheetActive}
                rightLabel="Core Concepts"
                rightHref="/system-design/core-concepts"
                rightActive={coreActive}
                description={sectionDescription}
                menuAriaLabel="HLD sheets"
              />
            </div>
          ) : null}

          {shouldShowMachineCodingSwitcher ? (
            <div className="w-full flex justify-center pb-6">
              <SectionSwitcher
                leftItems={MACHINE_CODING_MENU}
                selectedLeftItem={selectedMachineCodingSheet}
                leftActive={machineCodingSheetActive}
                rightLabel="Design Patterns"
                rightHref="/machine-coding/design-patterns"
                rightActive={machineCodingDesignPatternsActive}
                description={machineCodingDesignPatternsActive ? "Master reusable object-oriented design patterns." : selectedMachineCodingSheet.description}
                menuAriaLabel="Machine coding sheets"
              />
            </div>
          ) : null}

          {shouldShowTrackSwitcher && activeTrack ? (
            <div className="w-full flex justify-center pb-6">
              <SectionSwitcher
                leftItems={TRACK_MENU.slice(0, 1)}
                selectedLeftItem={TRACK_MENU[0]}
                leftActive={activeTrack.key === "ai-infra"}
                rightLabel={getTrack("applied-ai").name}
                rightHref={getTrack("applied-ai").href}
                rightActive={activeTrack.key === "applied-ai"}
                description={activeTrack.description}
                menuAriaLabel="AI stack sheets"
              />
            </div>
          ) : null}

          <div className="flex-1 w-full">
            {children}
          </div>
        </main>
      </div>

      {/* ── GLOBAL FOOTER ── */}
      <footer className="site-footer">
        <div className="footer-content">
          <div className="footer-left">
            <span className="footer-brand">The Design Round</span>
            <p className="footer-copyright">
              © {new Date().getFullYear()} The Design Round. All rights reserved.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <a href="https://www.linkedin.com/company/the-design-round/" target="_blank" rel="noopener noreferrer" className="text-[var(--muted)] hover:text-[#0077b5] transition-colors" aria-label="LinkedIn">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" /></svg>
            </a>
            <a href="https://www.youtube.com/@TheDesignRound" target="_blank" rel="noopener noreferrer" className="text-[var(--muted)] hover:text-[#ff0000] transition-colors" aria-label="YouTube">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M21.582 6.186a2.6 2.6 0 0 0-1.824-1.842C18.15 3.9 12 3.9 12 3.9s-6.15 0-7.758.444a2.6 2.6 0 0 0-1.824 1.842C2 7.824 2 12 2 12s0 4.176.418 5.814a2.6 2.6 0 0 0 1.824 1.842C5.85 20.1 12 20.1 12 20.1s6.15 0 7.758-.444a2.6 2.6 0 0 0 1.824-1.842C22 16.176 22 12 22 12s0-4.176-.418-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" /></svg>
            </a>
          </div>
          <div className="footer-right">
            <Link prefetch={false} href="/contact" className="footer-link">
              Contact
            </Link>
            <Link prefetch={false} href="/privacy" className="footer-link">
              Privacy Policy
            </Link>
            <Link prefetch={false} href="/terms" className="footer-link">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>

      {/* <CircularProgressTracker /> */}
      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </div>
  );
}
