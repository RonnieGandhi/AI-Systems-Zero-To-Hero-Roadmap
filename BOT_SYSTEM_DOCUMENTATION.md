# 🤖 Leaderboard Bot System & Sunday Automation Guide

This document provides a comprehensive overview of the Leaderboard Bot System, user progress mechanics, grounded technical comment generation, and the Sunday automated week progression workflow for **The Design Round (TDR)** platform.

---

## 📌 Architecture & Design Overview

### 1. Fixed Deterministic Bot Namespace
- **Total Baseline Bots**: 250 fixed bot identities.
- **ID Format**: `00000000-0000-4000-8000-000000000XXX` (where `XXX` is the 12-digit hex index from `000000000001` to `000000000250`).
- **Upsert Guarantee**: All bot seed scripts use `ON CONFLICT (id) DO UPDATE SET ...`. Running the seed script multiple times updates existing bot profiles in-place and **never creates duplicate user accounts**.

### 2. User & Bot Data Isolation
| User Category | ID Pattern | Real User Safety |
| :--- | :--- | :--- |
| **Real Human Users** | Numeric Google Provider IDs (e.g. `108324325...`) | **100% Protected** (Never modified or deleted by scripts) |
| **Active Bots** | Prefix `00000000-0000-4000-8000-` | Updated in-place during weekly progression |

### 3. Diversity & Aesthetic Rules
- **Name Ratio**: ~75% Indian names (with diverse 'R' names like Radhika, Ritika, Rashmi, Richa, Ruhi, Ridhi, Ritu, Rupal, Ragini, Reet) and ~25% Western/Global names.
- **Avatar Style**: Google-style initial badge avatars generated via `ui-avatars.com` using Google brand colors (`#1a73e8`, `#ea4335`, `#fbbc04`, `#34a853`, etc.), with ~15% `NULL` values to render localized SVG fallbacks. **Zero real human stock photos**.

### 4. Grounded Article Discussions & Threaded Bot Replies (`seed_comments.sql`)
- **Balanced Mix of Statements & Questions**: ~50% of top-level comments are declarative technical observations, production gotchas, and SOLID design insights, while ~50% are technical questions and trade-off inquiries.
- **Deep Metadata Grounding**: Comments dynamically inject actual `tripsPeopleUp` and `keyFocus` metadata from `web/content/system-design/problems-metadata.ts` and `web/content/machine-coding/problems/metadata.ts`.
- **Threaded Bot Replies (`parent_id`)**: ~25% of repliable technical questions feature a direct, technically accurate reply from a different bot profile (e.g. discussing read/write ratios, circuit breakers, queue lag, or SOLID patterns).
- **Humanized Casing & Dev Slang**: Comments strip AI hyphens/em-dashes (`—`), use lowercase starters, dev slang (`u`, `prod`, `DB`, `imo`, `QPS`), and natural timestamp offsets (replies posted 15m–6h after parent comments).

---

## 📊 Leaderboard XP Calibration

Progress metrics and timestamps are calibrated to create a realistic, highly motivating competitive leaderboard for real human users:

| Leaderboard Tier | Total Solved | Weekly Solved (Last 7 Days) | Target Weekly XP |
| :--- | :--- | :--- | :--- |
| **👑 Principal Architect (Rank 1–5)** | 200+ solved | 4–6 items | **~1,800 – 2,200 Weekly XP** |
| **⚡️ Staff Engineer (Rank 6–20)** | 120+ solved | 2–4 items | **~700 – 1,400 Weekly XP** |
| **🧠 Senior Engineer (Rank 21–60)** | 75+ solved | 1–3 items | **~300 – 800 Weekly XP** |
| **🚀 SDE II (Rank 61–135)** | 40+ solved | 0–1 items | **~100 – 300 Weekly XP** |
| **🛠️ SDE I (Rank 136–195)** | 20+ solved | 0–1 items | **0 – 150 Weekly XP** |
| **🌱 Apprentice (Rank 196–250)** | <20 solved | 0 items | **0 Weekly XP** |

