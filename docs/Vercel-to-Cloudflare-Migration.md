# EPIC — Cloudflare Migration (the-design-round)

> **Status:** Ready to execute · **Priority:** P0 · **Owner:** Founder
> **Target window:** Back half of Phase 1 (Jul–Sep), **before** the LinkedIn/YouTube distribution ramp.
> **Goal:** Move the site off Vercel (Hobby, request-capped, non-commercial) onto a host whose pricing model fits an overwhelmingly-static workload, so cost stays ~$0 through 50k–200k MAU.

---

## 0. Decision record (read first)

**Target platform: Cloudflare Pages** — *not* AWS. On Cloudflare Pages, requests to static assets are free and unlimited on every tier, bandwidth is unmetered, and commercial use is allowed on the free plan. AWS (Amplify / S3+CloudFront / Lambda) reintroduces metered requests and egress — the opposite of the goal.

**Approach: Path A — static export (`output: 'export'`) for content + keep the existing API routes as Cloudflare Pages Functions.**
- Confirmed from the codebase: every content route uses `generateStaticParams()`, there is no `dynamic`/`revalidate`/`runtime='edge'`, no `cookies()`/`headers()`/`searchParams` at render time, and all user state is client-side localStorage. The content is genuinely 100% static.
- The dynamic surface (4 API routes — see §1.1) is **kept**, ported to Pages Functions. Content stays free static delivery; only the API calls invoke Functions (well under the free 100K/day).
- **Fallback:** if rewriting the route handlers as Pages Functions is more friction than you want, use the OpenNext Cloudflare adapter (`@opennextjs/cloudflare`) instead — it runs the existing Next route handlers as-is on the Workers Node runtime (so `google-auth-library` may work unchanged). More config, same Worker-invocation cost for the API routes. Static content stays free either way.

**Auth decision: KEEP custom Google login (signed cookie). Do NOT move to Supabase Auth.** Two deliberate reasons:
1. **MAU avoidance** — custom login never registers users as Supabase Auth MAUs, so the 50K MAU ceiling is moot. Supabase remains pure database/storage.
2. **Portability** — Google stays your identity provider and Supabase is just Postgres (a clean `pg_dump` away from RDS/elsewhere). Adopting Supabase Auth would weld identity to `auth.uid()` and create lock-in. Custom login keeps the identity layer provider-independent.

**Security model that follows from that:** the route handlers (now Pages Functions) are the auth boundary, hardened per §0.1 (signed `tdr_session` cookie, no header fallback, gated mock, fail-closed secret, service-role key server-side only). Tables stay **service-role-only** (public read removed). This is *handler-enforced* auth, not DB-enforced RLS — an honest tradeoff: it's safe enough given the §0.1 hardening, but it means the Function handlers must stay correct (RLS would let Postgres enforce ownership even if a handler had a bug). Accepted for the portability/MAU benefits.

**Non-goals for this epic:** no feature work, no Year-2 dynamic features, no redesign, no auth-system swap. This is a host move only. Same URLs in, same URLs out.

---

## 0.1 Pre-launch security hardening (DONE — on current Vercel setup, carries into the Functions)

These were live vulnerabilities in the current setup, fixed before launch. They define what protects the data today, and the **same hardened handlers** are what get ported to Pages Functions in Story 2.

