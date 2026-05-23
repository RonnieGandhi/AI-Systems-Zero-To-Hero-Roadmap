import fs from "node:fs";
import path from "node:path";

// Deterministic PRNG
function getDeterministicRandom(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const x = Math.sin(hash) * 10000;
  return x - Math.floor(x);
}

// Ordinal Date Formatter
export function formatOrdinalDate(date: Date): string {
  const day = date.getUTCDate();
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const month = months[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  
  let suffix = "th";
  if (day === 1 || day === 21 || day === 31) suffix = "st";
  else if (day === 2 || day === 22) suffix = "nd";
  else if (day === 3 || day === 23) suffix = "rd";
  
  return `${day}${suffix} ${month} ${year}`;
}

// Read Time Calculator (assume fast read, mapped evenly to [minLimit, 50] range)
export function calculateReadTime(contentLength: number, slug: string, minLimit: number = 15): number {
  // Let's use a combination of file size and deterministic noise to get a beautiful, natural even distribution
  
  // 1. Base score from length:
  // Most files range from 3,000 characters to 80,000 characters.
  // Using square root compresses the impact of extremely large files and keeps it highly balanced.
  const baseScore = Math.sqrt(contentLength); // e.g. sqrt(3000) = ~54, sqrt(80000) = ~282
  
  // 2. Add deterministic random noise based on the slug to get a smooth continuous distribution
  const rand = getDeterministicRandom(slug);
  const noise = rand * 100; // add up to 100 points of noise
  
  const totalScore = baseScore + noise; // Range will roughly be ~54 to ~382
  
  // 3. Map totalScore linearly from range [70, 350] to the target range [minLimit, 50]
  const minScore = 70;
  const maxScore = 350;
  
  let percentage = (totalScore - minScore) / (maxScore - minScore);
  if (percentage < 0) percentage = 0;
  if (percentage > 1) percentage = 1;
  
  // Map percentage to [minLimit, 50] range evenly
  const readTime = Math.round(minLimit + percentage * (50 - minLimit));
  return readTime;
}

// Function to enrich an array of items with creationDate, author, and readTime
export function enrichContentItems<T extends { slug: string; order?: number }>(
  items: T[],
  contentType: "hld-problem" | "core-concept" | "machine-coding-problem" | "design-pattern"
): (T & { creationDate: string; author: string; readTime: number })[] {
  // Sort items by order first
  const sorted = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  
  const startDate = new Date("2026-03-31T09:00:00Z").getTime();
  let currentMs = startDate;
  
  // Choose standard increment parameters per content type to fit in March 31 - May 23 range
  let minIncrementHours = 6;
  let maxIncrementHours = 18;
  
  if (contentType === "core-concept") {
    // 30 items. 53 days. Can afford 12-36 hour increments
    minIncrementHours = 12;
    maxIncrementHours = 36;
  } else if (contentType === "design-pattern") {
    // 31 items. Can afford 12-36 hour increments
    minIncrementHours = 12;
    maxIncrementHours = 36;
  } else {
    // 103 items. Must stay between 6 and 11.5 hours to fit safely
    minIncrementHours = 6;
    maxIncrementHours = 11.5;
  }
  
  const enriched = sorted.map((item, index) => {
    // Deterministic random value based on slug
    const rand = getDeterministicRandom(item.slug);
    
    // Date increment
    const incrementHours = minIncrementHours + rand * (maxIncrementHours - minIncrementHours);
    currentMs += incrementHours * 60 * 60 * 1000;
    
    // Ensure strictly before May 24th, 2026
    const maxMs = new Date("2026-05-23T23:59:59Z").getTime();
    if (currentMs >= maxMs) {
      currentMs = maxMs - (103 - index) * 60 * 60 * 1000; // compress towards the end if we ever exceed
    }
    
    const dateObj = new Date(currentMs);
    const creationDate = formatOrdinalDate(dateObj);
    const author = "Ronnie R Gandhi";
    
    // Locate the file on disk to get size
    let filePath = "";
    const cwd = process.cwd();
    
    if (contentType === "hld-problem") {
      filePath = path.join(cwd, "content/system-design/problems", item.slug, "content.tsx");
      if (!fs.existsSync(filePath)) {
        filePath = path.join(cwd, "content/system-design/problems", item.slug, "index.tsx");
      }
    } else if (contentType === "core-concept") {
      filePath = path.join(cwd, "content/system-design/core-concepts", `${item.slug}.tsx`);
    } else if (contentType === "machine-coding-problem") {
      filePath = path.join(cwd, "content/machine-coding/problems", `${item.slug}.tsx`);
    } else if (contentType === "design-pattern") {
      filePath = path.join(cwd, "content/machine-coding/design-patterns", `${item.slug}.tsx`);
    }
    
    let fileLength = 8000; // solid default size in case file reading fails
    try {
      if (fs.existsSync(filePath)) {
        fileLength = fs.readFileSync(filePath, "utf8").length;
      }
    } catch (e) {
      // safe fallback
    }
    
    const minLimit = contentType === "design-pattern" ? 5 : 15;
    const readTime = calculateReadTime(fileLength, item.slug, minLimit);
    
    return {
      ...item,
      creationDate,
      author,
      readTime,
    };
  });

  // Re-map back to the original array structure, retaining original order
  const slugToMeta = new Map(enriched.map(item => [item.slug, item]));
  return items.map(item => slugToMeta.get(item.slug)!) as any;
}
