import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, processingPipelineAscii, rssDistributionAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const content: ProblemContent = {
  slug: "63-podcast-delivery-platform",
  category: "multimedia",
  title: "Design a Podcast Delivery Platform (Spotify / Apple Podcasts)",
  order: 63,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Creator Tools</strong>: Upload episodes with metadata, chapters, and show notes.</li>
          <li><strong>Streaming & Offline</strong>: Support for both real-time playback and local downloads.</li>
          <li><strong>RSS Distribution</strong>: Generate standardized RSS feeds for third-party aggregators.</li>
          <li><strong>Discovery</strong>: Search, charts (top podcasts), and personalized recommendations.</li>
          <li><strong>Playback Sync</strong>: Resume episodes from the same position across multiple devices.</li>
          <li><strong>Monetization</strong>: Dynamic ad insertion (pre-roll, mid-roll, post-roll).</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Playback should start in &lt; 2 seconds globally.</li>
          <li><strong>Reliability</strong>: Highly available RSS feeds for aggregators (Apple/Spotify).</li>
          <li><strong>Scalability</strong>: Handle 5M+ shows and 100M+ active listeners.</li>
          <li><strong>Efficiency</strong>: Adaptive bitrate and high-efficiency codecs (Opus/AAC).</li>
          <li><strong>Accuracy</strong>: IAB-compliant download and analytics tracking.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Metric", "Value"]}
            rows={[
              { "Metric": "Total Episodes", "Value": "100M" },
              { "Metric": "Daily Active Listeners", "Value": "30M" },
              { "Metric": "Total Storage", "Value": "5 PB" },
              { "Metric": "Daily Bandwidth", "Value": "25 PB (Downloads + RSS)" },
            ]}
          />
          <CodeBlock language="text" code={`Bandwidth heavy: RSS aggregators poll feeds every 15-30 mins. 
5M shows * 10 aggregators * 48 polls/day = 2.4B poll requests/day.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <p>The system uses <strong>S3</strong> for audio origin, <strong>PostgreSQL</strong> for show metadata, and <strong>Redis</strong> for real-time playback state. A <strong>Global CDN</strong> is critical for both audio delivery and low-latency RSS feed serving.</p>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Audio Processing Pipeline ⭐</h3>
            <p>Creators upload raw WAV/FLAC; we normalize to <strong>-16 LUFS</strong> (podcast standard) and transcode to multiple formats.</p>
            <AsciiDiagram diagram={processingPipelineAscii} />
            <ul>
              <li><strong>Opus (48k)</strong>: Best for bandwidth saving (50% smaller than MP3).</li>
              <li><strong>AAC (128k)</strong>: Native mobile quality.</li>
              <li><strong>MP3 (128k)</strong>: Universal compatibility for RSS.</li>
            </ul>
          </section>

          <section>
            <h3>2. RSS Feed Distribution ⭐</h3>
            <p>RSS is the backbone of podcasting. Aggregators (Apple, Spotify) poll these feeds constantly.</p>
            <AsciiDiagram diagram={rssDistributionAscii} />
            <p>We use <strong>ETags</strong> and <strong>304 Not Modified</strong> headers to save 90% of bandwidth during polling storms.</p>
          </section>

          <section>
            <h3>3. Dynamic Ad Insertion (DAI) ⭐</h3>
            <p>Instead of "baked-in" ads, we use Server-Side Ad Insertion (SSAI). When a listener requests a stream, we stitch targeted ads based on their demographics.</p>
            <CodeBlock language="json" code={`// Ad decision response
{
  "pre_roll": "https://ads.cdn/ad_123.mp3",
  "mid_roll_1200s": "https://ads.cdn/ad_456.mp3"
}`} />
          </section>

          <section>
            <h3>4. Playback Sync Service</h3>
            <p>Uses a <strong>Redis Hash</strong> <code>playback:{`{user_id}`}:{`{ep_id}`}</code> to store current seconds and playback speed. Clients heartbeat their position every 30 seconds.</p>
          </section>

          <section>
            <h3>5. IAB-Compliant Analytics</h3>
            <p>We track "verified downloads" by filtering out bots and deduplicating unique (IP + UserAgent) requests within a 24-hour window using <strong>Flink</strong> and <strong>ClickHouse</strong>.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs & Deep Dives",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>RSS Polling: WebSub vs. Traditional Polling ⭐</h3>
            <p>Traditional polling is wasteful. We implement <strong>WebSub (PubSubHubbub)</strong> to "push" new episode notifications to aggregators, reducing polling load by 99% for supporting platforms like Spotify.</p>
          </section>

          <section>
            <h3>Codec Selection: Opus vs. MP3</h3>
            <p>Opus is technically superior, but MP3 is required for RSS compatibility. We transcode to both, serving Opus to our own apps to save bandwidth costs and MP3 to the open RSS ecosystem.</p>
          </section>

          <section>
            <h3>Speech-to-Text (STT) Costs</h3>
            <p>Transcribing 100K episodes/day is expensive. We prioritize STT for shows with &gt; 1000 subscribers to optimize costs while covering 90% of search-heavy content.</p>
          </section>

          <section>
            <h3>Silence Skip: Server-side vs. Client-side</h3>
            <p>Server-side removal reduces file size but breaks chapter markers. We chose <strong>Client-side Skip</strong>: we ship a "silence map" (JSON) to the app, allowing the player to jump gaps dynamically.</p>
          </section>
        </div>
      ),
    },
  ],
};
