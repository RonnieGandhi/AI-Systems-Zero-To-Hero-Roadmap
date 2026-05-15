import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";

export const metadata: Metadata = {
  title: "Study Guide – The Design Round",
  description: "Strategy, Frameworks, and Core Concepts for System Design Interviews.",
};

export default function GuidePage() {
  return (
    <SiteShell>
      <div className="max-w-4xl mx-auto py-12 px-6">
        <h1 className="text-4xl font-bold mb-6">Study Strategy & Frameworks</h1>
        
        <p className="text-lg text-muted-foreground mb-8">
          For senior / staff engineers who already know the fundamentals but need to sharpen depth, nail tricky trade-offs, and plug gaps that cost rounds.
        </p>
        
        <div className="prose dark:prose-invert max-w-none">
          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-4">Study Strategy by Time Available</h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-border mb-4">
                <thead>
                  <tr className="bg-muted">
                    <th className="border border-border p-3 text-left">Time</th>
                    <th className="border border-border p-3 text-left">Focus</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-border p-3">1 week</td>
                    <td className="border border-border p-3">Batch 1 problems 1–15 only</td>
                  </tr>
                  <tr>
                    <td className="border border-border p-3">2 weeks</td>
                    <td className="border border-border p-3">All of Batch 1 (31 problems)</td>
                  </tr>
                  <tr>
                    <td className="border border-border p-3">3 weeks</td>
                    <td className="border border-border p-3">Batch 1 + Batch 2 problems 1–20</td>
                  </tr>
                  <tr>
                    <td className="border border-border p-3">4+ weeks</td>
                    <td className="border border-border p-3">Batch 1 + all Batch 2 + cherry-pick from Batch 3</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-sm text-muted-foreground mt-4">
              <strong>Per-problem approach (45 min each):</strong> Draw the HLD from memory first, read the file to note what you missed, focus on Fault Tolerance + Deep Dives + Interview Guide, and say the trade-offs aloud.
            </p>
          </section>

          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-4">45-Minute Interview Execution Framework</h2>
            <div className="bg-muted p-6 rounded-lg font-mono text-sm space-y-2">
              <p><strong>Minutes 0–5:</strong> Clarify requirements. Ask about scale. State assumptions.</p>
              <p><strong>Minutes 5–10:</strong> Back-of-envelope capacity estimation.</p>
              <p><strong>Minutes 10–20:</strong> High-level design. Draw the system.</p>
              <p><strong>Minutes 20–30:</strong> Deep dive 1–2 components.</p>
              <p><strong>Minutes 30–40:</strong> Bottlenecks + scaling.</p>
              <p><strong>Minutes 40–45:</strong> Questions.</p>
            </div>
          </section>

          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-4">Top 10 Concepts That Span Multiple Problems</h2>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Consistent Hashing:</strong> KV Store, Distributed Cache, Message Broker, CDN</li>
              <li><strong>Fan-out strategies:</strong> News Feed, Twitter, Instagram, Notification System</li>
              <li><strong>Idempotency keys:</strong> Payment, Rate Limiter, Job Scheduler, CDC Pipeline</li>
              <li><strong>CAP Theorem applied:</strong> KV Store, Chat, Distributed Cache, Consensus</li>
              <li><strong>Redis patterns:</strong> Typeahead, Rate Limiter, Live Reactions, Leaderboard</li>
              <li><strong>Kafka patterns:</strong> Message Broker, Stream Processing, CDC, Analytics</li>
              <li><strong>Saga pattern vs 2PC:</strong> Payment, Ticketing, Order Management, Digital Wallet</li>
              <li><strong>Geospatial indexing:</strong> Uber, Proximity, Geofencing, Food Delivery</li>
              <li><strong>JWT + token revocation:</strong> Auth, any problem involving user sessions</li>
              <li><strong>Write-ahead log (WAL):</strong> Stock Exchange, CDC, Event Sourcing, any durability question</li>
            </ul>
          </section>

          <section className="mb-12">
            <h2 className="text-2xl font-semibold mb-4">Red Flags Interviewers Watch For</h2>
            <ul className="list-disc pl-6 space-y-2 text-destructive">
              <li>No scale reasoning — saying "use a database" without sharding, indexing, or query pattern discussion.</li>
              <li>No failure handling — happy path only, never mentioning what happens when a node dies.</li>
              <li>Over-engineering — proposing Kafka + Flink + Redis + Cassandra for a problem that needs a CRUD app.</li>
              <li>Technology namedropping — "just use Elasticsearch" without explaining why or how it's configured.</li>
              <li>Ignoring consistency trade-offs — not acknowledging the CAP trade-off you're making.</li>
            </ul>
          </section>
        </div>
      </div>
    </SiteShell>
  );
}
