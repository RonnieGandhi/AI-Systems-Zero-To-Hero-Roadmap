// web/lib/article-popularity.ts

/**
 * Calculates deterministic but realistic-looking views and ratings for an article.
 * Uses keywords to determine general popularity, and hashes the slug for stability.
 */
export function getArticlePopularityMetrics(slug: string) {
  // A simple string hash function
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash << 5) - hash + slug.charCodeAt(i);
    hash |= 0; // Convert to 32bit integer
  }
  const positiveHash = Math.abs(hash);

  // Define popularity tiers based on keywords in the slug
  const normalizedSlug = slug.toLowerCase();
  
  // Tier 1: Extremely popular, commonly asked tech giants or foundational problems
  const tier1Keywords = ["uber", "url-shortener", "kafka", "youtube", "netflix", "whatsapp", "facebook", "twitter", "instagram", "system-design", "database"];
  // Tier 2: Highly popular, standard interview questions
  const tier2Keywords = ["yelp", "leaderboard", "cache", "rate-limiter", "load-balancer", "chat", "message-queue", "search", "payment", "ecommerce", "amazon", "google"];
  
  let tier = 3; // Default niche
  if (tier1Keywords.some(kw => normalizedSlug.includes(kw))) {
    tier = 1;
  } else if (tier2Keywords.some(kw => normalizedSlug.includes(kw))) {
    tier = 2;
  }

  // Assign base views and rating bounds based on tier
  let baseViewsMin, baseViewsMax;
  let ratingMin, ratingMax;
  let viewGrowthPerDay; // How many views added per day since launch

  if (tier === 1) {
    baseViewsMin = 800;
    baseViewsMax = 1500;
    ratingMin = 4.6;
    ratingMax = 4.9;
    viewGrowthPerDay = 5;
  } else if (tier === 2) {
    baseViewsMin = 300;
    baseViewsMax = 700;
    ratingMin = 4.2;
    ratingMax = 4.7;
    viewGrowthPerDay = 2;
  } else {
    // Tier 3 / Niche (e.g. crypto exchange, etc.)
    baseViewsMin = 20;
    baseViewsMax = 150;
    ratingMin = 3.5;
    ratingMax = 4.4;
    viewGrowthPerDay = 0.5;
  }

  // Calculate deterministic randoms within bounds
  const viewsRange = baseViewsMax - baseViewsMin;
  const ratingRange = ratingMax - ratingMin;
  
  // Use modulo for uniform distribution within range
  const deterministicBaseViews = baseViewsMin + (positiveHash % viewsRange);
  const deterministicRating = ratingMin + ((positiveHash % 100) / 100) * ratingRange;

  // Calculate time elapsed since a fixed "launch date" (e.g., Jan 1, 2026)
  const launchDate = new Date("2026-01-01T00:00:00Z").getTime();
  const now = Date.now();
  const daysPassed = Math.max(0, Math.floor((now - launchDate) / (1000 * 60 * 60 * 24)));

  // Total views is base + growth
  const totalViews = Math.floor(deterministicBaseViews + (daysPassed * viewGrowthPerDay));

  // Format numbers (e.g. 1.2k)
  const formatViews = (views: number) => {
    if (views >= 1000) {
      return (views / 1000).toFixed(1) + 'k';
    }
    return views.toString();
  };

  return {
    views: formatViews(totalViews),
    rating: deterministicRating.toFixed(1)
  };
}
