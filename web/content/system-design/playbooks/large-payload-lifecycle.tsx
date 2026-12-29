import Link from "@/components/link";
import { ContentTable, FlowList } from "@/content/components";
import { registerCurriculumGuide } from "@/content/system-design/guide-registry";

registerCurriculumGuide({
  kind: "playbooks",
  slug: "large-payload-lifecycle",
  title: "Move Large Payloads Around the Request Tier",
  summary: "Keep application services in charge of authorization and metadata, but let clients and workers transfer large bytes directly to object storage and CDNs. Make validation the publication barrier.",
  order: 6,
  sections: [
    {
      type: "boundary",
      title: "Separate the control plane from the byte plane",
      icon: "◈",
      content: <div className="stack-md">
        <p>A 5 GB upload should not become a 5 GB proxy stream through every API instance. The application authenticates the owner, chooses an object key and policy, and returns a short-lived signed upload grant. The client transfers parts directly to object storage. Metadata records the intended object, not its entire payload.</p>
        <p>Object storage is not automatically the visible source of truth. A staging key proves bytes arrived, not that the file is complete, safe, or ready. Publication happens only after part checksums, length, content policy, and required processing are validated.</p>
      </div>,
    },
    {
      type: "upload",
      title: "Make upload completion a state transition",
      icon: "🔀",
      content: <div className="stack-md">
        <FlowList items={[
          { title: "Authorize the upload.", children: "Bind the signed grant to tenant, key, allowed operation, size/checksum expectations, and expiry." },
          { title: "Transfer parts directly.", children: "Retry individual parts with stable identifiers; application servers coordinate rather than carry the payload." },
          { title: "Complete and validate.", children: "Verify the manifest, length, and checksums, then quarantine or process the staged object." },
          { title: "Publish atomically.", children: "Mark the metadata generation active only when required derivatives and policy checks are ready." },
          { title: "Clean up abandoned work.", children: "Lifecycle rules expire incomplete parts and old staging generations without changing the active version." },
        ]} />
        <p>Deterministic output keys help retries, but encoder or processor versions change the bytes. Key derived artifacts by source and processing generation, then switch the manifest once. Do not expose a half-written output merely because its key is deterministic.</p>
      </div>,
    },
    {
      type: "delivery",
      title: "Authorize delivery separately from storage durability",
      icon: "⛨",
      content: <div className="stack-md">
        <ContentTable headers={["Payload", "Delivery choice", "Correctness boundary"]} rows={[
          { payload: "Immutable public media segment", choice: "Versioned object key plus long-lived CDN caching", boundary: "A new generation gets a new key; no purge needed for ordinary evolution" },
          { payload: "Private document or repository pack", choice: "Short-lived signed response or authenticated byte stream", boundary: "Tenant/ACL is checked before issue and cached content never becomes publicly shared" },
          { payload: "Expiring story or licensed media", choice: "Signed URL bounded by logical content expiry", boundary: "Storage TTL is cleanup; every authorization path enforces current visibility" },
          { payload: "Resumable large download", choice: "HTTP range requests through CDN or storage", boundary: "Content generation and range/checksum semantics agree; incomplete finalization is not visible" },
        ]} />
      </div>,
    },
    {
      type: "applications",
      title: "Use the same lifecycle for different media",
      icon: "⬡",
      content: <div className="stack-md">
        <p><Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox</Link> chunks and deduplicates content before committing a new file manifest. <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Transcoding</Link> produces versioned renditions before publishing a playback manifest. <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob storage</Link> makes multipart integrity and conditional object transitions the product itself. <Link prefetch={false} href="/system-design/problems/118-cicd-platform-gitlab-github-actions" className="content-internal-link">CI artifacts</Link> finalize only after direct upload validation.</p>
      </div>,
    },
  ],
});
