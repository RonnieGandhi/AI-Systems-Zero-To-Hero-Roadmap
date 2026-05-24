import fs from "node:fs";
import path from "node:path";

const METADATA_PATH = path.join(process.cwd(), "content/machine-coding/problems/metadata.ts");

const lldCompanies: Record<string, string[]> = {
  "01-parking-lot": ["Amazon", "Google", "Microsoft", "Uber", "Walmart"],
  "02-snake-and-ladder": ["Amazon", "Flipkart", "Microsoft", "Grab"],
  "03-elevator-system": ["Google", "Amazon", "Microsoft", "Uber"],
  "04-meeting-scheduler": ["Microsoft", "Google", "Uber", "Goldman Sachs"],
  "05-splitwise": ["Uber", "Microsoft", "Flipkart", "Grab"],
  "06-movie-booking-bms": ["Amazon", "Flipkart", "Ticketmaster", "Paytm"],
  "07-vending-machine": ["Google", "Amazon", "Microsoft"],
  "08-api-rate-limiter": ["Stripe", "Google", "Amazon", "Microsoft", "Lyft"],
  "09-tic-tac-toe": ["Google", "Microsoft", "Amazon", "Uber"],
  "10-in-memory-kv-store": ["RedisLabs", "Google", "Amazon", "Microsoft"],
  "11-pub-sub": ["LinkedIn", "Confluent", "Uber", "Netflix"],
  "12-library-management": ["Amazon", "Microsoft", "Google"],
  "13-atm-machine": ["Google", "Microsoft", "JPMorgan Chase"],
  "14-chess-game": ["Amazon", "Microsoft", "Riot Games"],
  "15-logger-library": ["Google", "Amazon", "Splunk", "Microsoft"],
  "16-hotel-booking": ["Booking.com", "Airbnb", "Expedia"],
  "17-cricbuzz-scoreboard": ["Yahoo", "Paytm", "Hotstar"],
  "18-notification-service": ["Meta", "Amazon", "Apple", "Google"],
  "19-digital-wallet": ["PayPal", "Block", "Stripe", "Coinbase"],
  "20-file-system": ["Microsoft", "Apple", "Google", "Dropbox"],
  "21-task-planner": ["Atlassian", "Microsoft", "Slack"],
  "22-food-delivery": ["DoorDash", "Uber", "Swiggy", "Zomato"],
  "23-cab-sharing": ["Uber", "Lyft", "Grab", "Ola"],
  "24-inventory-management": ["Amazon", "Walmart", "Shopify"],
  "25-search-engine-trie": ["Google", "Microsoft", "Yahoo"],
  "26-coffee-machine": ["Google", "Amazon", "Microsoft"],
  "27-online-judge": ["Google", "Microsoft", "HackerRank"],
  "28-linkedin-social-graph": ["LinkedIn", "Meta", "Twitter"],
  "29-stock-brokerage": ["Robinhood", "Coinbase", "Goldman Sachs"],
  "30-distributed-id-gen": ["Twitter", "Meta", "Microsoft", "Amazon"],
  "31-in-memory-cache-lru": ["RedisLabs", "Amazon", "Twitter", "Google"],
  "32-job-scheduler": ["Google", "Airbnb", "Netflix", "Uber"],
  "33-deck-of-cards-poker": ["Sony", "Microsoft", "Zynga"],
  "34-car-rental-system": ["Uber", "Lyft", "Hertz", "Turo"],
  "35-smart-home-system": ["Apple", "Google", "Amazon"],
  "36-coupon-management": ["Amazon", "Walmart", "Shopify"],
  "37-discord-slack": ["Discord", "Slack", "Meta", "Microsoft"],
  "38-circuit-breaker": ["Netflix", "AWS", "Google", "Microsoft"],
  "39-in-memory-db-sql": ["Oracle", "Microsoft", "AWS"],
  "40-expense-tracker": ["Robinhood", "Block", "Intuit"],
  "41-ride-pooling-logic": ["Uber", "Lyft", "Grab", "Ola"],
  "42-ad-serving-engine": ["Google", "TradeDesk", "Meta"],
  "43-survey-monkey": ["Qualtrics", "Google", "Microsoft"],
  "44-crypto-wallet": ["Coinbase", "Binance", "Ledger", "Kraken"],
  "45-tinder-swipe-engine": ["Match Group", "Tinder", "Bumble"],
  "46-podcast-player": ["Spotify", "Apple", "Google"],
  "47-workflow-engine": ["Temporal", "Uber", "Netflix", "Stripe"],
  "48-ab-testing-library": ["Netflix", "Meta", "Optimizely", "Google"],
  "49-fraud-detection-rules": ["Stripe", "PayPal", "Coinbase", "Robinhood"],
  "50-blockchain-basic": ["Coinbase", "Binance", "Ripple"],
  "51-package-manager": ["npm", "GitHub", "Microsoft", "Google"],
  "52-news-feed-ranker": ["Meta", "ByteDance", "Twitter", "LinkedIn"],
  "53-airport-management": ["Amadeus", "Sabre", "Boeing"],
  "54-auction-system": ["eBay", "Alibaba", "Sotheby's"],
  "55-unit-testing-framework": ["JetBrains", "Microsoft", "Google"],
  "56-excel-spreadsheet": ["Microsoft", "Google", "Apple"],
  "57-email-client": ["Google", "Microsoft", "Yahoo"],
  "58-health-tracker": ["Apple", "Fitbit", "Google"],
  "59-food-recipe-app": ["Yummly", "Tasty", "Pinterest"],
  "60-property-rental-airbnb": ["Airbnb", "Booking.com", "Expedia"],
  "61-ecommerce-cart": ["Amazon", "Walmart", "Shopify", "eBay"],
  "62-railway-booking": ["Amtrak", "IRCTC", "Trainline"],
  "63-distributed-lock": ["Uber", "Google", "Amazon", "HashiCorp"],
  "64-pastebin-lld": ["Google", "Dropbox", "Amazon"],
  "65-image-gallery": ["Pinterest", "Snap", "Instagram"],
  "66-music-playlist": ["Spotify", "Apple", "Amazon"],
  "67-thumbnail-service": ["Pinterest", "Netflix", "Dropbox"],
  "68-ephemeral-stories": ["Meta", "Snap", "WhatsApp"],
  "69-user-presence": ["Slack", "WhatsApp", "Microsoft"],
  "70-follower-system": ["Meta", "Twitter", "LinkedIn", "Pinterest"],
  "71-mentions-tagging": ["Meta", "Twitter", "Slack", "LinkedIn"],
  "72-live-reactions": ["Meta", "ByteDance", "Twitter", "LinkedIn"],
  "73-live-comments": ["Meta", "YouTube", "Twitch", "ByteDance"],
  "74-like-count-sharded": ["Twitter", "Meta", "ByteDance"],
  "75-metrics-aggregator": ["Datadog", "Splunk", "Dynatrace"],
  "76-realtime-dashboard": ["Datadog", "Grafana", "AWS"],
  "77-oncall-pager": ["PagerDuty", "Atlassian", "Google"],
  "78-geofencing-lib": ["Uber", "Lyft", "DoorDash"],
  "79-foursquare-checkin": ["Airbnb", "Foursquare", "Google"],
  "80-eta-calculator": ["Uber", "Lyft", "Google"],
  "81-bike-sharing": ["Lime", "Bird", "Lyft"],
  "82-tinder-advanced": ["Match Group", "Tinder", "Bumble"],
  "83-quora-lld": ["Quora", "Pinterest", "Google"],
  "84-video-rec-engine": ["Netflix", "YouTube", "ByteDance"],
  "85-shopping-cart-merge": ["Amazon", "Walmart", "Shopify"],
  "86-inventory-advanced": ["Amazon", "Walmart", "Shopify", "Target"],
  "87-order-manager": ["Amazon", "Walmart", "Shopify", "Target"],
  "88-review-system": ["Yelp", "Amazon", "Google", "TripAdvisor"],
  "89-price-compare": ["Google", "Amazon", "PayPal"],
  "90-discount-engine": ["Amazon", "Walmart", "PayPal"],
  "91-surge-pricing": ["Uber", "Lyft", "Bolt"],
  "92-digital-wallet-advanced": ["PayPal", "Block", "Stripe"],
  "93-multi-currency": ["Stripe", "PayPal", "Wise", "Airbnb"],
  "94-email-search": ["Google", "Microsoft", "Yahoo"],
  "95-crypto-exchange": ["Coinbase", "Binance", "Robinhood"],
  "96-leaderboard-games": ["Riot Games", "Epic Games", "Roblox"],
  "97-shared-calendar": ["Google", "Microsoft", "Apple"],
  "98-backup-manager": ["AWS", "Google", "Microsoft", "Dropbox"],
  "99-feature-store": ["Uber", "Feast", "Tecton", "Airbnb", "Google"],
  "100-search-ranking": ["Google", "Microsoft", "Amazon", "Netflix"],
  "101-log-search-elk": ["Splunk", "Elastic", "Datadog"],
  "102-auth-oauth-sso": ["Okta", "Microsoft", "Auth0", "Google"],
  "103-banking-ledger": ["Stripe", "Block", "Revolut", "JPMorgan Chase"]
};

