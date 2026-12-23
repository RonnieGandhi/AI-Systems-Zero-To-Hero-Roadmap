import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getAllCoreConcepts, getAllProblems } from "../lib/content";
import {
  getAllMachineCodingDesignPatterns,
  getAllMachineCodingProblems,
} from "../lib/machine-coding-content";
import {
  computeUserStatsFromProgress,
  getProgressTimestamp,
  getProgressTimeSpent,
  isProgressCompleted,
  MAX_XP_TIME_SECONDS,
} from "../lib/progress-utils";

const BOT_ID_PREFIX = "00000000-0000-4000-8000-";
const DAY_MS = 24 * 60 * 60 * 1000;

type CategoryKey =
  | "hld-progress"
  | "machine-coding-problems-progress"
  | "hld-core-progress"
  | "machine-coding-patterns-progress";

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  "hld-progress": "HLD",
  "machine-coding-problems-progress": "LLD",
  "hld-core-progress": "Core Concept",
  "machine-coding-patterns-progress": "Design Pattern",
};

interface DailyRow {
  date: string;
  signups: number;
  activeSolvers: number;
  hld: number;
  lld: number;
  core: number;
  patterns: number;
  totalCompletions: number;
  gaActiveUsers?: number;
  gaNewUsers?: number;
  gaSessions?: number;
  gaPageViews?: number;
  gaEngagementRate?: number;
  gaAvgSessionSec?: number;
  gscClicks?: number;
  gscImpressions?: number;
  gscCtrPct?: number;
  gscPosition?: number;
}

