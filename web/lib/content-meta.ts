import fs from "node:fs";
import path from "node:path";

type ContentType = "hld-problem" | "core-concept" | "machine-coding-problem" | "design-pattern";

const READ_TIME_BOUNDS: Record<ContentType, { min: number; max: number; wpm: number }> = {
  "hld-problem": { min: 8, max: 32, wpm: 165 },
  "core-concept": { min: 5, max: 20, wpm: 175 },
  "machine-coding-problem": { min: 12, max: 35, wpm: 150 },
  "design-pattern": { min: 4, max: 14, wpm: 180 },
};

// Deterministic PRNG
function getDeterministicRandom(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const x = Math.sin(hash) * 10000;
  return x - Math.floor(x);
}

function readFileLength(filePath: string): number {
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, "utf8").length;
    }
  } catch {
    // ignore
  }
  return 0;
}

function hldSupplementaryLength(cwd: string, slug: string): number {
  let extra = readFileLength(path.join(cwd, "content/system-design/problems", slug, "ascii.ts"));
  const overrideLen = readFileLength(
    path.join(cwd, "content/system-design/senior-depth/overrides", `${slug}.ts`),
  );
  if (overrideLen > 0) return extra + overrideLen;
  return (
    extra +
    readFileLength(path.join(cwd, "content/system-design/senior-depth/generated", `${slug}.ts`))
  );
}

// Ordinal Date Formatter
export function formatOrdinalDate(date: Date): string {
  const day = date.getUTCDate();
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const month = months[date.getUTCMonth()];
  const year = date.getUTCFullYear();

  let suffix = "th";
  if (day === 1 || day === 21 || day === 31) suffix = "st";
  else if (day === 2 || day === 22) suffix = "nd";
  else if (day === 3 || day === 23) suffix = "rd";

  return `${day}${suffix} ${month} ${year}`;
}

/**
 * Estimate read time from content size.
 * TSX problem pages mix prose with code/diagrams — we discount raw char count
 * and use a slower technical reading speed (~165 wpm for HLD).
 */
export function calculateReadTime(
  contentLength: number,
  slug: string,
  contentType: ContentType,
): number {
  const { min, max, wpm } = READ_TIME_BOUNDS[contentType];

  // ~55% of TSX source is readable prose; code blocks and JSX markup read slower
  const proseChars = contentLength * 0.52;
  const words = proseChars / 5.4;
  let minutes = words / wpm;

  // Diagrams, tables, and accordions add skim time
  const diagramAllowance = Math.min(6, Math.floor(contentLength / 12000));
  minutes += diagramAllowance;

  // Small deterministic nudge so adjacent problems don't share identical times
  const jitter = (getDeterministicRandom(`${slug}-read`) - 0.5) * 1.4;
  minutes += jitter;

  return Math.round(Math.min(max, Math.max(min, minutes)));
}

// Function to enrich an array of items with creationDate, author, and readTime
export function enrichContentItems<T extends { slug: string; order?: number }>(
  items: T[],
  contentType: ContentType,
): (T & { creationDate: string; isoDate: string; author: string; readTime: number })[] {
  // Sort items by order first
  const sorted = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const startDate = new Date("2026-03-31T09:00:00Z").getTime();
  let currentMs = startDate;

  // Choose standard increment parameters per content type to fit in March 31 - May 23 range
  let minIncrementHours = 6;
  let maxIncrementHours = 18;

  if (contentType === "core-concept") {
    minIncrementHours = 12;
    maxIncrementHours = 36;
  } else if (contentType === "design-pattern") {
    minIncrementHours = 12;
    maxIncrementHours = 36;
  } else {
    minIncrementHours = 6;
    maxIncrementHours = 11.5;
  }

  const enriched = sorted.map((item, index) => {
    const rand = getDeterministicRandom(item.slug);

    const incrementHours = minIncrementHours + rand * (maxIncrementHours - minIncrementHours);
    currentMs += incrementHours * 60 * 60 * 1000;

    const maxMs = new Date("2026-05-23T23:59:59Z").getTime();
    if (currentMs >= maxMs) {
      currentMs = maxMs - (103 - index) * 60 * 60 * 1000;
    }

    const dateObj = new Date(currentMs);
    const creationDate = formatOrdinalDate(dateObj);
    const author = "Ronnie R Gandhi";

    const cwd = process.cwd();
    let filePath = "";
    let fileLength = 8000;

    if (contentType === "hld-problem") {
      filePath = path.join(cwd, "content/system-design/problems", item.slug, "content.tsx");
      if (!fs.existsSync(filePath)) {
        filePath = path.join(cwd, "content/system-design/problems", item.slug, "index.tsx");
      }
      fileLength = readFileLength(filePath) || 8000;
      fileLength += hldSupplementaryLength(cwd, item.slug);
    } else if (contentType === "core-concept") {
      filePath = path.join(cwd, "content/system-design/core-concepts", `${item.slug}.tsx`);
      fileLength = readFileLength(filePath) || 6000;
    } else if (contentType === "machine-coding-problem") {
      filePath = path.join(cwd, "content/machine-coding/problems", `${item.slug}.tsx`);
      fileLength = readFileLength(filePath) || 10000;
    } else if (contentType === "design-pattern") {
      filePath = path.join(cwd, "content/machine-coding/design-patterns", `${item.slug}.tsx`);
      fileLength = readFileLength(filePath) || 5000;
    }

    const readTime = calculateReadTime(fileLength, item.slug, contentType);

    const isoDate = dateObj.toISOString();

    return {
      ...item,
      creationDate,
      isoDate,
      author,
      readTime,
    };
  });

  const slugToMeta = new Map(enriched.map((item) => [item.slug, item]));
  return items.map((item) => slugToMeta.get(item.slug)!) as any;
}
