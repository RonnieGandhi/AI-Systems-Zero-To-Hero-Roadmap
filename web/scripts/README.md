# 🤖 TDR Leaderboard Scripts & Automation

This directory contains all bot generation, weekly progression, and database seeding scripts for **The Design Round (TDR)** platform.

For the full architectural guide, baseline specifications, and weekly Sunday workflows, see **[`BOT_SYSTEM_DOCUMENTATION.md`](../../BOT_SYSTEM_DOCUMENTATION.md)**.

---

## ⚡ Quick Command Reference

Run all commands from the `web/` directory:

```bash
# 1. Sunday Automated Command (Advance week progress & sync to Supabase)
npm run advance:week

# 2. Regenerate bot SQL files (seed_bots.sql & seed_comments.sql)
npm run generate:bots

# 3. Seed generated bot baseline to live Supabase DB
npm run seed:supabase
```

---

## 📂 File Overview

- [`advance-week.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/advance-week.ts): Sunday automated weekly progression simulation script.
- [`generate-bots.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/generate-bots.ts): Baseline generator script creating 250 bots and grounded comments.
- [`seed-supabase.ts`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed-supabase.ts): Supabase loader script using Service Role Key.
- [`seed_bots.sql`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed_bots.sql): Deterministic 250 bot SQL statements (`ON CONFLICT DO UPDATE`).
- [`seed_comments.sql`](file:///Users/gandhi.ronnie@postman.com/Documents/EXT/local-daily-updates-setup/web/scripts/seed_comments.sql): Grounded technical comments SQL statements.
