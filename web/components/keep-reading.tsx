import Link from "@/components/link";

export type PageLink = { href: string; title: string };

/** Where to go after an article: related pages, then the previous and next in the path. */
export function KeepReading({ heading = "Related", related = [], previous, next }: {
  heading?: string;
  related?: PageLink[];
  previous?: PageLink | null;
  next?: PageLink | null;
}) {
  if (!related.length && !previous && !next) return null;
  return (
    <nav className="keep-reading" aria-label="Keep reading">
      <h2 id="keep-reading">Keep reading</h2>
      {related.length ? (
        <>
          <p className="keep-reading-label">{heading}</p>
          <ul>
            {related.map((page) => (
              <li key={page.href}>
                <Link prefetch={false} href={page.href}>{page.title}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="keep-reading-steps">
        {previous ? (
          <Link prefetch={false} href={previous.href} rel="prev">
            <span>Previous</span>
            {previous.title}
          </Link>
        ) : null}
        {next ? (
          <Link prefetch={false} href={next.href} rel="next" className="keep-reading-next">
            <span>Next</span>
            {next.title}
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
