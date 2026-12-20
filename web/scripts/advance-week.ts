import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'crypto';
import { computeUserStatsFromProgress } from '../lib/progress-utils';

// Seeded PRNG (Mulberry32) for reproducible simulation steps
let seed = Date.now();
function random() {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomInt(min: number, max: number) {
  return Math.floor(random() * (max - min + 1) + min);
}

function getDeterministicUuid(prefixHex: string, index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-${prefixHex}-${hex}`;
}

const westernFirstNames = ["Alex", "Jordan", "Taylor", "Casey", "Morgan", "Riley", "Jamie", "Drew", "Sam", "Charlie", "Avery", "Peyton", "Skyler", "Cameron", "Dakota", "Quinn", "Rowan", "Hayden", "Emerson", "Finley"];
const westernLastNames = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis", "Rodriguez", "Martinez"];
const indianFirstNames = ["Aarav", "Vihaan", "Aditya", "Arjun", "Sai", "Rohan", "Krishna", "Ishaan", "Shaurya", "Ananya", "Diya", "Aadhya", "Saanvi", "Priya", "Neha", "Ridhi", "Kavya", "Sneha", "Rahul", "Amit", "Radhika", "Ritika", "Rashmi", "Richa", "Ruhi", "Rishabh", "Ritu", "Rupal", "Ragini", "Reet"];
const indianLastNames = ["Sharma", "Patel", "Singh", "Kumar", "Gupta", "Desai", "Shah", "Reddy", "Rao", "Joshi", "Iyer", "Nair", "Das", "Bose", "Ghosh", "Chowdhury", "Mehta", "Trivedi", "Mishra", "Pandey"];
const googleColors = ["1a73e8", "ea4335", "fbbc04", "34a853", "9334e6", "fa7b17", "00897b", "d81b60", "3f51b5", "00bcd4"];

function getRandomName() {
  if (random() < 0.75) {
    return { fn: indianFirstNames[randomInt(0, indianFirstNames.length - 1)], ln: indianLastNames[randomInt(0, indianLastNames.length - 1)] };
  }
  return { fn: westernFirstNames[randomInt(0, westernFirstNames.length - 1)], ln: westernLastNames[randomInt(0, westernLastNames.length - 1)] };
}

function getRandomAvatar(name: string) {
  if (random() < 0.15) return null;
  const color = googleColors[randomInt(0, googleColors.length - 1)];
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=${color}&color=fff&bold=true`;
}

// Load content registry slugs
const webDir = path.join(__dirname, '..');
const hldText = fs.readFileSync(path.join(webDir, 'content/registry.ts'), 'utf8');
const hldSlugs = [...hldText.matchAll(/register\(\"([^\"]+)\"/g)].map(m => m[1]);

const conceptText = fs.readFileSync(path.join(webDir, 'content/system-design/core-concepts/registry.ts'), 'utf8');
const conceptSlugs = [...conceptText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

const mcProbText = fs.readFileSync(path.join(webDir, 'content/machine-coding/problems/registry.ts'), 'utf8');
const mcProbSlugs = [...mcProbText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

const mcPatText = fs.readFileSync(path.join(webDir, 'content/machine-coding/design-patterns/registry.ts'), 'utf8');
const mcPatSlugs = [...mcPatText.matchAll(/registry\.set\(\"([^\"]+)\"/g)].map(m => m[1]);

// Load .env or .env.local safely (fallback to existing environment variables in CI / Cloudflare runtime)
const env: Record<string, string> = { ...process.env as Record<string, string> };
const envFiles = ['.env', '.env.local'];
for (const envFile of envFiles) {
  const envPath = path.join(webDir, envFile);
  if (fs.existsSync(envPath)) {
    const envText = fs.readFileSync(envPath, 'utf8');
    envText.split('\n').forEach(line => {
      const [k, ...rest] = line.split('=');
      if (k && rest.length > 0) {
        env[k.trim()] = rest.join('=').trim().replace(/^["']|["']$/g, '');
      }
    });
  }
}

const url = env['SUPABASE_URL'];
const key = env['SUPABASE_SERVICE_ROLE_KEY'] || env['SUPABASE_ANON_KEY'];

if (!url || !key) {
  console.error('❌ Error: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in environment or web/.env');
  process.exit(1);
}

const supabase = createClient(url, key);

function computeXpForProgress(progress: Record<string, any>) {
  const { totalXp, weeklyXp } = computeUserStatsFromProgress(progress);
  return { totalXp, weeklyXp };
}

function countTotalSolved(progress: Record<string, any>) {
  const categories = ["hld-progress", "hld-core-progress", "machine-coding-problems-progress", "machine-coding-patterns-progress"];
  let total = 0;
  categories.forEach(cat => {
    if (progress[cat]) total += Object.keys(progress[cat]).length;
  });
  return total;
}

const isDaily = process.argv.includes('--daily');

async function advanceWeek() {
  console.log(
    isDaily
      ? '🚀 Running Daily Bot Progression Simulation...'
      : '🚀 Running Weekly Bot Progression Simulation (Sunday Update)...'
  );

  // 1. Fetch all existing bot users
  let allBots: any[] = [];
  let page = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .like('id', '00000000-0000-4000-8000-%')
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (error || !data || data.length === 0) break;
    allBots.push(...data);
    if (data.length < pageSize) break;
    page++;
  }

  console.log(`📊 Found ${allBots.length} active bot accounts in Supabase.`);

  // Sort bots by existing total XP descending to maintain activity tiers
  allBots.sort((a, b) => (b.xp_score || 0) - (a.xp_score || 0));

  let totalNewCompletions = 0;
  let activeBotsCount = 0;
  const rankedBots: any[] = [];
  const botsToUpload: any[] = [];

  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  // 2. Simulate 0-3 problems per active day (today only in --daily mode, across 7 days otherwise)
  allBots.forEach((bot, botIndex) => {
    let progress = bot.progress || {
      "hld-progress": {}, "hld-starred": {}, "hld-notes": {},
      "hld-core-progress": {}, "hld-core-starred": {}, "hld-core-notes": {},
      "machine-coding-problems-progress": {}, "machine-coding-problems-starred": {}, "machine-coding-problems-notes": {},
      "machine-coding-patterns-progress": {}, "machine-coding-patterns-starred": {}, "machine-coding-patterns-notes": {}
    };

    // Determine bot activity probability based on rank
    // Weekly: Top 10: 4-6 days | 11-40: 2-4 days | 41-100: 1-2 days | 101+: 20% chance of 1 day
    // Daily: equivalent 1/7th daily probability
    let days: number[] = [];
    if (isDaily) {
      let dailyChance = 0.20 / 7;
      if (botIndex < 10) dailyChance = 5 / 7;
      else if (botIndex < 40) dailyChance = 3 / 7;
      else if (botIndex < 100) dailyChance = 1.5 / 7;
      if (random() < dailyChance) days = [6];
    } else {
      let activeDaysTarget = 0;
      if (botIndex < 10) activeDaysTarget = randomInt(4, 6);
      else if (botIndex < 40) activeDaysTarget = randomInt(2, 4);
      else if (botIndex < 100) activeDaysTarget = randomInt(1, 2);
      else if (random() < 0.20) activeDaysTarget = 1;
      if (activeDaysTarget > 0) {
        days = [0, 1, 2, 3, 4, 5, 6].sort(() => 0.5 - random()).slice(0, activeDaysTarget);
      }
    }

    let botNewSolved = 0;

    if (days.length > 0) {
      activeBotsCount++;

      days.forEach(dayOffset => {
        // Daily progress: 0 to 3 problems per day
        const dailySolved = randomInt(0, 3);
        if (dailySolved === 0) return;

        const dayTimestamp = now - (6 - dayOffset) * ONE_DAY_MS - randomInt(0, 8 * 3600 * 1000);

        for (let s = 0; s < dailySolved; s++) {
          // Choose topic type randomly (weighted: 40% HLD, 20% Core, 30% MC Prob, 10% MC Pattern)
          const roll = random();
          let cat = "hld-progress";
          let slugs = hldSlugs;
          let variant = "senior";
          let timeSpent = randomInt(450, 1800);

          if (roll < 0.40) {
            cat = "hld-progress";
            slugs = hldSlugs;
            variant = botIndex < 25 ? "staff" : "senior";
          } else if (roll < 0.60) {
            cat = "hld-core-progress";
            slugs = conceptSlugs;
            variant = "senior";
            timeSpent = randomInt(300, 1200);
          } else if (roll < 0.90) {
            cat = "machine-coding-problems-progress";
            slugs = mcProbSlugs;
            variant = "senior";
            timeSpent = randomInt(400, 1800);
          } else {
            cat = "machine-coding-patterns-progress";
            slugs = mcPatSlugs;
            variant = "entry";
            timeSpent = randomInt(200, 800);
          }

          // Find an uncompleted slug
          const uncompleted = slugs.filter(id => !progress[cat] || !progress[cat][id]);
          if (uncompleted.length > 0) {
            const chosenSlug = uncompleted[randomInt(0, uncompleted.length - 1)];
            if (!progress[cat]) progress[cat] = {};
            
            const weight = variant === "staff" ? 2.0 : variant === "senior" ? 1.5 : 1.0;
            const depthTier = timeSpent > 600 ? "deep" : timeSpent > 300 ? "solid" : "speed";
            
            progress[cat][chosenSlug] = {
              completedAt: dayTimestamp,
              timeSpentSeconds: timeSpent,
              variant: variant,
              weightApplied: weight,
              depthTier: depthTier,
              weightedTimeSpentSeconds: Math.round(timeSpent * weight)
            };

            botNewSolved++;
            totalNewCompletions++;
          }
        }
      });
    }

    // Recalculate XP scores based on updated progress
    const { totalXp, weeklyXp } = computeXpForProgress(progress);

    const record = {
      id: bot.id,
      name: bot.name,
      username: bot.username,
      email: bot.email,
      image_url: bot.image_url,
      progress: progress,
      xp_score: totalXp,
      weekly_xp_score: weeklyXp,
      created_at: bot.created_at
    };

    rankedBots.push(record);
    if (botNewSolved > 0 || bot.xp_score !== totalXp || bot.weekly_xp_score !== weeklyXp) {
      botsToUpload.push(record);
    }
  });

  // 3. Add new bots to simulate community growth (3-4/day in --daily mode, 20-30/week otherwise)
  const newBotsCount = isDaily ? randomInt(3, 4) : randomInt(20, 30);
  const startNewIndex = allBots.length + 1;
  console.log(`\n✨ Adding ${newBotsCount} new bot accounts to simulate community growth...`);

  for (let i = 0; i < newBotsCount; i++) {
    const idx = startNewIndex + i;
    const { fn, ln } = getRandomName();
    const botId = getDeterministicUuid("8000", idx);
    const cleanBase = `${fn}${ln}`.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
    const hashSuffix = createHash('md5').update(botId).digest('hex').slice(0, 5);
    const username = `${cleanBase}_${hashSuffix}`;
    const fullName = `${fn} ${ln}`;
    const avatar = getRandomAvatar(fullName);

    // Starter progress: 1-3 solved items
    const progress: Record<string, any> = {
      "hld-progress": {}, "hld-starred": {}, "hld-notes": {},
      "hld-core-progress": {}, "hld-core-starred": {}, "hld-core-notes": {},
      "machine-coding-problems-progress": {}, "machine-coding-problems-starred": {}, "machine-coding-problems-notes": {},
      "machine-coding-patterns-progress": {}, "machine-coding-patterns-starred": {}, "machine-coding-patterns-notes": {}
    };

    const starterSlugs = [...hldSlugs].sort(() => 0.5 - random()).slice(0, randomInt(1, 3));
    starterSlugs.forEach(id => {
      progress["hld-progress"][id] = {
        completedAt: isDaily ? now - randomInt(0, 8 * 3600 * 1000) : now - randomInt(0, 5 * ONE_DAY_MS),
        timeSpentSeconds: randomInt(400, 1000),
        variant: "entry",
        weightApplied: 1.0,
        depthTier: "solid",
        weightedTimeSpentSeconds: randomInt(400, 1000)
      };
    });

    const { totalXp, weeklyXp } = computeXpForProgress(progress);

    const newBot = {
      id: botId,
      name: fullName,
      username: username,
      email: `bot${idx}.${fn.toLowerCase()}.${ln.toLowerCase()}@gmail.com`,
      image_url: avatar,
      progress: progress,
      xp_score: totalXp,
      weekly_xp_score: weeklyXp,
      created_at: new Date().toISOString()
    };
    rankedBots.push(newBot);
    botsToUpload.push(newBot);
  }

  // Sort all bots by weekly XP descending for reporting
  rankedBots.sort((a, b) => b.weekly_xp_score - a.weekly_xp_score);

  const periodLabel = isDaily ? 'Today' : 'This Week';
  console.log(`\n📈 ${isDaily ? 'Daily' : 'Weekly'} Simulation Results:`);
  console.log(`  - Active Bots ${periodLabel}: ${activeBotsCount}`);
  console.log(`  - Total Problems Solved ${periodLabel}: ${totalNewCompletions}`);
  console.log(`  - New Bots Joined: ${newBotsCount}`);
  console.log(`  - Changed/New Bots To Upload: ${botsToUpload.length} / ${rankedBots.length}`);
  if (rankedBots[0]) {
    console.log(`  - Top Weekly Leaderboard (#1): ${rankedBots[0].name} (${rankedBots[0].weekly_xp_score} Weekly XP)`);
  }
  console.log(`  - Rank #5 Weekly XP: ${rankedBots[4]?.name || 'N/A'} (${rankedBots[4]?.weekly_xp_score || 0} Weekly XP)`);
  console.log(`  - Rank #10 Weekly XP: ${rankedBots[9]?.name || 'N/A'} (${rankedBots[9]?.weekly_xp_score || 0} Weekly XP)`);

  // 4. Batch Upload Only Changed/New Bots to Live Supabase DB
  console.log(`\n🚀 Uploading ${botsToUpload.length} changed/new bot records to Supabase...`);
  let successCount = 0;
  for (let i = 0; i < botsToUpload.length; i += 50) {
    const chunk = botsToUpload.slice(i, i + 50);
    const { error } = await supabase.from('users').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`❌ Error uploading chunk ${i / 50 + 1}:`, error.message);
    } else {
      successCount += chunk.length;
    }
  }

  // 5. Refresh xp_score and weekly_xp_score for all real (non-bot) users from their raw progress
  console.log(`\n🔄 Refreshing XP scores for real users...`);
  let realUsersScanned = 0;
  let realUsersChanged = 0;
  let realUsersUpdated = 0;
  let realPage = 0;

  while (true) {
    const { data, error } = await supabase
      .from('users')
      .select('id, progress, xp_score, weekly_xp_score')
      .not('id', 'like', '00000000-0000-4000-8000-%')
      .range(realPage * pageSize, (realPage + 1) * pageSize - 1);

    if (error) {
      console.error(`❌ Error fetching real users page ${realPage + 1}:`, error.message);
      break;
    }
    if (!data || data.length === 0) break;

    realUsersScanned += data.length;

    const toUpdate = data
      .map(user => {
        const { totalXp, weeklyXp } = computeXpForProgress(user.progress || {});
        return {
          id: user.id,
          xp_score: totalXp,
          weekly_xp_score: weeklyXp,
          changed: user.xp_score !== totalXp || user.weekly_xp_score !== weeklyXp,
        };
      })
      .filter(u => u.changed);

    realUsersChanged += toUpdate.length;

    for (const user of toUpdate) {
      const { error: updateError } = await supabase
        .from('users')
        .update({
          xp_score: user.xp_score,
          weekly_xp_score: user.weekly_xp_score,
        })
        .eq('id', user.id);

      if (updateError) {
        console.error(`❌ Error updating XP for user ${user.id}:`, updateError.message);
      } else {
        realUsersUpdated++;
      }
    }

    if (data.length < pageSize) break;
    realPage++;
  }

  console.log(`  - Real Users Scanned: ${realUsersScanned}`);
  console.log(`  - Real Users With Changed XP: ${realUsersChanged}`);
  console.log(`  - Real Users Updated: ${realUsersUpdated}`);

  console.log(isDaily ? `\n🎉 DAILY UPDATE COMPLETE!` : `\n🎉 SUNDAY WEEKLY UPDATE COMPLETE!`);
  console.log(`Successfully updated ${successCount} bot records and ${realUsersUpdated} real user XP scores in live Supabase DB!`);
}

advanceWeek().catch(err => {
  console.error('Fatal execution error:', err);
});
