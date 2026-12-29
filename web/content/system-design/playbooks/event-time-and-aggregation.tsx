import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "event-time-and-aggregation",
  title: "Make Event-Time Answers Reproducible",
  summary: "Define event time, lateness, duplicate identity, and correction rules before choosing a window. Checkpoint processor state and make the sink apply the same result safely after replay.",
  order: 8,
  sections: [
    {
      type: "semantics",
      title: "Choose the question the window answers",
      icon: "⏱️",
      content: <div className="stack-md">
        <p>A count per minute can mean the minute an event happened, the minute it arrived, or the minute the processor got around to it. Those are different answers. Use event time for user activity, retain the occurrence timestamp, and define how long the pipeline waits for delayed facts.</p>
        <ContentTable headers={["Window", "Useful for", "State and correctness boundary"]} rows={[
          { window: "Tumbling", use: "Nonoverlapping hourly clicks or daily active users", boundary: "Each event belongs to one pane; late events need a correction or abandonment policy" },
          { window: "Sliding", use: "Five-minute fraud rate evaluated every minute", boundary: "Panes overlap, so state and duplicate handling multiply; output timing is not event timing" },
          { window: "Session", use: "A visit or trip separated by inactivity", boundary: "Late arrivals can merge sessions; the finalization rule must be deterministic" },
          { window: "Unbounded transition", use: "Enter/exit geofence or payment state change", boundary: "Do not invent a timeout just to close state; retain and garbage-collect by lifecycle" },
        ]} />
      </div>,
    },
    {
      type: "recovery",
      title: "Make the state, output, and checkpoint agree",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Assign identity and order scope.", children: "Use event_id for deduplication and a key such as user or item where order matters. Do not require global ordering for commutative sums." },
          { title: "Advance event-time progress.", children: "Watermarks estimate completeness; they do not prove no late event exists. State the allowed lateness and what happens afterward." },
          { title: "Checkpoint processor state.", children: "Save keyed windows, sequence/dedup metadata, and source positions at a consistent barrier." },
          { title: "Commit the sink safely.", children: "Use idempotent keys, source versions, deterministic outputs, or transactions. A processor checkpoint alone cannot undo a duplicate external effect." },
          { title: "Repair by replay.", children: "Reprocess from a known boundary, compare output with the previous version, and publish corrections without double counting." },
        ]} />
      </div>,
    },
    {
      type: "hot-state",
      title: "Scale state shape, not only message rate",
      icon: "⊞",
      content: <div className="stack-md">
        <p>Active series, dedup history, open sessions, and wide window panes often consume more memory than the incoming payloads suggest. Set retention by the correctness requirement. Count-Min Sketch can estimate frequency with bounded error, HyperLogLog can estimate cardinality, and neither returns exact membership or an exact leaderboard.</p>
        <p>For a hot item, shard additive work into subkeys and merge partials. Keep per-item order for a state machine such as a seat reservation. Salting a command whose order changes its result merely moves the correctness bug downstream.</p>
      </div>,
    },
    {
      type: "applications",
      title: "Pick the exactness the product can afford",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">Analytics</Link> needs late-event and replay-safe rollups. <Link prefetch={false} href="/system-design/problems/43-trending-topics" className="content-internal-link">Trending</Link> can accept approximate candidates with a bounded exact final ranking. <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing</Link> requires durable previous state and a real dwell scheduler, not a TTL that silently expires without an observer. <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Money</Link> stays in an exact ledger; approximate aggregation is not a substitute for reconciliation.</p>
      </div>,
    },
  ],
});
