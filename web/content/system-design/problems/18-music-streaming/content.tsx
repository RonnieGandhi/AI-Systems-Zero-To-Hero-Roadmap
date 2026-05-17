import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, playbackRoyaltyAscii, rangeRequestsAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", value: "500M" },
  { metric: "DAU", value: "200M" },
  { metric: "Total songs", value: "100M" },
  { metric: "Avg song size", value: "5 MB (256 kbps)" },
  { metric: "Total music storage", value: "500 TB" },
  { metric: "Concurrent listeners", value: "50M" },
  { metric: "Bandwidth", value: "12.8 Tbps" },
  { metric: "Songs played / day", value: "2B" },
];

const getTrackExample = `GET /api/v1/tracks/{track_id}
Response: 200 OK
{
  "track_id": "track-uuid",
  "title": "Bohemian Rhapsody",
  "artist": {"id": "...", "name": "Queen"},
  "album": {"id": "...", "name": "A Night at the Opera"},
  "duration_ms": 354000,
  "stream_url": "https://cdn.spotify.com/audio/{track_id}/320.ogg",
  "preview_url": "https://cdn.spotify.com/preview/{track_id}.mp3"
}`;

const searchExample = `GET /api/v1/search?q=bohemian+rhapsody&type=track,artist,album&limit=10`;

const reportPlaybackExample = `POST /api/v1/playback/report
{
  "track_id": "track-uuid",
  "duration_listened_ms": 200000,
  "completed": false,
  "device_id": "device-uuid",
  "quality": "320kbps"
}`;

const tracksSchema = `CREATE TABLE tracks (
    track_id        BIGINT PRIMARY KEY,
    title           VARCHAR(256),
    artist_id       BIGINT,
    album_id        BIGINT,
    duration_ms     INT,
    genre           VARCHAR(64),
    release_date    DATE,
    popularity      INT,
    explicit        BOOLEAN,
    audio_features  JSON,
    cdn_path        VARCHAR(512),
    created_at      TIMESTAMP,
    INDEX idx_artist (artist_id),
    INDEX idx_album (album_id)
);`;

const userLibrarySchema = `CREATE TABLE user_library (
    user_id     UUID,
    item_type   TEXT,
    item_id     BIGINT,
    added_at    TIMESTAMP,
    PRIMARY KEY (user_id, item_type, added_at)
) WITH CLUSTERING ORDER BY (item_type ASC, added_at DESC);

CREATE TABLE listen_history (
    user_id         UUID,
    listened_at     TIMESTAMP,
    track_id        BIGINT,
    duration_ms     INT,
    completed       BOOLEAN,
    context_type    TEXT,
    context_id      TEXT,
    PRIMARY KEY (user_id, listened_at)
) WITH CLUSTERING ORDER BY (listened_at DESC)
  AND default_time_to_live = 7776000;`;

