import "server-only";
import ARTICLE_RATINGS from '../data/article-ratings.json';
import ARTICLE_VIEWS from '../data/article-views.json';

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

// Stats kept just in case future expansion needs it
const DOMAIN_STATS: Record<string, { avg: number; stdDev: number }> = {
  "system-design": { avg: 21.26, stdDev: 5.08 },
  "core-concepts": { avg: 5.00, stdDev: 1.00 },
  "machine-coding": { avg: 23.03, stdDev: 6.49 },
  "design-patterns": { avg: 4.23, stdDev: 0.49 },
};

/**
 * Calculates deterministic but realistic-looking views and ratings for an article
 * based on its length (read time), domain averages, and keyword popularity.
 */
export function getArticlePopularityMetrics(slug: string, readTime: number = 10, domain: string = "system-design") {
  // 1. Fixed Base Rating lookup
  let baseRating = (ARTICLE_RATINGS as Record<string, number>)[slug];
  if (baseRating === undefined) {
    baseRating = 4.0; // fallback for new/unknown articles
  }

  // Time-based randomness: move max 0.45 up or down within [3.9, 4.85]
  // Changes every 24 hours based on the current UTC day
  const MIN_RATING = 3.9;
  const MAX_RATING = 4.85;
  const currentDay = Math.floor(Date.now() / 86400000);
  const hRating = hashString(slug + currentDay.toString());
  const minRating = Math.min(MAX_RATING, Math.max(MIN_RATING, baseRating - 0.45));
  const maxRating = Math.max(minRating, Math.min(MAX_RATING, baseRating + 0.45));
  const finalRating = minRating + ((hRating % 100) / 100) * (maxRating - minRating);

  // 3. Views Calculation
  let baseViews = (ARTICLE_VIEWS as Record<string, number>)[slug];
  if (baseViews === undefined) {
    baseViews = 150; // fallback for unknown
  }

  // Calculate daily increment based on the starting magnitude
  // High traffic articles get higher daily increments
  const hViews = hashString(slug);
  let increment = 1;
  if (baseViews > 1000) {
    increment = Math.floor(15 + (hViews % 11)); // 15 to 25 per day
  } else if (baseViews > 400) {
    increment = Math.floor(10 + (hViews % 6)); // 10 to 15 per day
  } else {
    increment = Math.floor(5 + (hViews % 6)); // 5 to 10 per day
  }

  // 4. Time-based Growth
  const launchDate = new Date("2026-06-28T00:00:00Z").getTime();
  const now = Date.now();
  const daysPassed = Math.max(0, Math.floor((now - launchDate) / (1000 * 60 * 60 * 24)));

  const totalViews = Math.floor(baseViews + (daysPassed * increment));

  // Format numbers (e.g. 1.2k)
  const formatViews = (v: number) => {
    if (v >= 1000) return (v / 1000).toFixed(1) + 'k';
    return v.toString();
  };

  return {
    views: formatViews(totalViews),
    rating: finalRating.toFixed(2)
  };
}
