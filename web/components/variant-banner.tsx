import Link from "@/components/link";
import type { VariantOf } from "@/content/content-types";

function inline(text: string) {
  return text.split("`").map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

export function VariantBanner({ variant, area }: { variant: VariantOf; area: "system-design" | "machine-coding" }) {
  const href = `/${area}/problems/${variant.slug}`;
  const badge = variant.relation === "extension" ? "Extension level" : "Variant";
  const intro = variant.relation === "extension" ? "A harder follow-up to" : "Builds on";
  return (
    <aside className="variant-banner" aria-label={badge}>
      <span className="variant-banner-badge">{badge}</span>
      <p className="variant-banner-lead">
        {intro}{" "}
        <Link prefetch={false} href={href} className="content-internal-link">
          {variant.baseTitle}
        </Link>
        . {inline(variant.same)}
      </p>
      <p className="variant-banner-label">What changes here</p>
      <ul className="variant-banner-list">
        {variant.changes.map((c) => (
          <li key={c}>{inline(c)}</li>
        ))}
      </ul>
    </aside>
  );
}
