/** Client-safe metadata for the "Engineering the AI Stack" tracks. Topic lists live in lib/track-content.ts. */

export type TrackKey = "ai-infra" | "applied-ai";

export type TrackMeta = {
  key: TrackKey;
  /** Short label for menus and chips. */
  name: string;
  title: string;
  description: string;
  href: string;
  /** From the track's roadmap file. */
  completionStandard: string;
  /** The last chapter composes the others and carries the highest XP weight. */
  capstoneChapter: number;
};

export type TrackTopic = {
  slug: string;
  title: string;
  chapter: number;
  chapterTitle: string;
  chapterPurpose?: string;
  /** Module notes, relative to web/. */
  file: string;
  hasNotes: boolean;
  summary: string;
  readTime: number;
};

export const TRACK_SERIES_NAME = "Engineering the AI Stack";

export const TRACKS: readonly TrackMeta[] = [
  {
    key: "ai-infra",
    name: "AI Infra",
    title: "AI Infrastructure & LLM Systems",
    description:
      "GPU computing, distributed inference, serving, orchestration, reliability, security and training infrastructure.",
    href: "/ai-infra",
    capstoneChapter: 8,
    completionStandard:
      "A topic is complete when you can explain its internal mechanics, draw the architecture, implement or reproduce a meaningful example, quantify relevant trade-offs, and describe its failure modes and operational considerations.",
  },
  {
    key: "applied-ai",
    name: "Applied AI",
    title: "Applied AI & Agent Engineering",
    description:
      "Model contracts, evaluation, knowledge infrastructure, agent execution, context and memory, containment, production operations and agentic platforms.",
    href: "/applied-ai",
    capstoneChapter: 10,
    completionStandard:
      "A topic is complete when you can explain the underlying model behaviour, design the application architecture, implement a working prototype, evaluate it with meaningful tests, and reason about its reliability, security, cost and scaling limits.",
  },
];

export const STUDY_LOOP = [
  "Understand the fundamentals and internal mechanics.",
  "Design the architecture and identify trade-offs.",
  "Implement a working prototype.",
  "Test scaling limits, throughput, latency, capacity and cost.",
  "Explore failure modes, recovery and operational concerns.",
  "Document diagrams, results and references.",
] as const;

/** localStorage keys the cloud sync must carry for the tracks. */
export const TRACK_STORAGE_KEYS: string[] = TRACKS.flatMap((track) =>
  ["progress", "starred", "notes"].map((kind) => `${track.key}-${kind}`),
);

export type TrackXpWeight = { level: "entry" | "senior" | "staff"; weight: number };

/** XP weight of a topic on the same scale as problems: fundamentals 1x, core 1.5x, capstone chapter 2x. */
export function getTrackXpWeight(key: TrackKey, chapter: number): TrackXpWeight {
  if (chapter === 1) return { level: "entry", weight: 1 };
  if (chapter >= getTrack(key).capstoneChapter) return { level: "staff", weight: 2 };
  return { level: "senior", weight: 1.5 };
}

export function getTrack(key: TrackKey): TrackMeta {
  return TRACKS.find((track) => track.key === key)!;
}

export function isTrackKey(value: string): value is TrackKey {
  return TRACKS.some((track) => track.key === value);
}

export function getTrackFromPath(pathname: string): TrackMeta | undefined {
  return TRACKS.find((track) => pathname === track.href || pathname.startsWith(`${track.href}/`));
}
