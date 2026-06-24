import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "15-video-streaming-platform",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "VOD-first (YouTube/Netflix style). Nail HLS vs DASH segment model, transcoding ladder, CDN edge caching with pre-signed URLs, and view-count aggregation without blocking playback.",
    arch50:
      "Add live streaming (LL-HLS), DRM key delivery, per-title encoding, and cold-start / viral video hot-key mitigation on origin.",
    arch75:
      "Staff: multi-CDN failover, cost of egress at 1B hours/month, and how to migrate encoding profiles without re-transcoding the entire library.",
  },
  preamble: {
    prompt:
      "Design a video streaming platform like YouTube or Netflix. Users upload videos, the platform transcodes them into multiple quality levels, and viewers stream with adaptive bitrate playback. Support upload, playback, and view count analytics.",
    clarifyingQuestions: [
      {
        question: "VOD, live, or both?",
        why: "VOD is upload → transcode → CDN cache. Live adds ingest RTMP/SRT, low-latency segment publishing, and no full-file pre-transcode.",
      },
      {
        question: "What's the average video length and upload volume?",
        why: "10-min avg × 500K uploads/day = transcoding farm sizing. 1-hour 4K uploads dominate queue depth.",
      },
      {
        question: "Do we need DRM or is signed URLs enough?",
        why: "Premium content needs Widevine/FairPlay license server. User-generated content often uses time-limited pre-signed CDN URLs.",
      },
      {
        question: "View counts — real-time or eventually consistent?",
        why: "Real-time counters create hot keys on viral videos. Batch aggregation (Kafka → Flink) is standard for display counts.",
      },
    ],
    inScope: [
      "Video upload, transcoding pipeline, and metadata storage",
      "Adaptive bitrate playback (HLS/DASH)",
      "CDN edge delivery with pre-signed URLs",
      "View count aggregation",
      "Capacity estimation for storage and egress",
    ],
    outOfScope: [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "Full DRM license server internals",
      "Content moderation pipeline (#81)",
    ],
    assumptions: [
      "500K new uploads/day, avg 10 min, 1080p source",
      "200M DAU, avg 1 hour watch time/day",
      "99.9% playback availability; upload can retry",
      "5 renditions per video: 360p–1080p + audio-only",
    ],
  },
  probes: [
    {
      question: "HLS or DASH — and how does adaptive bitrate actually work?",
      answer:
        "HLS (Apple) uses MPEG-TS or fMP4 segments + m3u8 manifest listing variant playlists. DASH (ISO) uses MPD manifest with SegmentTemplate. Both expose a bitrate ladder; the player monitors buffer fill rate and switches renditions. Choose HLS for Apple/TV ecosystem; DASH for broader codec flexibility (AV1). Segment size: 2–6 sec — smaller = faster adaptation but more HTTP requests. Player logic: if buffer < 5 sec, downgrade; if buffer > 15 sec and bandwidth headroom, upgrade. Never switch mid-segment — wait for next keyframe-aligned boundary.",
      level: "senior",
    },
    {
      question: "Walk through the transcoding pipeline for a 10-minute 1080p upload.",
      answer:
        "Upload → S3 multipart (client direct or via upload proxy) → SQS/Kafka event triggers transcode job. Worker pulls source, runs FFmpeg pipeline: probe → decode → scale to 5 renditions (360/480/720/1080 + audio) → encode (H.264/HEVC per device policy) → package into 4-sec fMP4 segments + generate master manifest. Output to S3 origin bucket partitioned by video_id/rendition/. Metadata service records renditions, duration, checksums. Typical 10-min 1080p: ~15 min wall-clock on 1 GPU worker for 5 renditions. Priority queue: premium creators and shorter videos first. Spot instances for batch; on-demand for SLA tier.",
      level: "senior",
    },
    {
      question: "How do pre-signed URLs work at the CDN edge?",
      answer:
        "Origin (S3) is private. Playback API returns manifest URL signed with CloudFront/Fastly signed URL or signed cookie: HMAC over resource path + expiry + optional IP restriction. Edge validates signature locally — no origin round-trip for auth. Short TTL (1–4 hours) limits leak window. For segment URLs, sign the wildcard path /video/{id}/* once via cookie rather than per-segment signing (1000+ segments per video). Key rotation via dual active signing keys. Staff depth: mention token binding to session ID to prevent URL sharing on premium content.",
      level: "senior",
    },
    {
      question: "A video goes viral — 500K concurrent viewers. What breaks?",
      answer:
        "Origin egress, not CDN — if cache hit ratio is healthy. Mitigations: (1) CDN cache segments with long TTL (immutable content — segment URL never changes); (2) origin shield PoP collapses origin fetches to 1 per segment globally; (3) pre-warm top segments on publish for trending feed; (4) separate 'hot video' bucket with higher CDN priority. View count aggregation breaks first: 500K/sec increments on one video_id. Fix: partition counter by viewer shard (video_id + random_bucket) → aggregate in Flink every 10 sec → display approximate count. Accept ±5% on display; exact count in analytics warehouse.",
      level: "staff",
    },
    {
      question: "How do you aggregate view counts without lying about 'views'?",
      answer:
        "Define view: ≥30 sec watched or ≥25% of video (YouTube-style). Player beacons heartbeat every 10 sec to ingest API (batched, fire-and-forget). Kafka topic partitioned by video_id. Flink session window: dedupe by (user_id, video_id) per 24h — one counted view per user per day. Increment Redis HyperLogLog for unique viewers + separate counter for total watch-minutes. Display count: read Redis aggregate; flush to Cassandra/Postgres hourly for durability. Don't synchronously increment on every play start — that's a hot-key trap and counts scrubbed bots.",
      level: "senior",
    },
    {
      question: "Upload finishes but transcoding fails halfway. User experience?",
      answer:
        "State machine: UPLOADING → UPLOADED → TRANSCODING → READY | FAILED. On partial failure (e.g., 1080p encode OOM): publish best-effort — ship 720p/480p renditions that succeeded, mark 1080p 'pending retry'. Player gets master manifest with available renditions only. Dead-letter queue for failed jobs; exponential backoff retry 3×. After 3 failures: notify creator, keep source in S3 for manual re-trigger. Idempotent job IDs (video_id + rendition) prevent duplicate encode on retry.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (single region, HLS only)",
      description:
        "Monolith handles upload metadata + playback URLs. S3 origin, single FFmpeg worker pool, CloudFront CDN. PostgreSQL for video metadata. Synchronous transcode on upload (works up to ~1K uploads/day).",
      components: ["Monolith", "S3", "FFmpeg workers", "CloudFront", "PostgreSQL"],
      trigger: "Transcode queue backlog exceeds 2 hours; playback stalls on upload spike",
    },
    {
      phase: "Phase 2 — Scale (async transcode, ABR ladder)",
      description:
        "Kafka job queue + GPU worker autoscaling. Multi-rendition HLS with master manifest. Pre-signed CDN URLs. Redis for view count aggregates. Separate upload service (multipart) from playback API.",
      components: ["Kafka", "GPU transcode fleet", "Redis counters", "Signed CDN URLs", "Metadata service"],
      trigger: "Viral video origin egress spike; view count Redis hot key",
    },
    {
      phase: "Phase 3 — Global (multi-CDN, per-title encoding)",
      description:
        "Multi-region S3 with cross-region replication. Origin shield + secondary CDN failover. Per-title encoding (skip 1080p for low-complexity content). Flink view aggregation. AV1 renditions for supported devices.",
      components: ["Multi-CDN", "Origin shield", "Flink analytics", "Per-title encoding", "Cross-region replication"],
      trigger: "Single CDN outage causes 30-min playback blackout; encoding cost exceeds storage cost",
    },
  ],
  operational: {
    slos: [
      { metric: "Playback start p99 latency", target: "< 2 sec", rationale: "Manifest fetch + first segment from edge" },
      { metric: "Playback availability", target: "99.9%", rationale: "Core product — ~43 min downtime/month" },
      { metric: "Transcode completion p95", target: "< 30 min", rationale: "Upload-to-ready for 10-min 1080p video" },
      { metric: "CDN cache hit ratio", target: "> 95%", rationale: "Origin egress cost control" },
    ],
    incidents: [
      {
        scenario: "CDN cache miss storm on new viral video",
        detection: "Origin egress 10× baseline; CloudFront origin error rate spikes",
        mitigation: "Enable origin shield; pre-warm top 50 segments via cache-prefetch API; temporarily extend segment TTL; rate-limit manifest requests per IP",
      },
      {
        scenario: "Transcode worker pool exhausted during upload spike",
        detection: "Kafka consumer lag > 100K; upload-to-ready SLA breach alerts",
        mitigation: "Autoscale GPU workers; deprioritize re-transcode jobs; serve 720p-only for new uploads until backlog clears",
      },
      {
        scenario: "Signed URL key compromise",
        detection: "Abnormal bandwidth on premium content; URLs shared on forums",
        mitigation: "Rotate signing key immediately; shorten TTL to 15 min; enable IP/session binding; audit access logs for pattern",
      },
    ],
    costDrivers: [
      "CDN egress: 200M DAU × 1 hr/day × 2 Mbps avg ≈ 4.3 EB/month raw — CDN reduces origin cost but egress dominates",
      "Transcoding: 500K uploads × 5 renditions × ~$0.03/min GPU ≈ $750K/day at scale",
      "S3 storage: 500K × 10 min × 5 renditions × ~50 MB avg ≈ 1.25 PB/day ingested (lifecycle to Glacier for old renditions)",
    ],
    multiRegion:
      "Active-active playback via geo-routed CDN (content replicated to regional origins). Upload lands in nearest region; async cross-region replication for popular content. Transcode runs in upload region; remote regions pull on first cache miss via origin shield.",
  },
};