interface GscReport {
  enabled: boolean;
  siteUrl?: string;
  reason?: string;
  totals?: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  };
  daily: Array<{
    date: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  topQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  topPages: Array<{
    page: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  countries: Array<{
    country: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  devices: Array<{
    device: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
}

interface Ga4Report {
  enabled: boolean;
  reason?: string;
  daily: Array<{
    date: string;
    activeUsers: number;
    newUsers: number;
    sessions: number;
    pageViews: number;
    engagementRate: number;
    avgSessionSec: number;
  }>;
  topPages: Array<{
    path: string;
    pageViews: number;
    activeUsers: number;
    avgEngagementSec: number;
  }>;
  sources: Array<{
    sourceMedium: string;
    sessions: number;
    activeUsers: number;
  }>;
  topEvents: Array<{
    eventName: string;
    eventCount: number;
    activeUsers: number;
  }>;
  devices: Array<{
    device: string;
    sessions: number;
    activeUsers: number;
  }>;
  countries: Array<{
    country: string;
    activeUsers: number;
    sessions: number;
  }>;
  totals?: {
    activeUsers: number;
    newUsers: number;
    sessions: number;
    pageViews: number;
  };
}

function loadEnv(webDir: string): Record<string, string> {
  const env: Record<string, string> = { ...(process.env as Record<string, string>) };
  for (const envFile of [".env", ".env.local"]) {
    const envPath = path.join(webDir, envFile);
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (!(k in env) || !env[k]) env[k] = v;
    }
  }
  return env;
}

function parseDaysArg(): number {
  const idx = process.argv.findIndex((a) => a === "--days");
  const raw = idx !== -1 ? process.argv[idx + 1] : process.argv.find((a) => a.startsWith("--days="))?.split("=")[1];
  const parsed = raw ? Number.parseInt(raw, 10) : 90;
  return Number.isFinite(parsed) && parsed >= 7 && parsed <= 365 ? parsed : 90;
}

function toYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// ── Optional GA4 Data API client (pure Node crypto, zero extra packages) ──
function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function getGoogleAccessToken(
  sa: { client_email: string; private_key: string; token_uri?: string },
  scope: string
): Promise<string> {
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope,
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const sig = base64Url(signer.sign(sa.private_key));
  const assertion = `${unsigned}.${sig}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Google OAuth response missing access_token");
  return json.access_token;
}

async function getGa4AccessToken(sa: { client_email: string; private_key: string; token_uri?: string }): Promise<string> {
  return getGoogleAccessToken(sa, "https://www.googleapis.com/auth/analytics.readonly");
}

async function ga4RunReport(
  propertyId: string,
  accessToken: string,
  body: Record<string, unknown>
): Promise<any> {
  const res = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GA4 runReport failed: HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchGa4Report(env: Record<string, string>, days: number): Promise<Ga4Report> {
  const empty: Ga4Report = {
    enabled: false,
    daily: [],
    topPages: [],
    sources: [],
    topEvents: [],
    devices: [],
    countries: [],
  };

  const propertyId = env["GA4_PROPERTY_ID"];
  const rawSa = env["GA4_SERVICE_ACCOUNT_JSON"];
  if (!propertyId || !rawSa) {
    return {
      ...empty,
      reason:
        "GA4 secrets not configured. Add GA4_PROPERTY_ID and GA4_SERVICE_ACCOUNT_JSON (read-only Viewer on the GA4 property) to enable logged-out & full-site traffic analytics.",
    };
  }

  try {
    const sa = JSON.parse(rawSa);
    const token = await getGa4AccessToken(sa);
    const dateRange = [{ startDate: `${days}daysAgo`, endDate: "today" }];

    const [totalsRes, dailyRes, pagesRes, sourcesRes, eventsRes, devicesRes, countriesRes] =
      await Promise.all([
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          metrics: [
            { name: "activeUsers" },
            { name: "newUsers" },
            { name: "sessions" },
            { name: "screenPageViews" },
          ],
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "date" }],
          metrics: [
            { name: "activeUsers" },
            { name: "newUsers" },
            { name: "sessions" },
            { name: "screenPageViews" },
            { name: "engagementRate" },
            { name: "averageSessionDuration" },
          ],
          orderBys: [{ dimension: { dimensionName: "date" } }],
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "pagePath" }],
          metrics: [
            { name: "screenPageViews" },
            { name: "activeUsers" },
            { name: "userEngagementDuration" },
          ],
          orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
          limit: 25,
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "sessionSourceMedium" }],
          metrics: [{ name: "sessions" }, { name: "activeUsers" }],
          orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
          limit: 15,
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }, { name: "activeUsers" }],
          orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
          limit: 20,
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "deviceCategory" }],
          metrics: [{ name: "sessions" }, { name: "activeUsers" }],
          orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        }),
        ga4RunReport(propertyId, token, {
          dateRanges: dateRange,
          dimensions: [{ name: "country" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }],
          orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
          limit: 15,
        }),
      ]);

    const tRow = totalsRes.rows?.[0]?.metricValues || [];
    const num = (v: any) => Number(v?.value || 0);

    return {
      enabled: true,
      totals: {
        activeUsers: num(tRow[0]),
        newUsers: num(tRow[1]),
        sessions: num(tRow[2]),
        pageViews: num(tRow[3]),
      },
      daily: (dailyRes.rows || []).map((r: any) => {
        const d = String(r.dimensionValues[0].value);
        return {
          date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
          activeUsers: num(r.metricValues[0]),
          newUsers: num(r.metricValues[1]),
          sessions: num(r.metricValues[2]),
          pageViews: num(r.metricValues[3]),
          engagementRate: Number((num(r.metricValues[4]) * 100).toFixed(1)),
          avgSessionSec: Math.round(num(r.metricValues[5])),
        };
      }),
      topPages: (pagesRes.rows || []).map((r: any) => {
        const users = num(r.metricValues[1]);
        const eng = num(r.metricValues[2]);
        return {
          path: String(r.dimensionValues[0].value),
          pageViews: num(r.metricValues[0]),
          activeUsers: users,
          avgEngagementSec: users > 0 ? Math.round(eng / users) : 0,
        };
      }),
      sources: (sourcesRes.rows || []).map((r: any) => ({
        sourceMedium: String(r.dimensionValues[0].value),
        sessions: num(r.metricValues[0]),
        activeUsers: num(r.metricValues[1]),
      })),
      topEvents: (eventsRes.rows || []).map((r: any) => ({
        eventName: String(r.dimensionValues[0].value),
        eventCount: num(r.metricValues[0]),
        activeUsers: num(r.metricValues[1]),
      })),
      devices: (devicesRes.rows || []).map((r: any) => ({
        device: String(r.dimensionValues[0].value),
        sessions: num(r.metricValues[0]),
        activeUsers: num(r.metricValues[1]),
      })),
      countries: (countriesRes.rows || []).map((r: any) => ({
        country: String(r.dimensionValues[0].value),
        activeUsers: num(r.metricValues[0]),
        sessions: num(r.metricValues[1]),
      })),
    };
  } catch (err) {
    console.warn("⚠️ GA4 fetch skipped due to error:", (err as Error).message);
    return {
      ...empty,
      reason: `GA4 fetch failed: ${(err as Error).message}`,
    };
  }
}

// ── Optional Google Search Console API client (reuses GA4_SERVICE_ACCOUNT_JSON) ──
async function gscQuery(
  siteUrl: string,
  accessToken: string,
  body: Record<string, unknown>
): Promise<any> {
  const res = await fetch(
    `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GSC query failed (${siteUrl}): HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchGscReport(env: Record<string, string>, days: number): Promise<GscReport> {
  const empty: GscReport = {
    enabled: false,
    daily: [],
    topQueries: [],
    topPages: [],
    countries: [],
    devices: [],
  };

  const rawSa = env["GA4_SERVICE_ACCOUNT_JSON"];
  if (!rawSa) {
    return {
      ...empty,
      reason:
        "Service account secret (GA4_SERVICE_ACCOUNT_JSON) not configured. Add it (plus enable Search Console API and grant Restricted access in GSC) to include search queries, impressions, CTR, and positions.",
    };
  }

  try {
    const sa = JSON.parse(rawSa);
    const token = await getGoogleAccessToken(sa, "https://www.googleapis.com/auth/webmasters.readonly");
    // GSC data lags ~2 days behind today
    const endDate = toYmd(Date.now());
    const startDate = toYmd(Date.now() - (days - 1) * DAY_MS);

    const candidates = [
      ...(env["GSC_SITE_URL"] ? [env["GSC_SITE_URL"]] : []),
      "sc-domain:thedesignround.com",
      "https://thedesignround.com/",
    ].filter((v, idx, arr) => arr.indexOf(v) === idx);

    let siteUrl = "";
    let totalsRes: any = null;
    let lastErr: Error | null = null;
    for (const candidate of candidates) {
      try {
        totalsRes = await gscQuery(candidate, token, { startDate, endDate, dataState: "all" });
        siteUrl = candidate;
        break;
      } catch (e) {
        lastErr = e as Error;
      }
    }
    if (!siteUrl || !totalsRes) {
      throw lastErr || new Error("No accessible GSC property found.");
    }

    const [dailyRes, queriesRes, pagesRes, countriesRes, devicesRes] = await Promise.all([
      gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["date"], rowLimit: 500, dataState: "all" }),
      gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["query"], rowLimit: 50, dataState: "all" }),
      gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["page"], rowLimit: 50, dataState: "all" }),
      gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["country"], rowLimit: 20, dataState: "all" }),
      gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["device"], rowLimit: 5, dataState: "all" }),
    ]);

    const fmtMetrics = (r: any) => ({
      clicks: Math.round(Number(r?.clicks || 0)),
      impressions: Math.round(Number(r?.impressions || 0)),
      ctrPct: Number((Number(r?.ctr || 0) * 100).toFixed(1)),
      position: Number(Number(r?.position || 0).toFixed(1)),
    });

    const tRow = totalsRes.rows?.[0];
    const daily = (dailyRes.rows || [])
      .map((r: any) => ({ date: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => a.date.localeCompare(b.date));
    const topQueries = (queriesRes.rows || [])
      .map((r: any) => ({ query: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, 25);
    const topPages = (pagesRes.rows || [])
      .map((r: any) => ({ page: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 25);
    const countries = (countriesRes.rows || [])
      .map((r: any) => ({ country: String(r.keys?.[0] || "").toUpperCase(), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 15);
    const devices = (devicesRes.rows || [])
      .map((r: any) => ({ device: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.clicks - a.clicks || b.impressions - a.impressions);

    return {
      enabled: true,
      siteUrl,
      totals: fmtMetrics(tRow),
      daily,
      topQueries,
      topPages,
      countries,
      devices,
    };
  } catch (err) {
    console.warn("⚠️ GSC fetch skipped due to error:", (err as Error).message);
    return {
      ...empty,
      reason: `GSC fetch failed: ${(err as Error).message}`,
    };
  }
}

// ── Inline SVG chart builders (zero external CDN deps, works offline) ──
function renderSvgLineChart(
  title: string,
  labels: string[],
  series: Array<{ name: string; color: string; values: number[] }>
): string {
  const w = 960;
  const h = 230;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(1, ...series.flatMap((s) => s.values));
  const stepX = labels.length > 1 ? plotW / (labels.length - 1) : 0;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = Math.round(maxVal * frac);
    const y = padT + plotH - frac * plotH;
    return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#273244" stroke-dasharray="3 3" />
            <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#94a3b8">${val}</text>`;
  });

  const xLabelStride = Math.max(1, Math.ceil(labels.length / 8));
  const xTicks = labels
    .map((lbl, idx) => {
      if (idx % xLabelStride !== 0 && idx !== labels.length - 1) return "";
      const x = padL + idx * stepX;
      return `<text x="${x}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#94a3b8">${escapeHtml(lbl.slice(5))}</text>`;
    })
    .join("");

  const paths = series
    .map((s) => {
      const pts = s.values
        .map((v, idx) => `${(padL + idx * stepX).toFixed(1)},${(padT + plotH - (v / maxVal) * plotH).toFixed(1)}`)
        .join(" ");
      return `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="${pts}" />`;
    })
    .join("");

  const legend = series
    .map(
      (s) =>
        `<span class="legend-item"><span class="legend-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span>`
    )
    .join("");

  return `<div class="card">
    <div class="chart-head">
      <h3>${escapeHtml(title)}</h3>
      <div class="legend">${legend}</div>
    </div>
    <svg viewBox="0 0 ${w} ${h}" class="chart-svg" role="img" aria-label="${escapeHtml(title)}">
      ${yTicks.join("")}
      ${paths}
      ${xTicks}
    </svg>
  </div>`;
}

function renderHtmlBarRows(rows: Array<{ label: string; value: number; meta?: string }>, color = "#f97316"): string {
  if (rows.length === 0) {
    return `<p class="muted" style="font-size:13px;margin:6px 0 0;">No data yet.</p>`;
  }
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows
    .map((r) => {
      const pct = Math.max(2, Math.round((r.value / max) * 100));
      return `<div class="bar-row">
        <div class="bar-label">${escapeHtml(r.label)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
        <div class="bar-val">${r.value}${r.meta ? ` <span class="muted">${escapeHtml(r.meta)}</span>` : ""}</div>
      </div>`;
    })
    .join("");
}

async function main() {
  const webDir = path.join(__dirname, "..");
  const outDir = path.join(webDir, "..", "output", "analytics");
  fs.mkdirSync(outDir, { recursive: true });

  const days = parseDaysArg();
  const env = loadEnv(webDir);
  const supabaseUrl = env["SUPABASE_URL"];
  const supabaseKey = env["SUPABASE_SERVICE_ROLE_KEY"] || env["SUPABASE_ANON_KEY"];
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in env / web/.env");
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const now = Date.now();
  const startMs = new Date(toYmd(now - (days - 1) * DAY_MS) + "T00:00:00Z").getTime();

  // Build title/slug lookups for all 4 content types
  const lookups: Record<CategoryKey, Map<string, { title: string; slug: string; href: string }>> = {
    "hld-progress": new Map(),
    "machine-coding-problems-progress": new Map(),
    "hld-core-progress": new Map(),
    "machine-coding-patterns-progress": new Map(),
  };
  for (const p of getAllProblems()) {
    const e = { title: p.title, slug: p.slug, href: `/system-design/problems/${p.slug}` };
    lookups["hld-progress"].set(p.id, e);
    lookups["hld-progress"].set(p.slug, e);
  }
  for (const p of getAllMachineCodingProblems()) {
    const e = { title: p.title, slug: p.slug, href: `/machine-coding/problems/${p.slug}` };
    lookups["machine-coding-problems-progress"].set(p.id, e);
    lookups["machine-coding-problems-progress"].set(p.slug, e);
  }
  for (const c of getAllCoreConcepts()) {
    const e = { title: c.title, slug: c.slug, href: `/system-design/core-concepts/${c.slug}` };
    lookups["hld-core-progress"].set(c.id, e);
    lookups["hld-core-progress"].set(c.slug, e);
  }
  for (const p of getAllMachineCodingDesignPatterns()) {
    const e = { title: p.title, slug: p.slug, href: `/machine-coding/design-patterns/${p.slug}` };
    lookups["machine-coding-patterns-progress"].set(p.id, e);
    lookups["machine-coding-patterns-progress"].set(p.slug, e);
  }

  // 1. Fetch ALL real users (strictly exclude bots)
  const realUsers: any[] = [];
  let page = 0;
  while (true) {
    const { data, error } = await supabase
      .from("users")
      .select("id, name, username, progress, created_at")
      .not("id", "like", `${BOT_ID_PREFIX}%`)
      .range(page * 1000, (page + 1) * 1000 - 1);
    if (error) throw new Error(`Failed to fetch real users: ${error.message}`);
    if (!data || data.length === 0) break;
    realUsers.push(...data);
    if (data.length < 1000) break;
    page++;
  }

  // 2. Fetch real comments & feedbacks (no emails!)
  const { data: commentsRaw, error: commentsError } = await supabase
    .from("comments")
    .select("id, article_url, content, upvotes, created_at, user_id")
    .not("user_id", "like", `${BOT_ID_PREFIX}%`)
    .order("created_at", { ascending: false })
    .limit(100);
  if (commentsError) console.warn("⚠️ Failed to fetch real comments:", commentsError.message);
  const realComments = (commentsRaw || []).filter((c) => !String(c.user_id || "").startsWith(BOT_ID_PREFIX));

  const { data: feedbacksRaw, error: feedbacksError } = await supabase
    .from("feedbacks")
    .select("id, url, feedback, rating, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (feedbacksError) console.warn("⚠️ Failed to fetch feedbacks:", feedbacksError.message);
  const feedbacks = feedbacksRaw || [];

  // 3. Initialize daily buckets for [startMs .. today]
  const dailyMap = new Map<string, DailyRow>();
  const activeSolversByDay = new Map<string, Set<string>>();
  for (let i = 0; i < days; i++) {
    const d = toYmd(startMs + i * DAY_MS);
    dailyMap.set(d, {
      date: d,
      signups: 0,
      activeSolvers: 0,
      hld: 0,
      lld: 0,
      core: 0,
      patterns: 0,
      totalCompletions: 0,
    });
    activeSolversByDay.set(d, new Set());
  }

  const tierCounts: Record<string, number> = {};
  const variantCounts: Record<string, number> = {};
  const onboardingRounds: Record<string, number> = {};
  const onboardingTimelines: Record<string, number> = {};
  const contentCounts = new Map<string, { category: string; title: string; href: string; count: number; totalMin: number }>();
  const problemMinutes: number[] = [];
  const recentActivity: Array<{ username: string; category: string; title: string; href: string; date: string; minutes: number }> = [];

  const active7d = new Set<string>();
  const active30d = new Set<string>();
  let activatedUsers = 0;
  let totalHld = 0;
  let totalLld = 0;
  let totalCore = 0;
  let totalPatterns = 0;
  let totalReadingSec = 0;
  let cappedReadingSec = 0;
  let signups7d = 0;
  let signups30d = 0;

  const userNameById = new Map<string, string>();

  for (const u of realUsers) {
    userNameById.set(u.id, u.username || u.name || "user");
    const createdMs = u.created_at ? new Date(u.created_at).getTime() : 0;
    if (createdMs > 0) {
      const ymd = toYmd(createdMs);
      const row = dailyMap.get(ymd);
      if (row) row.signups++;
      if (now - createdMs < 7 * DAY_MS) signups7d++;
      if (now - createdMs < 30 * DAY_MS) signups30d++;
    }

    const raw = u.progress || {};
    const stats = computeUserStatsFromProgress(raw);
    tierCounts[stats.tier] = (tierCounts[stats.tier] || 0) + 1;
    if (stats.totalSolved > 0) activatedUsers++;

    totalHld += stats.sysDesignSolved;
    totalLld += stats.mcSolved;
    totalCore += stats.coreSolved;
    totalPatterns += stats.patternsSolved;

    // Onboarding survey choices (optional signal of what learners want)
    const onb = raw["tdr_study_onboarding_v1"];
    if (onb && typeof onb === "object") {
      if (onb.timeline) onboardingTimelines[String(onb.timeline)] = (onboardingTimelines[String(onb.timeline)] || 0) + 1;
      if (Array.isArray(onb.rounds)) {
        for (const r of onb.rounds) onboardingRounds[String(r)] = (onboardingRounds[String(r)] || 0) + 1;
      }
    }

    const seenHrefs = new Set<string>();
    const cats: CategoryKey[] = [
      "hld-progress",
      "machine-coding-problems-progress",
      "hld-core-progress",
      "machine-coding-patterns-progress",
    ];
    for (const cat of cats) {
      const map = raw[cat];
      if (!map || typeof map !== "object") continue;
      for (const [itemId, val] of Object.entries(map) as Array<[string, any]>) {
        if (!isProgressCompleted(val)) continue;
        const meta = lookups[cat].get(itemId);
        const key = meta ? meta.href : `${cat}:${itemId}`;
        if (seenHrefs.has(key)) continue;
        seenHrefs.add(key);

        const timeSec = getProgressTimeSpent(val);
        totalReadingSec += timeSec;
        cappedReadingSec += Math.min(timeSec, MAX_XP_TIME_SECONDS);
        if (timeSec > 0 && (cat === "hld-progress" || cat === "machine-coding-problems-progress")) {
          problemMinutes.push(Math.min(timeSec, MAX_XP_TIME_SECONDS) / 60);
        }

        if (val && typeof val === "object" && val.variant) {
          variantCounts[String(val.variant)] = (variantCounts[String(val.variant)] || 0) + 1;
        }

        const existing = contentCounts.get(key) || {
          category: CATEGORY_LABELS[cat],
          title: meta?.title || itemId,
          href: meta?.href || "",
          count: 0,
          totalMin: 0,
        };
        existing.count++;
        existing.totalMin += Math.round(Math.min(timeSec, MAX_XP_TIME_SECONDS) / 60);
        contentCounts.set(key, existing);

        const ts = getProgressTimestamp(val);
        if (ts && ts > 0) {
          if (now - ts < 7 * DAY_MS) active7d.add(u.id);
          if (now - ts < 30 * DAY_MS) active30d.add(u.id);
          const ymd = toYmd(ts);
          const dRow = dailyMap.get(ymd);
          if (dRow) {
            dRow.totalCompletions++;
            if (cat === "hld-progress") dRow.hld++;
            else if (cat === "machine-coding-problems-progress") dRow.lld++;
            else if (cat === "hld-core-progress") dRow.core++;
            else if (cat === "machine-coding-patterns-progress") dRow.patterns++;
            activeSolversByDay.get(ymd)?.add(u.id);
          }
          recentActivity.push({
            username: u.username || u.name || "user",
            category: CATEGORY_LABELS[cat],
            title: meta?.title || itemId,
            href: meta?.href || "",
            date: new Date(ts).toISOString().slice(0, 10),
            minutes: Math.round(timeSec / 60),
          });
        }
      }
    }
  }

  for (const [d, row] of dailyMap.entries()) {
    row.activeSolvers = activeSolversByDay.get(d)?.size || 0;
  }

  // 4. Optional GA4 report (covers logged-out + logged-in traffic)
  const ga4 = await fetchGa4Report(env, days);
  if (ga4.enabled) {
    for (const g of ga4.daily) {
      const row = dailyMap.get(g.date);
      if (row) {
        row.gaActiveUsers = g.activeUsers;
        row.gaNewUsers = g.newUsers;
        row.gaSessions = g.sessions;
        row.gaPageViews = g.pageViews;
        row.gaEngagementRate = g.engagementRate;
        row.gaAvgSessionSec = g.avgSessionSec;
      }
    }
  }

  // 5. Optional Google Search Console report (queries, impressions, CTR, positions)
  const gsc = await fetchGscReport(env, days);
  if (gsc.enabled) {
    for (const s of gsc.daily) {
      const row = dailyMap.get(s.date);
      if (row) {
        row.gscClicks = s.clicks;
        row.gscImpressions = s.impressions;
        row.gscCtrPct = s.ctrPct;
        row.gscPosition = s.position;
      }
    }
  }

  const dailyRows = [...dailyMap.values()];
  const topContent = [...contentCounts.values()].sort((a, b) => b.count - a.count || b.totalMin - a.totalMin);
  const topByCategory = (catLabel: string) => topContent.filter((c) => c.category === catLabel).slice(0, 15);
  recentActivity.sort((a, b) => b.date.localeCompare(a.date));

  const weeklyMap = new Map<string, { week: string; signups: number; completions: number; solvers: Set<string> }>();
  for (const r of dailyRows) {
    const dt = new Date(r.date + "T00:00:00Z");
    const monday = new Date(dt);
    monday.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    const wk = monday.toISOString().slice(0, 10);
    const w = weeklyMap.get(wk) || { week: wk, signups: 0, completions: 0, solvers: new Set<string>() };
    w.signups += r.signups;
    w.completions += r.totalCompletions;
    for (const uid of activeSolversByDay.get(r.date) || []) w.solvers.add(uid);
    weeklyMap.set(wk, w);
  }
  const weeklyRows = [...weeklyMap.values()].map((w) => ({
    week: w.week,
    signups: w.signups,
    wauSolvers: w.solvers.size,
    completions: w.completions,
  }));

  const monthlyMap = new Map<
    string,
    { month: string; daysCovered: number; signups: number; completions: number; hld: number; lld: number; core: number; patterns: number; solvers: Set<string> }
  >();
  for (const r of dailyRows) {
    const ym = r.date.slice(0, 7);
    const m = monthlyMap.get(ym) || {
      month: ym,
      daysCovered: 0,
      signups: 0,
      completions: 0,
      hld: 0,
      lld: 0,
      core: 0,
      patterns: 0,
      solvers: new Set<string>(),
    };
    m.daysCovered++;
    m.signups += r.signups;
    m.completions += r.totalCompletions;
    m.hld += r.hld;
    m.lld += r.lld;
    m.core += r.core;
    m.patterns += r.patterns;
    for (const uid of activeSolversByDay.get(r.date) || []) m.solvers.add(uid);
    monthlyMap.set(ym, m);
  }
  const monthlyRows = [...monthlyMap.values()].map((m) => ({
    month: m.month,
    daysCovered: m.daysCovered,
    signups: m.signups,
    mauSolvers: m.solvers.size,
    completions: m.completions,
    hld: m.hld,
    lld: m.lld,
    core: m.core,
    patterns: m.patterns,
  }));

  const kpis = {
    generatedAt: new Date().toISOString(),
    windowDays: days,
    totalRealUsers: realUsers.length,
    activatedUsers,
    activationRatePct: realUsers.length > 0 ? Number(((activatedUsers / realUsers.length) * 100).toFixed(1)) : 0,
    signups7d,
    signups30d,
    activeSolvers7d: active7d.size,
    activeSolvers30d: active30d.size,
    totalCompletions: totalHld + totalLld + totalCore + totalPatterns,
    hldCompletions: totalHld,
    lldCompletions: totalLld,
    coreCompletions: totalCore,
    patternCompletions: totalPatterns,
    totalHoursLoggedRaw: Number((totalReadingSec / 3600).toFixed(1)),
    totalHoursLoggedCapped: Number((cappedReadingSec / 3600).toFixed(1)),
    medianProblemMinutes: Number(median(problemMinutes).toFixed(1)),
    realCommentsCount: realComments.length,
    feedbacksCount: feedbacks.length,
    tierCounts,
    variantCounts,
    onboardingRounds,
    onboardingTimelines,
  };

  // ── Artifact 1: metrics.json ──
  const metricsPayload = {
    kpis,
    daily: dailyRows,
    weekly: weeklyRows,
    monthly: monthlyRows,
    topContent: {
      hld: topByCategory("HLD"),
      lld: topByCategory("LLD"),
      core: topByCategory("Core Concept"),
      patterns: topByCategory("Design Pattern"),
    },
    recentActivity: recentActivity.slice(0, 30),
    recentComments: realComments.slice(0, 20).map((c) => ({
      username: userNameById.get(c.user_id) || "user",
      articleUrl: c.article_url,
      upvotes: c.upvotes || 0,
      date: String(c.created_at || "").slice(0, 10),
      content: String(c.content || "").slice(0, 240),
    })),
    recentFeedback: feedbacks.slice(0, 20).map((f) => ({
      url: f.url,
      rating: f.rating,
      date: String(f.created_at || "").slice(0, 10),
      feedback: String(f.feedback || "").slice(0, 240),
    })),
    ga4,
    gsc,
  };
  fs.writeFileSync(path.join(outDir, "metrics.json"), JSON.stringify(metricsPayload, null, 2));

  // ── Artifact 2: daily-trends.csv ──
  const dailyHeaders = [
    "date",
    "signups",
    "active_solvers",
    "hld",
    "lld",
    "core_concepts",
    "design_patterns",
    "total_completions",
    "ga_active_users",
    "ga_new_users",
    "ga_sessions",
    "ga_page_views",
    "ga_engagement_rate_pct",
    "ga_avg_session_sec",
    "gsc_clicks",
    "gsc_impressions",
    "gsc_ctr_pct",
    "gsc_position",
  ];
  const dailyCsv = [
    dailyHeaders.join(","),
    ...dailyRows.map((r) =>
      [
        r.date,
        r.signups,
        r.activeSolvers,
        r.hld,
        r.lld,
        r.core,
        r.patterns,
        r.totalCompletions,
        r.gaActiveUsers ?? "",
        r.gaNewUsers ?? "",
        r.gaSessions ?? "",
        r.gaPageViews ?? "",
        r.gaEngagementRate ?? "",
        r.gaAvgSessionSec ?? "",
        r.gscClicks ?? "",
        r.gscImpressions ?? "",
        r.gscCtrPct ?? "",
        r.gscPosition ?? "",
      ]
        .map(csvCell)
        .join(",")
    ),
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "daily-trends.csv"), dailyCsv);

  // ── Artifact 3: top-content.csv ──
  const topCsv = [
    "category,title,href,real_completions,capped_minutes",
    ...topContent.map((c) => [c.category, c.title, c.href, c.count, c.totalMin].map(csvCell).join(",")),
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "top-content.csv"), topCsv);

  // ── Optional Artifact: gsc-queries.csv ──
  if (gsc.enabled && gsc.topQueries.length > 0) {
    const gscCsv = [
      "query,clicks,impressions,ctr_pct,position",
      ...gsc.topQueries.map((q) => [q.query, q.clicks, q.impressions, q.ctrPct, q.position].map(csvCell).join(",")),
    ].join("\n") + "\n";
    fs.writeFileSync(path.join(outDir, "gsc-queries.csv"), gscCsv);
  }

  // ── Artifact 4: summary.md (also appended to GITHUB_STEP_SUMMARY) ──
  const summaryLines = [
    `# Real-User Activity Report (${toYmd(now)})`,
    "",
    `> Bots strictly excluded (\`id NOT LIKE '${BOT_ID_PREFIX}%'\`). Window: last **${days} days**.`,
    "",
    "## Key Metrics (Logged-in Real Users)",
    "| Metric | Value |",
    "|---|---:|",
    `| Total real users | **${kpis.totalRealUsers}** |`,
    `| Activated (≥1 completion) | **${kpis.activatedUsers}** (${kpis.activationRatePct}%) |`,
    `| New signups (7d / 30d) | **${kpis.signups7d}** / ${kpis.signups30d} |`,
    `| Active solvers (7d / 30d) | **${kpis.activeSolvers7d}** / ${kpis.activeSolvers30d} |`,
    `| Completions (HLD / LLD / Core / Pat) | **${kpis.totalCompletions}** (${totalHld} / ${totalLld} / ${totalCore} / ${totalPatterns}) |`,
    `| Reading hours logged (raw / capped) | ${kpis.totalHoursLoggedRaw}h / ${kpis.totalHoursLoggedCapped}h |`,
    `| Median time per solved problem | ${kpis.medianProblemMinutes} min |`,
    `| Real comments / feedbacks (latest 100) | ${kpis.realCommentsCount} / ${kpis.feedbacksCount} |`,
    "",
    "## Google Analytics (All Visitors incl. Logged-out)",
    ga4.enabled && ga4.totals
      ? [
          `| Metric (last ${days}d) | Value |`,
          "|---|---:|",
          `| Active users | **${ga4.totals.activeUsers}** |`,
          `| New users | ${ga4.totals.newUsers} |`,
          `| Sessions | ${ga4.totals.sessions} |`,
          `| Page views | **${ga4.totals.pageViews}** |`,
        ].join("\n")
      : `_${ga4.reason}_`,
    "",
    "## Google Search Console (Organic Search)",
    gsc.enabled && gsc.totals
      ? [
          `| Metric (last ${days}d) | Value |`,
          "|---|---:|",
          `| Clicks | **${gsc.totals.clicks}** |`,
          `| Impressions | **${gsc.totals.impressions}** |`,
          `| Avg CTR | ${gsc.totals.ctrPct}% |`,
          `| Avg Position | ${gsc.totals.position} |`,
          "",
          ...(gsc.topQueries.length > 0
            ? [
                "### Top 10 Queries",
                "| Query | Clicks | Impressions | CTR | Position |",
                "|---|---:|---:|---:|---:|",
                ...gsc.topQueries
                  .slice(0, 10)
                  .map((q) => `| ${q.query} | ${q.clicks} | ${q.impressions} | ${q.ctrPct}% | ${q.position} |`),
              ]
            : []),
        ].join("\n")
      : `_${gsc.reason}_`,
    "",
    `## Monthly Trend (Last ${days} Days)`,
    "| Month | Days | Signups | Active Solvers | Completions | HLD / LLD / Core / Pat |",
    "|---|---:|---:|---:|---:|---:|",
    ...monthlyRows.map(
      (m) => `| ${m.month} | ${m.daysCovered} | ${m.signups} | ${m.mauSolvers} | ${m.completions} | ${m.hld} / ${m.lld} / ${m.core} / ${m.patterns} |`
    ),
    "",
    `## Weekly Trend (Last ${days} Days)`,
    "| Week Of | Signups | WAU Solvers | Completions |",
    "|---|---:|---:|---:|",
    ...weeklyRows.map((w) => `| ${w.week} | ${w.signups} | ${w.wauSolvers} | ${w.completions} |`),
    "",
    "## Top 5 HLD & LLD Problems (Real Users)",
    "| Type | Title | Completions |",
    "|---|---|---:|",
    ...topByCategory("HLD").slice(0, 5).map((c) => `| HLD | ${c.title} | ${c.count} |`),
    ...topByCategory("LLD").slice(0, 5).map((c) => `| LLD | ${c.title} | ${c.count} |`),
  ];
  const summaryMd = summaryLines.join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "summary.md"), summaryMd);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryMd);
  }

  // ── Artifact 5: Self-contained report.html with inline SVG charts ──
  const labels = dailyRows.map((r) => r.date);
  const signupsChart = renderSvgLineChart("Daily Real Signups & Active Solvers", labels, [
    { name: "Signups", color: "#38bdf8", values: dailyRows.map((r) => r.signups) },
    { name: "Active Solvers", color: "#f97316", values: dailyRows.map((r) => r.activeSolvers) },
  ]);
  const completionsChart = renderSvgLineChart("Daily Completions by Category (Real Users)", labels, [
    { name: "HLD", color: "#f97316", values: dailyRows.map((r) => r.hld) },
    { name: "LLD", color: "#22c55e", values: dailyRows.map((r) => r.lld) },
    { name: "Core Concepts", color: "#a78bfa", values: dailyRows.map((r) => r.core) },
    { name: "Design Patterns", color: "#eab308", values: dailyRows.map((r) => r.patterns) },
  ]);
  const gaChart = ga4.enabled
    ? renderSvgLineChart("GA4 Daily Traffic (Logged-out + Logged-in)", ga4.daily.map((g) => g.date), [
        { name: "Active Users", color: "#38bdf8", values: ga4.daily.map((g) => g.activeUsers) },
        { name: "Page Views", color: "#22c55e", values: ga4.daily.map((g) => g.pageViews) },
      ])
    : `<div class="card notice"><h3>Google Analytics (Non-logged-in + Full Site)</h3><p>${escapeHtml(ga4.reason)}</p></div>`;
  const gscChart = gsc.enabled
    ? `<div class="grid2">
        ${renderSvgLineChart("GSC Daily Impressions", gsc.daily.map((s) => s.date), [
          { name: "Impressions", color: "#a78bfa", values: gsc.daily.map((s) => s.impressions) },
        ])}
        ${renderSvgLineChart("GSC Daily Clicks", gsc.daily.map((s) => s.date), [
          { name: "Clicks", color: "#38bdf8", values: gsc.daily.map((s) => s.clicks) },
        ])}
      </div>`
    : `<div class="card notice"><h3>Google Search Console (Queries, Impressions, CTR, Position)</h3><p>${escapeHtml(gsc.reason)}</p></div>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>The Design Round — Real-User Analytics (${escapeHtml(toYmd(now))})</title>
<style>
  :root { --bg:#0f172a; --panel:#1e293b; --line:#334155; --fg:#f1f5f9; --muted:#94a3b8; --accent:#f97316; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--fg); line-height:1.5; }
  .wrap { max-width:1120px; margin:0 auto; padding:28px 20px 60px; }
  h1 { margin:0 0 6px; font-size:26px; }
  h2 { margin:28px 0 12px; font-size:18px; border-bottom:1px solid var(--line); padding-bottom:6px; }
  h3 { margin:0 0 10px; font-size:15px; }
  .sub { color:var(--muted); font-size:13px; margin-bottom:22px; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-bottom:20px; }
  .kpi { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:16px; }
  .kpi .lbl { font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
  .kpi .val { font-size:26px; font-weight:700; margin-top:4px; color:var(--fg); }
  .kpi .val.accent { color:var(--accent); }
  .kpi .meta { font-size:12px; color:var(--muted); margin-top:2px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:18px; margin-bottom:16px; }
  .notice { border-style:dashed; color:var(--muted); }
  .grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; }
  .chart-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; }
  .chart-svg { width:100%; height:auto; display:block; }
  .legend { display:flex; flex-wrap:wrap; gap:12px; font-size:12px; color:var(--muted); }
  .legend-item { display:inline-flex; align-items:center; gap:6px; }
  .legend-dot { width:10px; height:10px; border-radius:50%; display:inline-block; }
  .bar-row { display:grid; grid-template-columns:minmax(140px,1.4fr) 1fr 78px; gap:10px; align-items:center; margin:7px 0; font-size:13px; }
  .bar-label { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .bar-track { background:#0f172a; border-radius:6px; height:10px; overflow:hidden; }
  .bar-fill { height:100%; border-radius:6px; }
  .bar-val { text-align:right; font-variant-numeric:tabular-nums; font-size:12px; }
  .muted { color:var(--muted); }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { font-size:11px; text-transform:uppercase; color:var(--muted); letter-spacing:.05em; }
  .table-wrap { overflow-x:auto; }
  .pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; background:#0f172a; border:1px solid var(--line); color:var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <h1>The Design Round — Real-User Analytics</h1>
  <div class="sub">Generated ${escapeHtml(kpis.generatedAt)} · Window: last ${days} days · Bots strictly excluded (<code>id NOT LIKE '${escapeHtml(BOT_ID_PREFIX)}%'</code>)</div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">Real Users</div><div class="val accent">${kpis.totalRealUsers}</div><div class="meta">+${kpis.signups7d} (7d) · +${kpis.signups30d} (30d)</div></div>
    <div class="kpi"><div class="lbl">Activated (≥1 solved)</div><div class="val">${kpis.activatedUsers}</div><div class="meta">${kpis.activationRatePct}% of signups</div></div>
    <div class="kpi"><div class="lbl">Active Solvers</div><div class="val">${kpis.activeSolvers7d}</div><div class="meta">7d · ${kpis.activeSolvers30d} in 30d</div></div>
    <div class="kpi"><div class="lbl">Total Completions</div><div class="val">${kpis.totalCompletions}</div><div class="meta">${totalHld} HLD · ${totalLld} LLD · ${totalCore} C · ${totalPatterns} P</div></div>
    <div class="kpi"><div class="lbl">Reading Time (Capped)</div><div class="val">${kpis.totalHoursLoggedCapped}h</div><div class="meta">Raw ${kpis.totalHoursLoggedRaw}h · median ${kpis.medianProblemMinutes}m/prob</div></div>
    <div class="kpi"><div class="lbl">Comments / Feedback</div><div class="val">${kpis.realCommentsCount} / ${kpis.feedbacksCount}</div><div class="meta">Latest 100 queried</div></div>
  </div>

  <h2>Trends (Last ${days} Days)</h2>
  ${signupsChart}
  ${completionsChart}
  ${gaChart}
  ${gscChart}
  <div class="grid2">
    <div class="card table-wrap">
      <h3>Monthly Rollup</h3>
      <table>
        <thead><tr><th>Month</th><th>Days</th><th>Signups</th><th>Active Solvers</th><th>Completions</th><th>HLD / LLD / C / P</th></tr></thead>
        <tbody>${monthlyRows
          .map(
            (m) =>
              `<tr><td>${escapeHtml(m.month)}</td><td>${m.daysCovered}</td><td>${m.signups}</td><td>${m.mauSolvers}</td><td>${m.completions}</td><td>${m.hld} / ${m.lld} / ${m.core} / ${m.patterns}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
    <div class="card table-wrap">
      <h3>Weekly Rollup</h3>
      <table>
        <thead><tr><th>Week Of</th><th>Signups</th><th>WAU Solvers</th><th>Completions</th></tr></thead>
        <tbody>${weeklyRows
          .map(
            (w) =>
              `<tr><td>${escapeHtml(w.week)}</td><td>${w.signups}</td><td>${w.wauSolvers}</td><td>${w.completions}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </div>
  </div>

  <h2>Top Completed Content (Real Users)</h2>
  <div class="grid2">
    <div class="card"><h3>Top HLD Problems</h3>${renderHtmlBarRows(topByCategory("HLD").slice(0, 10).map((c) => ({ label: c.title, value: c.count })), "#f97316")}</div>
    <div class="card"><h3>Top LLD Problems</h3>${renderHtmlBarRows(topByCategory("LLD").slice(0, 10).map((c) => ({ label: c.title, value: c.count })), "#22c55e")}</div>
    <div class="card"><h3>Top Core Concepts</h3>${renderHtmlBarRows(topByCategory("Core Concept").slice(0, 10).map((c) => ({ label: c.title, value: c.count })), "#a78bfa")}</div>
    <div class="card"><h3>Top Design Patterns</h3>${renderHtmlBarRows(topByCategory("Design Pattern").slice(0, 10).map((c) => ({ label: c.title, value: c.count })), "#eab308")}</div>
  </div>

  <h2>User Segments &amp; Preferences</h2>
  <div class="grid2">
    <div class="card"><h3>Study Tiers (Real Users)</h3>${renderHtmlBarRows(Object.entries(tierCounts).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), "#38bdf8")}</div>
    <div class="card"><h3>Depth Mode Recorded on Solves</h3>${renderHtmlBarRows(Object.entries(variantCounts).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), "#f472b6")}</div>
    <div class="card"><h3>Onboarding: Target Rounds</h3>${renderHtmlBarRows(Object.entries(onboardingRounds).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), "#2dd4bf")}</div>
    <div class="card"><h3>Onboarding: Timelines</h3>${renderHtmlBarRows(Object.entries(onboardingTimelines).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })), "#fbbf24")}</div>
  </div>

  ${
    ga4.enabled
      ? `<h2>Google Analytics Breakdown (Last ${days} Days — incl. Logged-out)</h2>
  <div class="kpis">
    <div class="kpi"><div class="lbl">GA4 Active Users</div><div class="val accent">${ga4.totals?.activeUsers ?? 0}</div></div>
    <div class="kpi"><div class="lbl">GA4 New Users</div><div class="val">${ga4.totals?.newUsers ?? 0}</div></div>
    <div class="kpi"><div class="lbl">GA4 Sessions</div><div class="val">${ga4.totals?.sessions ?? 0}</div></div>
    <div class="kpi"><div class="lbl">GA4 Page Views</div><div class="val">${ga4.totals?.pageViews ?? 0}</div></div>
  </div>
  <div class="grid2">
    <div class="card"><h3>Top Pages (Page Views)</h3><div class="table-wrap"><table><thead><tr><th>Path</th><th>Views</th><th>Users</th><th>Avg Eng.</th></tr></thead><tbody>${ga4.topPages.map((p) => `<tr><td>${escapeHtml(p.path)}</td><td>${p.pageViews}</td><td>${p.activeUsers}</td><td>${p.avgEngagementSec}s</td></tr>`).join("")}</tbody></table></div></div>
    <div class="card"><h3>Traffic Sources</h3>${renderHtmlBarRows(ga4.sources.map((s) => ({ label: s.sourceMedium, value: s.sessions, meta: `${s.activeUsers}u` })), "#38bdf8")}</div>
    <div class="card"><h3>Top Events (incl. ui_click)</h3>${renderHtmlBarRows(ga4.topEvents.map((e) => ({ label: e.eventName, value: e.eventCount })), "#a78bfa")}</div>
    <div class="card"><h3>Top Countries</h3>${renderHtmlBarRows(ga4.countries.map((c) => ({ label: c.country, value: c.activeUsers })), "#22c55e")}</div>
  </div>`
      : ""
  }

  ${
    gsc.enabled
      ? `<h2>Google Search Console Breakdown (Last ${days} Days)</h2>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Search Clicks</div><div class="val accent">${gsc.totals?.clicks ?? 0}</div></div>
    <div class="kpi"><div class="lbl">Impressions</div><div class="val">${gsc.totals?.impressions ?? 0}</div></div>
    <div class="kpi"><div class="lbl">Average CTR</div><div class="val">${gsc.totals?.ctrPct ?? 0}%</div></div>
    <div class="kpi"><div class="lbl">Average Position</div><div class="val">${gsc.totals?.position ?? 0}</div></div>
  </div>
  <div class="grid2">
    <div class="card table-wrap"><h3>Top Queries</h3><table><thead><tr><th>Query</th><th>Clicks</th><th>Imp.</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.topQueries.map((q) => `<tr><td>${escapeHtml(q.query)}</td><td>${q.clicks}</td><td>${q.impressions}</td><td>${q.ctrPct}%</td><td>${q.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Top Pages (by Impressions)</h3><table><thead><tr><th>Page</th><th>Imp.</th><th>Clicks</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.topPages.map((p) => `<tr><td>${escapeHtml(p.page.replace(/^https?:\/\/[^/]+/, "") || "/")}</td><td>${p.impressions}</td><td>${p.clicks}</td><td>${p.ctrPct}%</td><td>${p.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Countries (by Impressions)</h3><table><thead><tr><th>Country</th><th>Imp.</th><th>Clicks</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.countries.map((c) => `<tr><td>${escapeHtml(c.country)}</td><td>${c.impressions}</td><td>${c.clicks}</td><td>${c.ctrPct}%</td><td>${c.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Devices</h3><table><thead><tr><th>Device</th><th>Clicks</th><th>Imp.</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.devices.map((d) => `<tr><td>${escapeHtml(d.device)}</td><td>${d.clicks}</td><td>${d.impressions}</td><td>${d.ctrPct}%</td><td>${d.position}</td></tr>`).join("")}</tbody></table></div>
  </div>`
      : ""
  }

  <h2>Recent Real Completions</h2>
  <div class="card table-wrap">
    <table>
      <thead><tr><th>Date</th><th>User</th><th>Type</th><th>Title</th><th>Minutes</th></tr></thead>
      <tbody>${recentActivity
        .slice(0, 25)
        .map(
          (a) =>
            `<tr><td>${escapeHtml(a.date)}</td><td>@${escapeHtml(a.username)}</td><td><span class="pill">${escapeHtml(a.category)}</span></td><td>${escapeHtml(a.title)}</td><td>${a.minutes}m</td></tr>`
        )
        .join("")}</tbody>
    </table>
  </div>

  <h2>Recent Real Comments &amp; Feedback</h2>
  <div class="grid2">
    <div class="card table-wrap">
      <h3>Comments (${realComments.length})</h3>
      <table><thead><tr><th>Date</th><th>User</th><th>Article</th><th>Comment</th></tr></thead><tbody>${metricsPayload.recentComments
        .slice(0, 10)
        .map(
          (c) =>
            `<tr><td>${escapeHtml(c.date)}</td><td>@${escapeHtml(c.username)}</td><td>${escapeHtml(c.articleUrl)}</td><td>${escapeHtml(c.content)}</td></tr>`
        )
        .join("")}</tbody></table>
    </div>
    <div class="card table-wrap">
      <h3>Feedback (${feedbacks.length})</h3>
      <table><thead><tr><th>Date</th><th>Rating</th><th>Page</th><th>Feedback</th></tr></thead><tbody>${metricsPayload.recentFeedback
        .slice(0, 10)
        .map(
          (f) =>
            `<tr><td>${escapeHtml(f.date)}</td><td>${f.rating ?? "—"}</td><td>${escapeHtml(f.url)}</td><td>${escapeHtml(f.feedback)}</td></tr>`
        )
        .join("")}</tbody></table>
    </div>
  </div>
</div>
</body>
</html>`;
  fs.writeFileSync(path.join(outDir, "report.html"), html);

  console.log(`\n✅ Analytics report generated in ${outDir}:`);
  console.log(`   - report.html      (interactive offline dashboard)`);
  console.log(`   - summary.md       (written to GitHub Step Summary when in CI)`);
  console.log(`   - metrics.json     (structured snapshot)`);
  console.log(`   - daily-trends.csv (daily time series for Sheets/Excel)`);
  console.log(`   - top-content.csv  (ranked content completions)`);
  console.log(`   - GA4 enabled:     ${ga4.enabled}${ga4.reason ? ` (${ga4.reason})` : ""}`);
  console.log(`   - GSC enabled:     ${gsc.enabled}${gsc.siteUrl ? ` (${gsc.siteUrl})` : gsc.reason ? ` (${gsc.reason})` : ""}`);
  if (gsc.enabled && gsc.topQueries.length > 0) {
    console.log(`   - gsc-queries.csv  (top Google Search Console queries)`);
  }
}

main().catch((err) => {
  console.error("❌ Failed to generate analytics report:", err);
  process.exit(1);
});
