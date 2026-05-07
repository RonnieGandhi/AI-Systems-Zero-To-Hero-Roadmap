"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SectionSwitcher, type SwitcherItem } from "@/components/section-switcher";
import { ThemeToggle } from "@/components/theme-toggle";

const HLD_SHEETS: readonly SwitcherItem[] = [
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
  const sheetActive = !coreActive;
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
        <div className="section-switcher-wrap" aria-label="Machine coding switcher" />
      ) : null}

      <main>{children}</main>
    </div>
  );
}
