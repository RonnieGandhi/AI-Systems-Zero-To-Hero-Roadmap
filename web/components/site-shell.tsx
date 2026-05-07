"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";

const HLD_SHEETS = [
  {
    key: "arch30",
    label: "Arch30",
    href: "/system-design/sheets/arch30",
    description: "Highest ROI foundation set for interviews.",
  },
  {
    key: "arch70",
    label: "Arch70",
    href: "/system-design/sheets/arch70",
    description: "Arch30 plus broad category expansion.",
  },
  {
    key: "arch100",
    label: "Arch100",
    href: "/system-design/sheets/arch100",
    description: "Arch70 plus advanced and niche systems.",
  },
  {
    key: "archAll",
    label: "ArchAll",
    href: "/system-design/sheets/archAll",
    description: "Complete list of all available problems.",
  },
] as const;

const SYSTEM_MENU = [...HLD_SHEETS] as const;

function getSelectedHldSheet(pathname: string): (typeof HLD_SHEETS)[number] {
  const active = HLD_SHEETS.find((sheet) => pathname === sheet.href);
  return active ?? HLD_SHEETS[0];
}

function isSystemDesignPath(pathname: string): boolean {
  return ["/", "/system-design", "/problems", "/sheets", "/categories", "/tags", "/core-concepts"].some((prefix) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function SiteShell({
  children,
  showSectionSwitcher = true,
}: {
  children: React.ReactNode;
  showSectionSwitcher?: boolean;
}) {
  const pathname = usePathname();
  const currentPath = pathname ?? "";
  const systemActive = isSystemDesignPath(currentPath);
  const machineCodingActive = currentPath === "/machine-coding" || currentPath.startsWith("/machine-coding/");
  const coreActive =
    currentPath === "/core-concepts" ||
    currentPath.startsWith("/core-concepts/") ||
    currentPath === "/system-design/core-concepts" ||
    currentPath.startsWith("/system-design/core-concepts/");
  const selectedHldSheet = getSelectedHldSheet(currentPath);
  const sectionDescription = coreActive
    ? "Build foundational distributed-systems concepts before deep dives."
    : selectedHldSheet.description;
  const shouldShowSystemDesignSwitcher = showSectionSwitcher && systemActive;

  // This keeps SiteShell ready for a separate Machine Coding switcher in future.
  const shouldShowMachineCodingSwitcher = false;

  return (
    <div className="page-wrap">
      <header className="site-header">
        <Link href="/" className="brand">
          ArchPrep
        </Link>

        <nav className="site-nav" aria-label="Main navigation">
          <Link href="/system-design/sheets/arch30" className={systemActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            System Design
          </Link>
          <Link href="/machine-coding" className={machineCodingActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            Machine Coding
          </Link>
        </nav>

        <ThemeToggle />
      </header>

      {shouldShowSystemDesignSwitcher ? (
        <div className="section-switcher-wrap">
          <div className="section-switcher" aria-label="Sheet switcher">
            <div className={coreActive ? "nav-dropdown nav-tab-switch" : "nav-dropdown nav-tab-switch nav-tab-active"}>
              <Link href={selectedHldSheet.href} className="nav-tab-main">
                {selectedHldSheet.label}
              </Link>
              <span className="nav-tab-divider" aria-hidden="true" />
              <span className="nav-tab-sheet" aria-hidden="true">
                <span className="nav-caret">▾</span>
              </span>
              <div className="nav-menu" role="menu" aria-label="HLD sheets">
                {SYSTEM_MENU.map((item) => (
                  <Link
                    key={item.key}
                    href={item.href}
                    className={selectedHldSheet.key === item.key ? "nav-item-active" : undefined}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <Link href="/system-design/core-concepts" className={coreActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
              Core Concepts
            </Link>
          </div>
          <p className="muted section-switcher-desc">{sectionDescription}</p>
        </div>
      ) : null}

      {shouldShowMachineCodingSwitcher ? (
        <div className="section-switcher-wrap" aria-label="Machine coding switcher" />
      ) : null}

      <main>{children}</main>
    </div>
  );
}
