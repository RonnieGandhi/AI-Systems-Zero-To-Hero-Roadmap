import Link from "@/components/link";

export function CurriculumApplications({ links }: { links: Array<{ slug: string; title: string; reason: string }> }) {
  if (links.length === 0) return null;
  return (
    <section className="curriculum-applications" aria-labelledby="curriculum-applications-title">
      <p className="eyebrow">Applied in</p>
      <h2 id="curriculum-applications-title">See the decision in a real design</h2>
      <div className="curriculum-application-grid">
        {links.map((link) => (
          <Link key={link.slug} prefetch={false} href={`/system-design/problems/${link.slug}`} className="curriculum-application">
            <strong>{link.title}</strong>
            <span>{link.reason}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