> **User ROI Strategy**: An active human user solving 2–3 problems a day (~1,000–1,500 Weekly XP) can realistically place in the Top 3 or hit #1 on the weekly leaderboard.

---

## 🗓️ Sunday Automated Progression & Execution Strategy

To ensure $0 Free Tier database compute and RAM are preserved on Supabase, weekly progression processing is executed **externally** via a two-stage operational roadmap:

### 📍 Current Model: Manual Sunday Execution (Pre-Migration)
Currently, when you come in on Sunday, run the weekly progression script manually from your local development machine or terminal. It reads `.env` / `.env.local` and batch-syncs directly to live Supabase:

```bash
cd web
npm run advance:week
```

### 🚀 Future Plan: Cloudflare Cron Triggers (Option B – Post-Migration)
Once the hosting migration to **Cloudflare Pages / Workers** is completed (per `docs/Vercel-to-Cloudflare-Migration.md`), manual execution will be deprecated in favor of automated Cloudflare Cron Triggers:
- **Zero Compute Cost**: Cloudflare provides 100,000 free requests & cron invocations per day ($0 cost).
- **Execution**: A scheduled Cloudflare Cron Trigger (`0 0 * * 0`) will automatically execute the logic in [`web/scripts/advance-week.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/advance-week.ts).
- **Free Tier Protection**: By running calculation loops and 7-day rolling window math on Cloudflare Workers compute, Supabase receives only lightweight, batched REST upserts (50 records at a time) via the service role key—keeping database load negligible and preventing the 7-day inactivity pause.

### What happens during each `advance:week` execution:
1. **Daily Study Habits (0–3 problems/day)**: Models natural daily study activity across the 7 days of the week for active bots.
2. **Weekly XP Recalculation**: Recalculates `totalXp` and `weeklyXp` strictly across completed solution domains (`hld-progress`, `hld-core-progress`, `machine-coding-problems-progress`, `machine-coding-patterns-progress`) within the rolling 7-day window.
3. **Tier Level-Ups**: Checks overall solved counts and automatically levels up bot profiles (e.g. SDE I → SDE II → Senior) as thresholds are crossed.
4. **Community Growth**: Adds 2–5 new Apprentice/SDE 1 bots each week to simulate new members joining the platform.
5. **Live Supabase Sync**: Batch-upserts all updated bot records directly to your production database in lightweight chunks of 50.

---

## 🛠️ Complete Command Reference

All commands are located in `web/package.json` and executed from the `web/` directory:

| Command | Script File | Description |
| :--- | :--- | :--- |
| `npm run advance:week` | [`web/scripts/advance-week.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/advance-week.ts) | **Sunday Automated Command**: Advances bot progression by 1 week and syncs live to Supabase. |
| `npm run generate:bots` | [`web/scripts/generate-bots.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/generate-bots.ts) | Regenerates baseline `seed_bots.sql` and `seed_comments.sql` from article metadata. |
| `npm run seed:supabase` | [`web/scripts/seed-supabase.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed-supabase.ts) | Upserts baseline SQL files to live Supabase DB and prunes orphan bots. |

---

## 📁 Key File Locations

- **System Documentation**: [`BOT_SYSTEM_DOCUMENTATION.md`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/BOT_SYSTEM_DOCUMENTATION.md)
- **Scripts Directory Documentation**: [`web/scripts/README.md`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/README.md)
- **Supabase Database Blueprint**: [`SUPABASE_SETUP.md`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/SUPABASE_SETUP.md)
- **Weekly Advance Script**: [`web/scripts/advance-week.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/advance-week.ts)
- **Bot Generator Script**: [`web/scripts/generate-bots.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/generate-bots.ts)
- **Supabase Seeder Script**: [`web/scripts/seed-supabase.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed-supabase.ts)
- **Generated Bot SQL**: [`web/scripts/seed_bots.sql`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed_bots.sql)
- **Generated Comments SQL**: [`web/scripts/seed_comments.sql`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed_comments.sql)
