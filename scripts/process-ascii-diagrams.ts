#!/usr/bin/env bun
/**
 * Generate mermaid SVG diagrams for ASCII art blocks that are real flowcharts,
 * state machines, or sequence diagrams. Then update the markdown files to
 * replace the code blocks with image references.
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const MMDC = "/opt/homebrew/bin/mmdc";
const DIAGRAMS_DIR = "/Users/ronnie.gandhi/Documents/HLD-Prep/web/public/diagrams";
const PROBLEMS_DIR = "/Users/ronnie.gandhi/Documents/HLD-Prep/system-design/Problems";

const DARK_THEME_INIT = `%%{init: {"theme":"dark","themeVariables":{"primaryColor":"#162828","primaryTextColor":"#d4eded","primaryBorderColor":"#2d5555","lineColor":"#4a9090","secondaryColor":"#0f1f1f","background":"#0b1414","mainBkg":"#162828","nodeBorder":"#2d5555","clusterBkg":"#0f1f1f","titleColor":"#7ecece","edgeLabelBackground":"#0b1414","fontFamily":"ui-sans-serif,system-ui,sans-serif","fontSize":"13px"},"flowchart":{"nodeSpacing":50,"rankSpacing":80,"padding":20,"htmlLabels":true,"useMaxWidth":false}}}%%`;

// ─── Mermaid Diagram Definitions ──────────────────────────────────────────────

const diagrams: Array<{
  slug: string;
  description: string;
  mermaid: string;
  file: string;
  blockMarker: string; // unique substring to identify the code block to replace
}> = [
  // ── 21: Food Delivery — Order State Machine ──────────────────────────────
  {
    slug: "21-food-delivery-order-states",
    description: "Food Delivery — Order State Machine",
    file: "21_Food_Delivery.md",
    blockMarker: "│  PLACED  │ ← Customer clicks",
    mermaid: `stateDiagram-v2
    direction TD
    [*] --> PLACED : Customer places order
    PLACED --> CONFIRMED : Restaurant accepts
    PLACED --> CANCELLED : Restaurant rejects
    CONFIRMED --> PREPARING : Restaurant starts cooking
    PREPARING --> READY : Food ready for pickup
    PREPARING --> CANCELLED : Customer cancels before pickup
    READY --> PICKED_UP : Dasher picks up
    PICKED_UP --> DELIVERED : Delivered to customer
    DELIVERED --> [*]
    CANCELLED --> [*]`,
  },

  // ── 23: Ticketing — Seat State Machine ───────────────────────────────────
  {
    slug: "23-ticketing-seat-states",
    description: "Ticketing System — Seat State Machine",
    file: "23_Ticketing_System.md",
    blockMarker: "SEAT STATES:\n",
    mermaid: `stateDiagram-v2
    direction LR
    [*] --> AVAILABLE
    AVAILABLE --> HELD : hold acquired\\n(user selects seat)
    HELD --> BOOKED : payment OK
    HELD --> AVAILABLE : hold expired /\\npayment failed
    BOOKED --> AVAILABLE : cancel / refund
    BOOKED --> [*]`,
  },

  // ── 23: Ticketing — Booking Flow Sequence ────────────────────────────────
  {
    slug: "23-ticketing-booking-flow",
    description: "Ticketing System — Complete Booking Flow",
    file: "23_Ticketing_System.md",
    blockMarker: "User                 API GW           VirtualQ",
    mermaid: `sequenceDiagram
    participant U as User
    participant API as API Gateway
    participant VQ as VirtualQ
    participant BS as BookingSvc
    participant R as Redis
    participant DB as PostgreSQL
    participant P as PaymentSvc
    participant N as NotifSvc

    U->>API: Browse event
    API-->>U: Event details
    U->>API: POST /tickets/hold
    API->>VQ: Enqueue user
    VQ-->>API: Position #1
    API->>BS: Reserve seat
    BS->>R: SETNX seat_lock:seat_42
    R-->>BS: lock acquired
    BS->>DB: UPDATE seat SET status=HELD
    DB-->>BS: OK
    BS-->>API: checkout_url (10 min timer)
    API-->>U: Hold confirmed
    U->>P: Submit payment
    P->>BS: Payment confirmed
    BS->>DB: UPDATE seat SET status=BOOKED
    BS->>N: Notify user
    N-->>U: Booking confirmation email`,
  },

  // ── 24: Payment Gateway — State Machine ──────────────────────────────────
  {
    slug: "24-payment-gateway-states",
    description: "Payment Gateway — State Machine",
    file: "24_Payment_Gateway.md",
    blockMarker: "│  CREATED  │  ← Merchant",
    mermaid: `stateDiagram-v2
    direction TD
    [*] --> CREATED : Merchant submits payment
    CREATED --> VALIDATED : Fraud check passes
    CREATED --> REJECTED : Fraud engine rejects
    VALIDATED --> AUTHORIZED : Card network approves\\n(funds held)
    VALIDATED --> REJECTED : Card declined
    AUTHORIZED --> CAPTURED : Capture request
    AUTHORIZED --> VOIDED : Merchant voids
    CAPTURED --> REFUNDED : Refund requested
    REFUNDED --> [*]
    CAPTURED --> [*]
    VOIDED --> [*]
    REJECTED --> [*]`,
  },

  // ── 31_1: Worker Queue — Message State Machine ───────────────────────────
  {
    slug: "31-1-worker-queue-message-states",
    description: "Distributed Worker Queue — Message State Machine",
    file: "31_1_Distributed_Worker_Queue.md",
    blockMarker: "Unlike Kafka (append-only log), a worker queue manages per-message state",
    mermaid: `stateDiagram-v2
    direction LR
    [*] --> READY : Message enqueued
    READY --> IN_FLIGHT : Consumer dequeues\\n(message becomes invisible)
    IN_FLIGHT --> DELETED : Consumer ACKs\\n(task completed)
    IN_FLIGHT --> READY : Visibility timeout /\\nNACK (task failed)
    IN_FLIGHT --> DLQ : Max retries exceeded
    DELETED --> [*]
    DLQ --> [*]`,
  },

  // ── 54: Geofencing — Device State Machine ────────────────────────────────
  {
    slug: "54-geofencing-device-states",
    description: "Geofencing Service — Device State Machine",
    file: "54_Geofencing_Service.md",
    blockMarker: "Each (device, geofence) pair has a state machine",
    mermaid: `stateDiagram-v2
    direction LR
    [*] --> OUTSIDE
    OUTSIDE --> ENTERED : Point inside geofence\\n(ENTER event fired)
    ENTERED --> OUTSIDE : Point outside geofence\\n(EXIT event fired)
    ENTERED --> DWELLING : Dwell timer > threshold\\n(DWELL event fired)
    DWELLING --> OUTSIDE : Point outside geofence\\n(EXIT event fired)
    DWELLING --> DWELLING : Still inside fence`,
  },

  // ── 68: Order Management — Order State Machine ───────────────────────────
  {
    slug: "68-oms-order-states",
    description: "Order Management System — Order State Machine",
    file: "68_Order_Management_System.md",
    blockMarker: "│  PLACED  │ <── User submi",
    mermaid: `stateDiagram-v2
    direction TD
    [*] --> PLACED : User submits order
    PLACED --> PAYMENT_PENDING
    PAYMENT_PENDING --> PAYMENT_FAILED : Payment fails
    PAYMENT_PENDING --> PAYMENT_CANCELLED : User cancels
    PAYMENT_PENDING --> PAYMENT_CONFIRMED : Payment succeeds
    PAYMENT_CONFIRMED --> ALLOCATED : Inventory reserved
    ALLOCATED --> SHIPPED : Fulfillment center ships
    SHIPPED --> PARTIALLY_DELIVERED : Some items delivered
    SHIPPED --> DELIVERED : All delivered
    PARTIALLY_DELIVERED --> DELIVERED : Remaining items delivered
    DELIVERED --> [*]
    PAYMENT_FAILED --> [*]
    PAYMENT_CANCELLED --> [*]`,
  },

  // ── 13: Web Crawler — URL Frontier ───────────────────────────────────────
  {
    slug: "13-web-crawler-url-frontier",
    description: "Web Crawler — URL Frontier Architecture",
    file: "13_Web_Crawler.md",
    blockMarker: "Front (Priority) Queues:",
    mermaid: `flowchart LR
    subgraph FQ["Front Queues (Priority)"]
        P0["P0 — VIP / Breaking News"]
        P1["P1 — High Priority"]
        P2["P2 — Medium Priority"]
        P3["P3 — Low Priority"]
    end

    Router{"Route by Domain\\n(hash domain → queue)"}

    subgraph BQ["Back Queues (Politeness)"]
        Q1["example.com"]
        Q2["wikipedia.org"]
        Q3["reddit.com"]
        QN["... (1 queue per domain)"]
    end

    Scheduler["Download Scheduler\\n(respects crawl-delay)"]

    P0 --> Router
    P1 --> Router
    P2 --> Router
    P3 --> Router
    Router --> Q1
    Router --> Q2
    Router --> Q3
    Router --> QN
    Q1 --> Scheduler
    Q2 --> Scheduler
    Q3 --> Scheduler
    QN --> Scheduler`,
  },

  // ── 15: Video Streaming — DAG Scheduler ──────────────────────────────────
  {
    slug: "15-video-streaming-dag",
    description: "Video Streaming — Transcoding DAG",
    file: "15_Video_Streaming_Platform.md",
    blockMarker: "Split video into segments\n  ├─→",
    mermaid: `flowchart TD
    Split["Split video into segments"]
    Split --> T240["Transcode 240p"]
    Split --> T360["Transcode 360p"]
    Split --> T720["Transcode 720p"]
    Split --> T1080["Transcode 1080p"]
    Split --> T4K["Transcode 4K"]
    Split --> Thumb["Generate Thumbnails"]
    Split --> CM["Content Moderation"]
    Split --> Audio["Extract Audio"]
    Audio --> TA["Transcode Audio"]
    Split --> STT["Speech-to-Text\\n(Subtitles)"]

    T240 --> Merge["Merge + HLS/DASH Package + DRM Encrypt"]
    T360 --> Merge
    T720 --> Merge
    T1080 --> Merge
    T4K --> Merge
    Thumb --> Merge
    CM --> Merge
    TA --> Merge
    STT --> Merge
    Merge --> S3["Upload to Origin S3"]
    S3 --> CDN["Distribute to CDN Edges"]`,
  },

  // ── 59: Video Transcoding — Pipeline DAG ─────────────────────────────────
  {
    slug: "59-transcoding-pipeline-dag",
    description: "Video Transcoding Pipeline — Task DAG",
    file: "59_Video_Transcoding_Pipeline.md",
    blockMarker: "For each uploaded video, the pipeline executes this DAG",
    mermaid: `flowchart TD
    Upload["Upload Complete"]
    Upload --> Probe["Probe / Analyze\\nFFprobe: codec, resolution, duration, audio tracks"]
    Probe --> Split["Segment\\nSplit into 10-second GOP-aligned segments"]

    Split --> T240["Transcode 240p"]
    Split --> T480["Transcode 480p"]
    Split --> T720["Transcode 720p"]
    Split --> T1080["Transcode 1080p"]
    Split --> T4K["Transcode 4K"]
    Split --> AudioDec["Decode Audio Track(s)"]

    AudioDec --> AudioEnc["Encode Audio\\nAAC-LC / Opus"]

    T240 --> Merge["Merge Segments per Resolution"]
    T480 --> Merge
    T720 --> Merge
    T1080 --> Merge
    T4K --> Merge
    AudioEnc --> Merge

    Merge --> Package["Package\\nHLS + DASH manifests"]
    Package --> DRM["DRM Encrypt\\nWidevine / PlayReady / FairPlay"]
    DRM --> Store["Upload to S3 + Invalidate CDN"]`,
  },

  // ── 73: Digital Wallet — P2P Transfer Sequence ───────────────────────────
  {
    slug: "73-wallet-p2p-flow",
    description: "Digital Wallet — P2P Transfer Flow",
    file: "73_Digital_Wallet_System.md",
    blockMarker: "Alice (Client)      API Gateway      Txn Orchestrator",
    mermaid: `sequenceDiagram
    participant A as Alice (Client)
    participant GW as API Gateway
    participant TX as Txn Orchestrator
    participant DB as PostgreSQL
    participant R as Redis
    participant K as Kafka
    participant N as Notification

    A->>GW: POST /transfer\\n(Idempotency-Key: txn-uuid-123)
    GW->>GW: Auth + rate limit check
    GW->>TX: Forward request
    TX->>R: Check idempotency key\\n(duplicate detection)
    R-->>TX: Not seen before
    TX->>DB: BEGIN TRANSACTION
    TX->>DB: SELECT balance FOR UPDATE (Alice)
    DB-->>TX: balance = $500
    TX->>DB: SELECT balance FOR UPDATE (Bob)
    DB-->>TX: balance = $100
    TX->>DB: Debit Alice $100\\nCredit Bob $100\\nInsert ledger entries
    TX->>DB: COMMIT
    DB-->>TX: OK
    TX->>R: Store idempotency key (TTL 24h)
    TX->>K: Publish TransferCompleted event
    K->>N: Consume event
    N-->>A: Push: "Sent $100 to Bob"
    TX-->>GW: 200 OK
    GW-->>A: Transfer confirmed`,
  },

  // ── 76: Stock Exchange — Order-to-Trade Sequence ─────────────────────────
  {
    slug: "76-exchange-order-flow",
    description: "Stock Exchange — Order to Trade Flow",
    file: "76_Stock_Exchange_Matching_Engine.md",
    blockMarker: "Broker           FIX GW         Order Router     Risk Engine",
    mermaid: `sequenceDiagram
    participant B as Broker
    participant FW as FIX Gateway
    participant OR as Order Router
    participant RE as Risk Engine
    participant SQ as Sequencer
    participant ME as Matching Engine
    participant ER as Exec Reporter
    participant MD as Mkt Data Publisher

    B->>FW: New Order (FIX, AAPL BUY 100@$150)
    FW->>FW: Parse FIX, validate syntax
    FW->>OR: Normalized order
    OR->>RE: Pre-trade risk check
    RE-->>OR: Approved (within limits)
    OR->>SQ: Submit order
    SQ->>SQ: Assign seq_num, write WAL
    SQ->>ME: Order + seq_num (total order)
    ME->>ME: Match against order book
    ME-->>ME: Trade: 100 shares @ $150.00
    ME->>ER: Execution report
    ME->>MD: Market data update
    ER->>FW: Execution report
    FW->>B: FIX ExecutionReport (filled)
    MD-->>MD: Publish to L1/L2 feeds`,
  },

  // ── 80: Content Moderation — Human Review Queue ──────────────────────────
  {
    slug: "80-content-moderation-review-queue",
    description: "Content Moderation — Human Review Queue Flow",
    file: "80_Content_Moderation_System.md",
    blockMarker: "┌─────────────┐     (0.3-0.9)",
    mermaid: `flowchart TD
    ML["ML Classifier\\n(score 0.0 – 1.0)"]
    ML -->|"score < 0.3\\n(low risk)"| Allow["Auto-Allow\\nPublish immediately"]
    ML -->|"score 0.3 – 0.9\\n(borderline)"| Queue["Human Review Queue\\n5M items/day · 15K reviewers"]
    ML -->|"score > 0.9\\n(high confidence)"| Remove["Auto-Remove\\nNotify user"]

    Queue --> Priority{"Priority\\nScoring"}
    Priority -->|"CSAM / Terrorism"| HP["High Priority\\n< 1 hour SLA"]
    Priority -->|"Hate speech / Violence"| MP["Standard Queue\\n< 24 hour SLA"]
    Priority -->|"Spam / Borderline"| LP["Low Priority\\n< 72 hour SLA"]

    HP --> Reviewer["Human Reviewer"]
    MP --> Reviewer
    LP --> Reviewer

    Reviewer -->|"Approve"| Allow2["Allow Content\\nNotify user"]
    Reviewer -->|"Remove"| Remove2["Remove Content\\nNotify user + log reason"]
    Reviewer -->|"Escalate"| Senior["Senior Reviewer"]

    Remove2 --> Feedback["Feedback Loop\\nLabel → Model Retraining"]
    Allow2 --> Feedback`,
  },
];

// ─── Helper Functions ──────────────────────────────────────────────────────────

function generateSvg(mermaidDef: string, outputPath: string, description: string): boolean {
  const tmpFile = path.join(os.tmpdir(), `mermaid-${Date.now()}.mmd`);
  const fullDef = `${DARK_THEME_INIT}\n${mermaidDef}`;
  fs.writeFileSync(tmpFile, fullDef, "utf8");
  try {
    execSync(`"${MMDC}" -i "${tmpFile}" -o "${outputPath}" -b transparent -w 1400`, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    fs.unlinkSync(tmpFile);
    return true;
  } catch (err: any) {
    console.error(`  ERROR generating ${description}:`, err.stderr?.toString() || err.message);
    try { fs.unlinkSync(tmpFile); } catch {}
    return false;
  }
}

function replaceBlockWithImage(
  content: string,
  blockMarker: string,
  svgPath: string,
  altText: string
): [string, boolean] {
  // Match an untagged ``` code block containing the marker
  const pattern = /```\n([\s\S]*?)```/g;
  let changed = false;
  const newContent = content.replace(pattern, (match, blockContent) => {
    if (blockContent.includes(blockMarker)) {
      changed = true;
      return `![${altText}](/diagrams/${path.basename(svgPath)})`;
    }
    return match;
  });
  return [newContent, changed];
}

// ─── Fix File 80 table separators ─────────────────────────────────────────────

function fixFile80TableSeparators() {
  const mdPath = path.join(PROBLEMS_DIR, "80_Content_Moderation_System.md");
  let content = fs.readFileSync(mdPath, "utf8");
  // Replace Unicode box-char table separators |───|───| → |---|---|
  const fixed = content.replace(/\|(\u2500+)\|(\u2500+)\|/g, "|---|---|");
  if (fixed !== content) {
    fs.writeFileSync(mdPath, fixed, "utf8");
    console.log("  ✓ Fixed Unicode table separators in 80_Content_Moderation_System.md");
  }
}

// ─── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log("Generating mermaid SVG diagrams for ASCII art blocks...\n");

  // First fix file 80 table separators
  fixFile80TableSeparators();
  console.log();

  let successCount = 0;
  let failCount = 0;

  for (const diagram of diagrams) {
    const svgPath = path.join(DIAGRAMS_DIR, `${diagram.slug}.svg`);
    const mdPath = path.join(PROBLEMS_DIR, diagram.file);
    const altText = diagram.description;

    process.stdout.write(`  Generating ${diagram.slug}.svg ... `);

    // Generate SVG
    const svgOk = generateSvg(diagram.mermaid, svgPath, diagram.description);
    if (!svgOk) {
      console.log("FAILED (SVG generation error)");
      failCount++;
      continue;
    }
    process.stdout.write("SVG OK ... ");

    // Update markdown file
    const content = fs.readFileSync(mdPath, "utf8");
    const [newContent, changed] = replaceBlockWithImage(
      content,
      diagram.blockMarker,
      svgPath,
      altText
    );

    if (changed) {
      fs.writeFileSync(mdPath, newContent, "utf8");
      console.log(`✓ updated ${diagram.file}`);
      successCount++;
    } else {
      console.log(`⚠ SVG generated but block marker not found in ${diagram.file}`);
      // Print what we were looking for
      console.log(`  Marker: "${diagram.blockMarker.substring(0, 50)}..."`);
      failCount++;
    }
  }

  console.log(`\nDone! ${successCount} succeeded, ${failCount} failed.`);
}

main().catch(console.error);
