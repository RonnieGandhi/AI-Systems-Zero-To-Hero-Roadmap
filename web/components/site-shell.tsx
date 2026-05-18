"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SectionSwitcher, type SwitcherItem } from "@/components/section-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { CircularProgressTracker } from "@/components/circular-progress-tracker";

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
  return ["/system-design", "/problems", "/sheets", "/categories", "/tags", "/core-concepts"].some((prefix) =>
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
  const currentPath = pathname ?? "";
  const systemActive = isSystemDesignPath(currentPath);
  const machineCodingActive = currentPath === "/machine-coding" || currentPath.startsWith("/machine-coding/");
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
        <Link href="/" className="brand" aria-label="The Design Round home">
          <Image src="/logo.png" alt="TDR" width={48} height={48} priority />
          <span className="brand-name">The Design Round</span>
        </Link>

        <nav className="site-nav" aria-label="Main navigation">
          <Link href="/system-design/sheets/arch25" className={systemActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            System Design
          </Link>
          <Link href="/machine-coding/sheets/maco30" className={machineCodingActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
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
            <Link href="/privacy" className="footer-link">
              Privacy Policy
            </Link>
            <Link href="/terms" className="footer-link">
              Terms of Service
            </Link>
          </div>
        </div>
      </footer>

      <CircularProgressTracker />
    </div>
  );
}
