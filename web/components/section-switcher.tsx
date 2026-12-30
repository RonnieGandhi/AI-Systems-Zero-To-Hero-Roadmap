import Link from "@/components/link";

export type SwitcherItem = {
  key: string;
  label: string;
  href: string;
  description: string;
};

type SectionSwitcherProps = {
  leftItems: readonly SwitcherItem[];
  selectedLeftItem: SwitcherItem;
  leftActive: boolean;
  rightLabel: string;
  rightHref: string;
  rightActive: boolean;
  description: string;
  menuAriaLabel: string;
};

export function SectionSwitcher({
  leftItems,
  selectedLeftItem,
  leftActive,
  rightLabel,
  rightHref,
  rightActive,
  description,
  menuAriaLabel,
}: SectionSwitcherProps) {
  return (
    <div className="section-switcher-wrap">
      <div className="section-switcher" aria-label="Sheet switcher">
        <div className={leftActive ? "nav-dropdown nav-tab-switch nav-tab-switch-active" : "nav-dropdown nav-tab-switch"}>
          <Link prefetch={false} href={selectedLeftItem.href} className={leftActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
            {selectedLeftItem.label}
          </Link>
          {leftItems.length > 1 ? (
            <>
              <span className="nav-tab-divider" aria-hidden="true" />
              <span className="nav-tab-sheet" aria-hidden="true">
                <span className="nav-caret">▾</span>
              </span>
              <div className="nav-menu" role="menu" aria-label={menuAriaLabel}>
                {leftItems.map((item) => (
                  <Link prefetch={false} key={item.key} href={item.href} className={selectedLeftItem.key === item.key ? "nav-item-active" : undefined}>
                    {item.label}
                  </Link>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <Link prefetch={false} href={rightHref} className={rightActive ? "nav-tab-main nav-tab-main-active" : "nav-tab-main"}>
          {rightLabel}
        </Link>
      </div>
    </div>
  );
}