function main() {
  console.log("Reading metadata from:", METADATA_PATH);
  const rawText = fs.readFileSync(METADATA_PATH, "utf8");

  // Read the JSON representation inside the typescript file
  const startIndex = rawText.indexOf("export const problemsMetadata: Record<string, ProblemMeta> = {");
  if (startIndex === -1) {
    throw new Error("Could not find problemsMetadata object in file.");
  }

  const header = rawText.substring(0, startIndex);
  const objectText = rawText.substring(startIndex);

  // We want to reconstruct the file with the companies field inside each item
  // Let's load the metadata dynamically by executing or parsing
  const metaObject: Record<string, any> = {};

  // For a robust and clean replacement, we can write a clean JSON parser and formatter
  // Let's read the metadata keys using regex
  const regex = /"([^"]+)":\s*\{([^}]+)\}/g;
  let match;
  const parsedItems: Record<string, any> = {};

  while ((match = regex.exec(rawText)) !== null) {
    const slug = match[1];
    const fieldsText = match[2];

    const item: any = {};
    const titleMatch = fieldsText.match(/"title":\s*"([^"]+)"/);
    const summaryMatch = fieldsText.match(/"summary":\s*"([^"]+)"/);
    const categoryMatch = fieldsText.match(/"category":\s*"([^"]+)"/);
    const difficultyMatch = fieldsText.match(/"difficulty":\s*(\d+)/);
    const keyFocusMatch = fieldsText.match(/"keyFocus":\s*"([^"]+)"/);

    if (titleMatch) item.title = titleMatch[1];
    if (summaryMatch) item.summary = summaryMatch[1];
    if (categoryMatch) item.category = categoryMatch[1];
    if (difficultyMatch) item.difficulty = parseInt(difficultyMatch[1], 10);
    if (keyFocusMatch) item.keyFocus = keyFocusMatch[1];

    parsedItems[slug] = item;
  }

  // Generate the new TS text
  let outText = `// This file is auto-generated and enriched with popular companies.

export interface ProblemMeta {
  title: string;
  summary: string;
  category: string;
  difficulty: number;
  keyFocus: string;
  companies?: string[];
}

export const problemsMetadata: Record<string, ProblemMeta> = {
`;

  const slugs = Object.keys(parsedItems).sort((a, b) => {
    const aNum = parseInt(a.split("-")[0], 10);
    const bNum = parseInt(b.split("-")[0], 10);
    return aNum - bNum;
  });

  slugs.forEach((slug, i) => {
    const item = parsedItems[slug];
    const companies = lldCompanies[slug] || [];

    outText += `  "${slug}": {
    "title": ${JSON.stringify(item.title)},
    "summary": ${JSON.stringify(item.summary)},
    "category": ${JSON.stringify(item.category)},
    "difficulty": ${item.difficulty},
    "keyFocus": ${JSON.stringify(item.keyFocus)},
    "companies": ${JSON.stringify(companies)}
  }${i === slugs.length - 1 ? "" : ","}\n`;
  });

  outText += `};\n`;

  fs.writeFileSync(METADATA_PATH, outText, "utf8");
  console.log("Metadata updated successfully!");
}

main();
