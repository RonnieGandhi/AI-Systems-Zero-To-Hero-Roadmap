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
  return ["/system-design", "/system-design/problems", "/system-design/sheets", "/tags", "/system-design/core-concepts"].some((prefix) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function getSelectedMachineCodingSheet(pathname: string): (typeof MACO_SHEETS)[number] {
  const exactActive = MACO_SHEETS.find((sheet) => pathname === sheet.href);
  if (exactActive) {
    return exactActive;
  }

  const active = MACO_SHEETS.find((sheet) => pathname.startsWith(`${sheet.href}/`));
  return active ?? MACO_SHEETS[0];
}

export function SiteShell({
  children,
  showSectionSwitcher = true,
}: {
  children: React.ReactNode;
  showSectionSwitcher?: boolean;
}) {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [user, setUser] = useState<{ name: string; email: string; picture: string } | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSigninOpen, setIsSigninOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const signinRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 1. Defer setting mounted and reading localStorage to avoid Next.js hydration mismatch and satisfy strict state rules
    const timer = setTimeout(() => {
      setMounted(true);
      const stored = localStorage.getItem("tdr_user");
      if (stored) {
        try {
          setUser(JSON.parse(stored));
        } catch {
          localStorage.removeItem("tdr_user");
        }
      }
    }, 0);

    // 2. Listen to session changes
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

    // 3. Handle click outside profile and sign-in dropdowns to close them
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setIsProfileOpen(false);
      }
      if (signinRef.current && !signinRef.current.contains(target)) {
        setIsSigninOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("tdr-auth-change", handleAuthChange);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // 4. Render standard Google button dynamically when sign-in dropdown opens
  useEffect(() => {
    if (isSigninOpen && window.google?.accounts?.id) {
      try {
        const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "1041938531065-defaultplaceholder.apps.googleusercontent.com";
        
        // Explicitly initialize identity context for the sign-in button if not already initialized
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

  const currentPath = pathname ?? "";
  const systemActive = isSystemDesignPath(currentPath);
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

  return (
    <div className="page-wrap">
      <header className="site-header">
        <Link prefetch={false} href="/" className="brand" aria-label="The Design Round home">
          <Image src="/logo.png" alt="TDR" width={48} height={48} priority />
          <span className="brand-name hidden md:inline">The Design Round</span>
        </Link>

        <nav className="site-nav" aria-label="Main navigation">
          <Link prefetch={false} href="/system-design/sheets/arch25" className={systemActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            <span className="hidden md:inline">System Design</span>
            <span className="inline md:hidden">HLD</span>
          </Link>
          <Link prefetch={false} href="/machine-coding/sheets/maco30" className={machineCodingActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            <span className="hidden md:inline">Machine Coding</span>
            <span className="inline md:hidden">LLD</span>
          </Link>
          {mounted && (
            <button
              type="button"
              className="nav-search-btn"
              onClick={() => setIsSearchOpen(true)}
              title="Search Prep Content (Ctrl+K)"
              aria-label="Search Prep Content"
            >
              <svg
                width="14"
                height="14"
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
        </nav>

        <div className="header-actions">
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

      {shouldShowSystemDesignSwitcher ? (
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
      ) : null}

      {shouldShowMachineCodingSwitcher ? (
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
      ) : null}

      <main>{children}</main>

      {/* ── GLOBAL FOOTER ── */}
      <footer className="site-footer">
        <div className="footer-content">
          <div className="footer-left">
            <span className="footer-brand">The Design Round</span>
            <p className="footer-copyright">
              © {new Date().getFullYear()} The Design Round. All rights reserved.
            </p>
          </div>
          <div className="footer-right">
            <Link prefetch={false} href="/privacy" className="footer-link">
              Privacy Policy
            </Link>
            <Link prefetch={false} href="/terms" className="footer-link">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>

      <CircularProgressTracker />
      <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </div>
  );
}
