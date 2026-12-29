import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";
import Link from "@/components/link";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "hot-state-with-an-authority",
  title: "Keep Hot State Fast Without Losing the Truth",
  summary: "A cache, feed, counter, or presence record is an accelerator. Give it an authority, a freshness contract, and a way to recover before putting it on the serving path.",
  order: 1,
  sections: [
    {
      type: "authority",
      title: "Start with the state you cannot afford to invent",
      icon: "◈",
      content: <div className="stack-md">
        <p>Fast reads are easy to draw. The useful design question is which store is allowed to change reality. A durable mapping, account balance, reservation, or permission needs an authoritative owner. Redis, a materialized feed, a search document, and a Pub/Sub frame are different kinds of derived state, and none becomes authoritative because it is convenient to query.</p>
        <p>Write that ownership boundary next to the component. A URL redirect may trust a cached destination only while its expiry and deletion state are valid. A presence service can expose <code>unknown</code> when its lease store fails, but it must not turn that failure into a claim that every user is offline.</p>
      </div>,
    },
    {
      type: "read-write-contract",
      title: "Specify the serving and invalidation contract",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Read the derived state.", children: "Return a hit only if it satisfies the current authorization, visibility, and expiry rules." },
          { title: "Admit a miss carefully.", children: "Coalesce equivalent fills and cap concurrent origin reads. A high hit ratio does not protect one expired hot key." },
          { title: "Commit the authority.", children: "Finish the durable write before acknowledging the domain change. Cache-aside then deletes or updates affected derived entries." },
          { title: "Repair missed propagation.", children: "Use an outbox, change stream, bounded TTL, versioned key, or reconciliation scan appropriate to the required freshness." },
          { title: "Recover from loss.", children: "Rebuild the projection from durable state. A queue position or checkpoint must agree with the derived update before replay resumes." },
        ]} />
        <p>Deleting after a database commit is common, not magically atomic. A failed delete needs a retry or bounded staleness. A read that races a write can repopulate an old value unless the fill carries a version, lease, or short freshness bound. Choose the mechanism that addresses the actual race rather than saying <code>cache-aside</code> and stopping.</p>
      </div>,
    },
    {
      type: "working-set",
      title: "Size distinct state, not request volume",
      icon: "⊞",
      content: <div className="stack-md">
        <p>A million reads of one profile need one cached profile. A million reads scattered across a million active profiles need a million entries. Throughput determines lookup capacity; active key cardinality and value size determine memory.</p>
        <ContentTable headers={["Question", "Design consequence"]} rows={[
          { question: "How many distinct active keys exist?", answer: "Estimate stored bytes including keys, metadata, encoding, replicas, and headroom." },
          { question: "What fraction of reads can miss together?", answer: "Limit origin concurrency and coalesce fills. A high hit ratio does not protect one expired hot key." },
          { question: "Can one entity dominate?", answer: "Use short-lived local copies, read replicas, hot-key detection, or subkey aggregation without changing authority." },
          { question: "What can be stale?", answer: "Give each field its own freshness rule. Permissions, expiry, and deletion may require an authoritative check even when the payload is cached." },
        ]} />
      </div>,
    },
    {
      type: "applications",
      title: "Use the same boundary in different designs",
      icon: "⬡",
      content: <div className="stack-md">
        <p>In a <Link prefetch={false} href="/system-design/problems/01-url-shortener" className="content-internal-link">URL shortener</Link>, the durable mapping owns the destination and tombstone. Redis only removes a storage lookup. In a <Link prefetch={false} href="/system-design/problems/06-news-feed-system" className="content-internal-link">news feed</Link>, precomputed item IDs reduce assembly work, but serving still filters deleted, blocked, and private content. In a <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">presence system</Link>, a device lease is volatile state with an explicit expiry model, while reconnect refreshes current state after an unreliable push.</p>
        <p>Skip the distributed cache when one database already meets the latency and throughput target. The extra copy is justified by measured reuse and origin relief, not by the presence of Redis in a reference architecture.</p>
      </div>,
    },
  ],
});