| Issue | Status | Fix |
|---|---|---|
| `users`/`feedbacks` had an `anon` SELECT RLS policy → all 217 emails readable with the public key | ✅ Fixed | Dropped "Allow public read access" on both tables; only `service_role` can read. Verify: anon `select('*')` returns empty. |
| `/api/progress` accepted an unverified `x-user-id` header → IDOR (read/write anyone's data) | ✅ Fixed | Removed the header fallback from the route and both client sync paths. |
| `tdr_session` cookie held the **raw, unsigned** Google sub → forgeable by hand | ✅ Fixed | Cookie now HMAC-signed (`userId.sig`) with `SESSION_SECRET`; verified with `timingSafeEqual` on every read. |
| `mock-google-token-hld-prep` issued a valid session in prod → hardcoded backdoor | ✅ Fixed | Gated behind `NODE_ENV !== "production"`. |
| Missing `SESSION_SECRET` silently used a known default | ✅ Fixed | Sign throws / verify returns null if the secret is absent (fail closed). |

**Required operational step:** set `SESSION_SECRET` to a strong random value (`openssl rand -hex 32`) in **Vercel prod env now**, and in the **Cloudflare Function env** at migration time. Auth fails closed without it (by design). Rotating it only forces a one-time silent re-login; **no data loss** (identity is the Google sub in `users.id`, unrelated to the secret).

**Pre-launch verification (3 checks):** (1) normal login works; (2) `curl` `/api/progress` with a forged `tdr_session=<sub>` → 401; (3) `curl` the mock-token login against prod → 401.

---

## 0.5 Cost model (what "$0" actually means)

| Layer | Cost | Notes |
|---|---|---|
| Static content (~99% of traffic) | **$0, unlimited** | Static requests free + unmetered bandwidth on every Cloudflare tier. Holds at 15K views or 200k MAU. This is the cap that disappears. |
| Pages Functions (4 API routes) | **$0 up to 100K req/day** | All per-action (login, logout, progress sync, feedback), not per-pageview. At your scale this is low thousands/day — single-digit % of the budget, resets daily. |
| Functions (if ever > 100K/day) | **$5/mo for 10M/mo** | The only Cloudflare path off $0; only if progress-sync volume explodes. A price bump, not a re-platform. |
| Commercial use | **Allowed on free tier** | Fixes the Hobby non-commercial problem; premium layer permitted. |
| Supabase (database only) | **$0** within free tier | 500MB DB, 5GB egress, unlimited API requests, commercial use allowed. **Custom login ⇒ Supabase Auth MAU ≈ 0**, so the 50K MAU limit does not apply. |
| Supabase ceiling | **$25/mo (Pro)** | The relevant ceiling is **500MB storage** (permanent once crossed), ~25K registered users away at your data shape — see Appendix B. Not MAU. |

**Not hosting costs (exist on any host):** domain (~$10–15/yr), any third-party APIs added later.

**The discipline that keeps it $0:** render content at build time; keep the Functions per-action (never invoked during page render); keep heavy data out of Postgres (Appendix B). A stray server-only call in a layout, or `runtime='edge'`, would pull a static route onto a Function — avoid it.

**Bottom line:** hosting goes to $0 and stays there through the 9–12 month plan. Two free tiers carry it: Cloudflare (static unlimited + 100K Function calls/day) and Supabase (database, with MAU irrelevant under custom auth). The only ceilings are Functions > 100K/day (→ $5/mo) or Postgres > 500MB (→ $25/mo) — both fixed steps, not migrations. Note: Supabase free projects pause after 7 days of *no* traffic; irrelevant with daily users.

---

## 1. Known blast radius (from the code already reviewed)

The app logic doesn't change; these are the Vercel-specific / runtime-specific items to handle.

| Item | Where | Action |
|---|---|---|
| `redirects()` (9 rules) | `next.config.ts` | Move to Cloudflare `_redirects` (static export ignores `redirects()`) — see Story 3 |
| `headers()` (image cache) | `next.config.ts` | Move to Cloudflare `_headers` (static export ignores `headers()`) — see Story 3 |
| **4 API routes** (kept) | `app/api/*` | Port to Pages Functions (`functions/api/*`), URLs unchanged — see §1.1 / Story 2 |
| `google-auth-library` | `/api/auth/google` | Node lib, unreliable on the Workers runtime → **swap to `jose`** JWKS verification of the Google ID token (Workers-compatible). Or keep it via the OpenNext fallback (Node runtime). |
| `@vercel/speed-insights` | dep + a component | Remove; optionally add Cloudflare Web Analytics (you already run GA) |
| `next/image` (if used) | renderers | Set `images.unoptimized = true` for export, or a loader |
| `SESSION_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_ID` | Function env | Move to Cloudflare Function secrets (never client-side) |
| Build output dir | build | `output: 'export'` emits to `out/`; set Pages output dir to `out` |

Everything else — Supabase client calls, localStorage progress, the explorers, prefetch wrapper, the validation/codegen build scripts — carries over unchanged.

### 1.1 API route inventory (the dynamic surface)

Five routes exist today. One becomes a static file; the other four are **kept** and ported to Pages Functions with the §0.1 hardening intact.

| Route | Today | Disposition on Cloudflare |
|---|---|---|
| `/api/search` | Reads build-time content (`getAllProblems()` etc.), returns JSON | **Delete the route → static file.** Generate `public/search-index.json` at build (add to existing `scripts/` codegen); client fetches the static file. Zero compute. |
| `/api/auth/google` | Custom Google `verifyIdToken` + Supabase upsert + sets signed `tdr_session` cookie | **Port to `functions/api/auth/google.ts`.** Swap `google-auth-library` → `jose` JWKS verification. Keep signed-cookie + gated-mock + fail-closed-secret logic. |
| `/api/auth/logout` | Clears `tdr_session` cookie | **Port to `functions/api/auth/logout.ts`.** Trivial. |
| `/api/progress` | Verifies signed cookie, read-merge-write progress to Supabase (service-role) | **Port to `functions/api/progress.ts`.** Verify signed cookie; service-role Supabase calls work from the Function. |
| `/api/feedback` | Validates + inserts feedback row to Supabase (service-role) | **Port to `functions/api/feedback.ts`.** Trivial insert. |

**Net result:** four small Pages Functions, all per-action, all free under 100K/day. Auth stays custom (no Supabase Auth, no MAU counting, no lock-in). Tables stay service-role-only; the hardened Function handlers are the auth boundary.

---

## 2. Stories

### Story 0 — Pre-flight scope check (½ day)
Confirm the blast-radius table is complete:

```bash
grep -rn "next/image" app components
grep -rn "@vercel" .                       # speed-insights and anything else
grep -rn "export const dynamic\|export const revalidate\|runtime *= *'edge'" app
grep -rn "cookies()\|headers()\|searchParams" app   # at render time = export blocker
grep -rn "google-auth-library\|googleapis" .
ls app/api/**/route.ts 2>/dev/null          # full list of API routes to port
grep -rn "middleware" . --include=middleware.ts
grep -rn "SERVICE_ROLE\|SESSION_SECRET" app components lib   # confirm secrets are server-only
```

**Acceptance:** confirmed list of dynamic surfaces. Known (§1.1): `/api/search` (→ static), `/api/auth/google`, `/api/auth/logout`, `/api/progress`, `/api/feedback` (→ Functions). Flag anything else.

---

### Story 1 — Make the content build static-export clean (½ day)
- Add `output: 'export'` and `images: { unoptimized: true }` to `next.config.ts`.
- Remove `redirects()` and `headers()` from `next.config.ts` (move to Cloudflare in Story 3).
- Run `bun run build`; confirm it emits `out/` with the full ~496 pages prerendered and no static-export errors. (Static export will not emit the `app/api/*` routes — that's expected; they're ported separately in Story 2.)

```ts
// next.config.ts (after)
import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  // redirects() and headers() removed — now handled by Cloudflare _redirects/_headers
};
export default nextConfig;
```

**Acceptance:** `bun run build` produces `out/` with all content routes; `npx serve out` renders problems, sheets, core-concepts, design-patterns, and 404 correctly.

---

### Story 2 — Port the 4 API routes to Pages Functions (1–1.5 days, the substantive piece)

Carry the existing hardened handlers over; the only real change is the Google verification library and the Next→Cloudflare handler signatures.

**2a — Search → static file.** Add a build step (alongside existing `scripts/` codegen) that writes `public/search-index.json` from `getAllProblems()` / `getAllCoreConcepts()` / etc. Point the client search at the static file. Delete `app/api/search/route.ts`.

**2b — Port auth/google with a `jose` swap.** `functions/api/auth/google.ts`:
- Replace `OAuth2Client.verifyIdToken` with `jose` `jwtVerify` against Google's JWKS (`https://www.googleapis.com/oauth2/v3/certs`), checking `aud === GOOGLE_CLIENT_ID` and `iss` is `accounts.google.com`. `jose` is Workers-compatible; `google-auth-library` is not reliable there.
- Keep verbatim: the HMAC `signSession`, the gated mock (`NODE_ENV !== "production"`), the fail-closed secret, the Supabase upsert, the cookie options.
- (Fallback: if you use the OpenNext adapter instead of static-export Functions, the existing `google-auth-library` handler may run as-is on the Node runtime — no `jose` swap needed.)

**2c — Port logout / progress / feedback.** `functions/api/auth/logout.ts`, `functions/api/progress.ts`, `functions/api/feedback.ts`:
- These are mechanical: same logic, Cloudflare `PagesFunction` signature instead of Next `Request`/`NextResponse`. `progress` keeps the signed-cookie `verifySession` (no `auth.uid()`, no RLS — handler is the boundary). Supabase service-role calls work from the Function.
- **CRITICAL:** Next.js `cookies().set()` does NOT work in Pages Functions. You must manually return a native `Response` and use `response.headers.append("Set-Cookie", "tdr_session=...")`.

**2d — Function secrets.** Set `SESSION_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `GOOGLE_CLIENT_ID` as Cloudflare **Function/Pages secrets**. Never client-side. The browser only ever sees `NEXT_PUBLIC_*`.
- **CRITICAL:** `process.env.SESSION_SECRET` does NOT work in Pages Functions. You must extract secrets from the injected context: `const secret = context.env.SESSION_SECRET;`.

**2e — Tables stay service-role-only.** No RLS owner-policies (there's no Supabase Auth session, so `auth.uid()` is null). The §0.1 "public read dropped, service_role full access" state is correct and stays. Confirm with the anon `select('*')` test.

**Acceptance:**
- Google sign-in/out works via the ported Functions on the preview deploy.
- `curl` `/api/progress` with a forged `tdr_session` → 401; mock-token login against the preview's prod build → 401.
- Search works from the static `search-index.json`.
- No service-role key, `SESSION_SECRET`, or Google secret reachable from the client bundle.

---

### Story 3 — Cloudflare config: redirects + headers (½ day)
Create `public/_redirects` (translated 1:1 from `next.config`, static rules first):

```
/system-design/sheets/arch30    /system-design/sheets/arch25       301
/system-design/sheets/arch70    /system-design/sheets/arch50       301
/system-design/sheets/arch100   /system-design/sheets/arch75       301
/core-concepts                  /system-design/core-concepts       301
/core-concepts/:slug            /system-design/core-concepts/:slug 301
/sheets/:sheet                  /system-design/sheets/:sheet       301
/problems                       /system-design/sheets/archAll      301
/system-design/problems         /system-design/sheets/archAll      301
/problems/:slug                 /system-design/problems/:slug      301
```

Create `public/_headers` for long-lived asset caching (Pages already serves `_next/static` immutable; this covers public images):

```
/*.png
  Cache-Control: public, max-age=31536000, immutable
/*.svg
  Cache-Control: public, max-age=31536000, immutable
/*.jpg
  Cache-Control: public, max-age=31536000, immutable
/*.webp
  Cache-Control: public, max-age=31536000, immutable
```

> Note: `_headers` matching is path-based; if extension globs misbehave, move images under `/img/*` and match that prefix.

**Acceptance:** every redirect returns 301 on the preview deploy; image responses carry the immutable cache header.

---

### Story 4 — Pages project + preview deploy (½ day)
- Create a Cloudflare Pages project from the GitHub repo. Framework preset: **Next.js (Static HTML Export)**. Build command: `bun run build` (CF supports bun; your validation/codegen scripts run fine). Output dir: `out`. `functions/` is picked up automatically for the API routes.
- Set env vars: public `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and the Function secrets from Story 2d.
- Deploy to the `*.pages.dev` preview URL. **Do not touch DNS yet.**

**Acceptance:** preview serves the full site; spot-check 10+ URLs across page types; login + progress sync + feedback work; redirects work; 404 renders.

---

### Story 5 — Cutover + SEO safety (½ day, low-traffic window)
- Move DNS to Cloudflare; point `thedesignround.com` at the Pages project.
- Verify **every path is identical** to production (URL parity keeps this SEO-neutral).
- Confirm `sitemap.xml` and `robots.txt` serve; resubmit sitemap in Google Search Console and Bing Webmaster Tools.
- Watch Search Console **Indexed Pages** for a week — should hold steady.

**Acceptance:** site live on Cloudflare at the same domain/paths; sitemap resubmitted; indexed-page count stable 7 days post-cutover.

---

### Story 6 — Post-cutover cleanup + the prefetch payoff (½ day)
- Remove `@vercel/speed-insights` (dep + component). Optionally enable Cloudflare Web Analytics. GA already covers traffic.
- **Invert the prefetch decision:** flip `@/components/link` back to default prefetch for same-tab links — on Cloudflare those segment prefetches are free static requests, so the SPA polish returns for $0. Keep `<a>` on the `target="_blank"` lists (correct on any host) and `prefetch={false}` on any link pointing at a Function-backed route (so hover doesn't burn a Function call).
- Decommission the Vercel project (or leave it idle) once Cloudflare is verified stable.

**Acceptance:** Speed Insights removed; navbar/content links prefetch again; new-tab lists still `<a>`; Function-backed links not prefetched; Vercel project retired.

---

## 3. Rollback plan
DNS is the single switch. If anything breaks at cutover, repoint DNS back to Vercel (keep TTL low during the window) — the Vercel deployment stays live and untouched until Story 6. Zero data risk: content is static and in git; user state is in localStorage/Supabase, both host-independent.

---

## 4. Risk register (additions for this epic)

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| M1 | Migration deferred too long → 1M cap hit during distribution ramp | High | Time-box to before Phase 2; the Vercel prefetch-off holding pattern is a tourniquet with a known expiry |
| M2 | `jose` Google-token verification differs from `google-auth-library` (edge cases) | Medium | Verify `aud`/`iss`/`exp` explicitly; test with a real Google login on the preview before cutover; OpenNext fallback keeps the original lib if needed |
| M3 | Handler-enforced auth (no RLS) → a Function bug could expose data | Medium | Keep handlers minimal and reviewed; §0.1 hardening in place; tables service-role-only so the anon key alone exposes nothing; RLS remains a future option if you ever adopt Supabase Auth |
| M4 | A URL changes during cutover → SEO/indexing hit | Medium | URL-parity check in Story 5; 301s for anything that moves; watch Search Console |
| M5 | Static-export blocker found late (hidden dynamic dependency in content) | Low | Story 0 grep catches it; OpenNext adapter is the documented fallback |
| M6 | Pages build env can't run bun + codegen scripts | Low | CF supports bun; validate in Story 4 preview before cutover |
| M7 | Supabase 500MB storage crossed (permanent step) | Low | Keep files/logs out of Postgres (Appendix B); usage alert at 80%; $25/mo Pro is the fix. (MAU is N/A under custom auth.) |

---

## 5. Epic acceptance criteria (definition of done)
- All ~496 content URLs resolve at **identical paths** on Cloudflare; all 9 redirects return 301.
- The 4 API routes run as Pages Functions (custom Google login retained, `jose` verification, signed cookie); search served as a static file.
- Login, logout, progress sync, feedback all work end-to-end; forged-cookie and mock-token attacks return 401; no secrets in the client bundle; tables service-role-only.
- Function usage is per-action and well under 100K/day; Supabase MAU stays ~0.
- Search Console indexed-page count holds steady for 7 days post-cutover.
- Prefetch re-enabled for same-tab navigation; `@vercel/*` and `google-auth-library` removed; Vercel project retired.
- Edge-request cap is no longer a constraint at any traffic level.

---

## 6. Effort estimate
~**3–4 focused days** total (≈1 weekend + an evening), Story 2 (the `jose` swap + 4 Function ports) being the only non-trivial piece. Sequence Stories 0–4 on a preview deploy with zero production risk; Stories 5–6 in one low-traffic cutover window.

---

## 7. Open decisions
- [x] **Auth → keep custom Google login (signed cookie).** Reasons: no Supabase MAU counting (50K ceiling moot) + portability (Google is IdP, Supabase is portable Postgres, no Supabase-Auth lock-in).
- [x] **API routes → keep, ported to Pages Functions** (not removed, not Supabase Auth/RLS).
- [x] **Interim security → done** (§0.1): public-read closed, IDOR closed, signed cookie, mock gated, fail-closed secret. Safe to launch on Vercel today.
- [x] **Data portability** → tables keyed on Google sub (yours), Supabase is storage only → future RDS move is a clean `pg_dump`.
- [x] **Weekly Bot Progression & Leaderboard Cron (Option B)** → run `npm run advance:week` manually during current phase; upon migration, attach a free Cloudflare Cron Trigger (`0 0 * * 0`) to a Pages Function / Worker to execute weekly progression without touching Postgres compute ($0 Free Tier safe).
- [ ] Google verification: `jose` JWKS (lean — static-export Functions) vs keep `google-auth-library` via OpenNext (lean only if you choose the OpenNext path).
- [ ] Cloudflare Web Analytics on/off (lean: off; GA already in place).
- [ ] Keep Vercel idle as a warm rollback for N weeks, or decommission immediately (lean: keep 2 weeks).

---

## Appendix A — Alternatives considered & rejected

| Option | Verdict | Why |
|---|---|---|
| **Stay on Vercel Hobby + optimize** | Tourniquet only | Vercel meters the *static* request tier that dominates traffic; no amount of "more static" moves the 1M cap. Survives a one-week spike today; structurally too small at 50k–200k MAU. Also non-commercial ToS. |
| **Vercel Pro** | Works, not free | 10M requests + no hard pause + commercial use. Right if revenue-positive; $20/mo + overage at high MAU. Not the $0 goal. |
| **CloudFront in front of Vercel** | Worst option | CloudFront bills per-request *and* per-GB egress — solving a metering problem by adding a meter. Keeps Hobby commercial issue; only shields cache hits; heaviest setup. |
| **Cloudflare (free CDN) in front of Vercel** | Stopgap only | Saves on cache hits, but: two CDNs in series, deploy-busts-cache misses leak to Vercel, RSC cache fiddly, Hobby commercial issue remains. Hosting *on* Pages is cleaner for similar effort. |
| **GitHub Pages** | Strict subset of Pages | Static-only (no compute → the 4 API routes homeless), ToS forbids commercial use, ~100GB/mo + 1GB caps, no first-class redirects/headers. Keep GitHub as repo + README discovery hub (§5.4), not host. |
| **WordPress** | Step backwards | Dynamic PHP/MySQL per-request = opposite of static-first. Full rewrite (loses React explorers + TSX/JSON content pipeline), $10–30+/mo hosting, security-patching tax, slower iteration. |
| **AWS (S3 + CloudFront + Lambda + Route 53)** | Wrong shape | Powerful but metered per-request + egress (the trap being escaped), small/expiring free tier, steepest setup. For "deep in AWS / funded platform team" — not this situation. |
| **Supabase Auth + RLS (instead of custom login)** | Rejected for now | Safer-by-construction (DB-enforced ownership) and removes Functions, BUT counts toward 50K MAU and welds identity to `auth.uid()` (lock-in). The portability + MAU priorities won; custom login + service-role-only tables + §0.1 hardening is the chosen tradeoff. RLS stays available if priorities change. |

**Chosen: Cloudflare Pages (static export) + custom Google login as Pages Functions + Supabase as portable Postgres.** Keeps the existing code and build pipeline, $0 at scale, commercial use allowed, no auth lock-in, Workers/R2/D1 ready for Year 2.

---

## Appendix B — Data-placement rules (keep Postgres lean, $0 longer)

The one permanent-once-crossed ceiling is Supabase's 500MB Postgres. At your data shape (email + name + a progress JSON, ~5–20KB/user) that's ~25K **registered** users away — but only if heavy data stays *out* of Postgres. Make these rules from the start, especially for Year-2 features:

- **Postgres = structured per-user state only** (progress, profile, settings). Small rows.
- **Files → object storage, never the DB.** Résumés (§4.6), images, downloads → Cloudflare R2 (10GB free, no egress fees) or Supabase Storage; store only a URL in Postgres.
- **Events/logs → not main Postgres.** The outcome-data flywheel (§11.4) and per-interaction logging → Cloudflare Analytics Engine (free, unlimited cardinality) or aggregate before storing. High-volume event rows fill 500MB early.
- **Prune transient data** (expired sessions, dead progress keys for removed problems).

Set a Supabase usage alert at ~80% so the 500MB line is visible months out.

---

## Appendix C — Which ceiling hits first (so you watch the right one)

After this migration the scary Vercel cap is gone; the rest are cheap fixed steps at real success. Likely order:

1. **You stop shipping** (spec risk #2, months 3–12) — the real first limiter, behavioral not technical. No $ fixes it.
2. **Supabase 500MB storage** — first *infra* ceiling, permanent once crossed, ~25K registered users away — *unless* files/logs land in Postgres (Appendix B), which jumps it to #1.
3. **Cloudflare 100K Functions/day** — distant; 4 per-action routes; → $5/mo.
4. **Supabase 50K MAU** — **not applicable** under custom login (auth doesn't hit Supabase Auth).
5. **Vercel 1M edge requests** — *was* the emergency; **eliminated** by this migration.

Takeaway: infra is a solved, $5–25/mo-at-scale problem after the move. Shipping consistency is the only ceiling money can't buy past.

---

## Appendix D — Year-2 split architecture (forward-looking, do NOT build now)

When the paid career layer (§4.7) arrives *with revenue*: free content stays on **Cloudflare** (huge traffic, must be $0); the dynamic paid app lives on **Vercel** under `app.thedesignround.com` (low traffic, dynamic, Vercel DX/PPR fit, covered by revenue). Wiring:
- **Subdomain, not a path** (`app.` vs apex) — avoids a two-CDN-in-series mess.
- **Shared login** via the signed `tdr_session` cookie scoped to `.thedesignround.com` — one identity across both surfaces (custom auth already issues this; no Supabase Auth needed).
- **Shared backend** — both apps are clients of the same Supabase project (service-role from each backend). No syncing.
- Defer until the premium layer is real; scope the cookie to the parent domain now so the future seam is invisible. Shared UI/types in a shared package/monorepo to avoid drift.