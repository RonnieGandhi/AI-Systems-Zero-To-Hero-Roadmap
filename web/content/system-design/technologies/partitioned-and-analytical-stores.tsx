import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "partitioned-and-analytical-stores",
  title: "Partitioned and Analytical Stores: Design for the Read Path",
  summary: "Use wide-column stores for partitioned operational access and columnar analytics for scans and rollups. Model keys around query locality, source versions, and the required consistency boundary.",
  order: 10,
  sections: [
    {
      type: "operational",
      title: "Wide-column storage starts with the partition key",
      icon: "◫",
      content: <div className="stack-md">
        <p>Cassandra and DynamoDB fit high-volume key-based reads and writes where access patterns are known in advance. Model the partition and clustering keys so a request touches a bounded set of partitions. A reverse dashboard query often needs its own projection and repair path, not an ad hoc cross-partition join.</p>
        <ContentTable headers={["Decision", "Why it matters"]} rows={[
          { decision: "Partition key and bucket count", consequence: "Controls data locality, hot partitions, reverse-query fan-in, and migration difficulty" },
          { decision: "Consistency level and conditional write", consequence: "Defines read/write coordination and alias/reservation arbitration; not a universal linearizability guarantee" },
          { decision: "Logged multi-partition batch", consequence: "Can aid eventual atomic application but is not general isolation across tables" },
          { decision: "TTL and tombstone policy", consequence: "Physical cleanup is separate from application visibility and repair/compaction behavior" },
        ]} />
      </div>,
    },
    {
      type: "analytical",
      title: "Columnar storage rewards ordered, bounded scans",
      icon: "📊",
      content: <div className="stack-md">
        <p>ClickHouse and similar analytical stores fit time-window rollups, event history, aggregations, and large scans. Order the table by the dimensions used to locate a report, pre-aggregate expensive recurring queries, and keep interactive dashboards away from raw unbounded event scans.</p>
        <p>A mutable aggregate needs a replay-safe identity and merge/version semantics. A stream processor&apos;s checkpoint does not prevent a duplicate sink write by itself. Choose deterministic aggregation keys, idempotent updates, or a table engine whose semantics match the correction model.</p>
      </div>,
    },
    {
      type: "freshness",
      title: "Keep authority and derived freshness visible",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Operational records can be authoritative while an analytical projection is intentionally stale. Show the applied event time or source position. If a dashboard is five minutes behind, that is a measurable product state rather than an unexplained discrepancy.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/ordered-facts-and-derived-views" className="content-internal-link">projection playbook</Link> covers replay and version boundaries. See partitioned mappings in <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">URL Shortener</Link>, social adjacency in <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph</Link>, and rollups in <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">User Analytics</Link>.</p>
      </div>,
    },
    {
      type: "alternatives",
      title: "Do not choose a store by a scalability slogan",
      icon: "⇆",
      content: <div className="stack-md">
        <p>PostgreSQL remains preferable for relational integrity and moderate measured scale. A time-series store is better for native retention/downsampling, while a warehouse fits large offline joins. A graph database helps traversal-heavy queries, but adjacency projections can be cheaper for one-hop-heavy social workloads.</p>
        <p>Pick the store whose physical layout matches the hot query and invariant. Then justify its operational cost, recovery, and freshness behavior in the design.</p>
      </div>,
    },
  ],
});
