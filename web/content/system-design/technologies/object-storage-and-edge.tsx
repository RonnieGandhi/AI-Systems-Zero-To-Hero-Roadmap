import Link from "@/components/link";
import { ContentTable } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "technologies",
  slug: "object-storage-and-edge",
  title: "Object Storage and CDN: Lifecycle Before Throughput",
  summary: "Store large immutable payloads by generation, move bytes directly between clients and storage, and use the CDN for cacheable delivery. Keep metadata, permissions, and publication under application control.",
  order: 3,
  sections: [
    {
      type: "responsibilities",
      title: "Assign the blob, metadata, and delivery jobs separately",
      icon: "◈",
      content: <div className="stack-md">
        <p>Object storage fits large, mostly immutable values addressed by key: source videos, document versions, repository packs, logs, and backup generations. It is not a low-latency relational database for tiny mutable fields. Keep ownership, state, retention, and active-generation metadata in the appropriate store.</p>
        <p>A CDN avoids a distant origin trip for a cacheable representation and absorbs repeated egress. It does not make an uncacheable private response public-safe, nor does a storage lifecycle rule enforce application-level expiry. Those are separate responsibilities.</p>
      </div>,
    },
    {
      type: "lifecycle",
      title: "Publish only after the bytes are trustworthy",
      icon: "🔀",
      content: <div className="stack-md">
        <ContentTable headers={["Stage", "Storage role", "Application contract"]} rows={[
          { stage: "Authorize", role: "Short-lived presigned operation bound to a key and policy", contract: "Authenticate owner, size/checksum expectations, tenant, and expiry" },
          { stage: "Stage", role: "Multipart parts and unvalidated source object", contract: "Not publicly visible; abandoned uploads have lifecycle cleanup" },
          { stage: "Process", role: "Versioned derivatives and scratch objects", contract: "Idempotent tasks, source/processing-generation keys, and retry-safe output" },
          { stage: "Activate", role: "Manifest and immutable active generation", contract: "Atomic metadata switch after integrity, policy, and required derivative checks" },
          { stage: "Deliver", role: "Origin for CDN ranges or direct signed reads", contract: "Current ACL/expiry decides access; logical visibility can precede physical deletion" },
        ]} />
      </div>,
    },
    {
      type: "cache",
      title: "The cache key includes the access contract",
      icon: "⛨",
      content: <div className="stack-md">
        <p>Immutable public objects can use long TTLs and versioned keys. Private content needs a signed response or carefully scoped cache key and must never leak across tenants. Authorization expiry and story expiry should bound signed URL lifetime. Origin shields and request coalescing protect storage when many edges miss the same hot object.</p>
        <p>Measure delivered egress and origin-miss egress separately. A high cache-hit ratio does not remove the bandwidth bill at the edge, and a low hit ratio on unique content may make the CDN useful mainly for connection reuse and DDoS protection.</p>
      </div>,
    },
    {
      type: "alternatives",
      title: "Choose block or file storage for a different access model",
      icon: "⇆",
      content: <div className="stack-md">
        <p>Database volumes need low-latency random block I/O. Shared file storage fits hierarchical mounts and POSIX semantics. Object storage fits large HTTP-addressed blobs and easy CDN integration. Do not put a Git DAG or a hot relational index on object storage because its durability marketing sounds attractive.</p>
        <p>The <Link prefetch={false} href="/system-design/playbooks/large-payload-lifecycle" className="content-internal-link">large-payload playbook</Link> gives the publication state machine. See it applied in <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox</Link> and <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">video transcoding</Link>.</p>
      </div>,
    },
  ],
});