export const content: ProblemContent = {
  slug: "18-music-streaming",
  category: "media-streaming",
  difficulty: "medium",
  stars: 3,
  title: "Design a Music Streaming Service (Spotify)",
  order: 18,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Stream music</strong>: Play songs on-demand with continuous playback</li>
          <li><strong>Search</strong>: Search by song, artist, album, genre, lyrics</li>
          <li><strong>Playlists</strong>: Create, edit, share, follow playlists</li>
          <li><strong>Library</strong>: Save songs, albums, artists to personal library</li>
          <li><strong>Recommendations</strong>: Discover Weekly, Daily Mix, Release Radar</li>
          <li><strong>Social</strong>: Follow friends, collaborative playlists</li>
          <li><strong>Offline mode</strong>: Download songs for offline playback</li>
          <li><strong>Cross-device</strong>: Seamlessly switch playback between devices</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Song starts in &lt; 200 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 500M+ users, 100M+ songs</li>
          <li><strong>Smooth Playback</strong>: No buffering under normal conditions</li>
          <li><strong>Content Protection</strong>: DRM to prevent unauthorized copying</li>
          <li><strong>Personalization</strong>: Real-time recommendation updates</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "\u229E",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2A21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Audio Streaming Architecture</h3>
            <p>Client requests song → API returns metadata + CDN URL. Client downloads audio in chunks via HTTP Range Requests. Gapless playback prefetches next song's first 5 seconds. Audio format: OGG Vorbis at multiple bitrates (24, 96, 160, 320 kbps).</p>
          </section>
          <section>
            <h3>Music Catalog Service</h3>
            <p>Master database of all songs, albums, artists, metadata. MySQL sharded by artist_id or song_id. Relationships: Song → Album → Artist, Song → Genre.</p>
          </section>
          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>Full-text search with fuzzy matching, autocomplete, did-you-mean. Ranking: BM25 text relevance × popularity × recency.</p>
          </section>
          <section>
            <h3>Recommendation Engine</h3>
            <p>Collaborative filtering (ALS matrix factorization) + content-based filtering (audio features: tempo, key, energy). Spotify's approach: audio embeddings via CNN, NLP on playlists (Word2Vec), graph-based artist/song knowledge graph. Pre-compute top 100 per user via Spark → Redis cache.</p>
          </section>
          <section>
            <h3>Spotify Connect (Cross-Device)</h3>
            <p>Each device registers with Device Session Service. Current device sends "transfer" command → server notifies target device → target device starts streaming from same position. Uses MQTT or WebSocket for real-time communication.</p>
          </section>
          <section>
            <h3>Playback & Royalty Pipeline</h3>
            <p>Client reports playback via Kafka. Flink streaming job performs deduplication, validation (≥30 sec to count as stream), fraud filtering, enrichment. Outputs to PostgreSQL (stream counts), ClickHouse (analytics), Royalty Ledger DB.</p>
            <AsciiDiagram diagram={playbackRoyaltyAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Get Track / Stream</h3>
            <CodeBlock language="http" code={getTrackExample} />
          </section>
          <section>
            <h3>Search</h3>
            <CodeBlock language="http" code={searchExample} />
          </section>
          <section>
            <h3>Report Playback</h3>
            <CodeBlock language="http" code={reportPlaybackExample} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL — Song Metadata</h3>
            <CodeBlock language="sql" code={tracksSchema} />
          </section>
          <section>
            <h3>Cassandra — User Library & Listen History</h3>
            <CodeBlock language="sql" code={userLibrarySchema} />
          </section>
          <section>
            <h3>S3 — Audio Files</h3>
            <CodeBlock language="text" code={`Bucket: spotify-audio
Path: /{track_id}/
Files: 24.ogg, 96.ogg, 160.ogg, 320.ogg`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "CDN failure", solution: "Multi-CDN setup; fallback to alternate CDN" },
            { concern: "Playback interruption", solution: "Client buffers 30+ seconds ahead" },
            { concern: "Metadata DB failure", solution: "MySQL read replicas; client caches metadata locally" },
            { concern: "Recommendation service down", solution: "Serve pre-cached from Redis; fallback to popularity-based" },
            { concern: "Audio file corruption", solution: "Checksum verification; original masters preserved" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <ul>
          <li><strong>Audio fingerprinting</strong>: Detect duplicates, covers, unauthorized uploads</li>
          <li><strong>Offline downloads</strong>: Encrypted audio, license check every 30 days</li>
          <li><strong>Adaptive bitrate</strong>: Auto-downgrade quality when bandwidth drops</li>
          <li><strong>Shuffle algorithm</strong>: Dithered shuffle — group by artist, spread evenly, add jitter</li>
        </ul>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>Audio Streaming — HTTP Range Requests</h3>
            <p>Instead of full download, clients request byte ranges. Enables instant playback (first 256 KB), seek support, bandwidth savings on skip, and resumable downloads.</p>
            <AsciiDiagram diagram={rangeRequestsAscii} />
          </section>
          <section>
            <h3>Pre-encoded vs Dynamic Transcoding</h3>
            <p>Pre-encoded files (4 bitrates per track) are preferred. Dynamic transcoding adds latency to first chunk and reduces CDN cache efficiency. Pre-encoded: S3 storage is cheaper than real-time compute.</p>
          </section>
          <section>
            <h3>Collaborative Playlist Concurrency</h3>
            <p>Operate on track IDs, not positions. Use optimistic concurrency with lightweight transactions in Cassandra. WebSocket pushes diffs to connected viewers.</p>
          </section>
        </div>
      ),
    },
  ],
};
