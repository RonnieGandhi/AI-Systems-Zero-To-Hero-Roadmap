import Link from "@/components/link";
import type { CurriculumLink, CurriculumMapping } from "@/content/content-types";

const groups = [
  { key: "concepts", title: "Understand the mechanism", base: "/system-design/core-concepts" },
  { key: "playbooks", title: "Make the design decision", base: "/system-design/playbooks" },
  { key: "technologies", title: "Choose the implementation", base: "/system-design/technologies" },
] as const;

function GuideLink({ link, base }: { link: CurriculumLink; base: string }) {
  return (
    <li>
      <Link prefetch={false} href={`${base}/${link.slug}`} className="content-internal-link">{link.title}</Link>
      <p>{link.reason}</p>
    </li>
  );
}

export function BuildThisAnswer({ curriculum }: { curriculum: CurriculumMapping }) {
  return (
    <details className="build-this-answer">
      <summary>
        <span>Build this answer</span>
        <small>Follow the choices in this design back to their mechanisms and implementation guides.</small>
      </summary>
      <div className="build-this-answer-groups">
        {groups.map((group) => curriculum[group.key].length > 0 ? (
          <section key={group.key}>
            <h2>{group.title}</h2>
            <ul>{curriculum[group.key].map((link) => <GuideLink key={link.slug} link={link} base={group.base} />)}</ul>
          </section>
        ) : null)}
      </div>
    </details>
  );
}
