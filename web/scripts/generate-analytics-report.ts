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
  brandedSplit?: {
    brandedClicks: number;
    brandedImpressions: number;
    nonBrandedClicks: number;
    nonBrandedImpressions: number;
  };
  queryPages: Array<{
    query: string;
    page: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  quickWins: Array<{
    type: "query" | "page";
    label: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
  }>;
  searchAppearance: Array<{
    appearance: string;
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
    engagementRate: number;
  }>;
  landingPages: Array<{
    landingPage: string;
    sourceMedium: string;
    sessions: number;
    activeUsers: number;
    engagementRate: number;
  }>;
  newVsReturning: Array<{
    segment: string;
    activeUsers: number;
    sessions: number;
    engagementRate: number;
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
  topClicks: Array<{
    label: string;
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
  cities: Array<{
    city: string;
    country: string;
    activeUsers: number;
    sessions: number;
  }>;
  dailyByCountry: Array<{
    date: string;
    countryId: string;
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
    landingPages: [],
    newVsReturning: [],
    sources: [],
    topEvents: [],
    topClicks: [],
    devices: [],
    countries: [],
    cities: [],
    dailyByCountry: [],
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

    const [
      totalsRes,
      dailyRes,
      pagesRes,
      landingRes,
      nvrRes,
      sourcesRes,
      eventsRes,
      devicesRes,
      countriesRes,
      citiesRes,
      dailyCountryRes,
      clicksRes,
    ] = await Promise.all([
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
          { name: "engagementRate" },
        ],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: 25,
      }),
      ga4RunReport(propertyId, token, {
        dateRanges: dateRange,
        dimensions: [{ name: "landingPage" }, { name: "sessionSourceMedium" }],
        metrics: [
          { name: "sessions" },
          { name: "activeUsers" },
          { name: "engagementRate" },
        ],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: 25,
      }),
      ga4RunReport(propertyId, token, {
        dateRanges: dateRange,
        dimensions: [{ name: "newVsReturning" }],
        metrics: [
          { name: "activeUsers" },
          { name: "sessions" },
          { name: "engagementRate" },
        ],
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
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
      ga4RunReport(propertyId, token, {
        dateRanges: dateRange,
        dimensions: [{ name: "city" }, { name: "country" }],
        metrics: [{ name: "activeUsers" }, { name: "sessions" }],
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
        limit: 25,
      }),
      ga4RunReport(propertyId, token, {
        dateRanges: dateRange,
        dimensions: [{ name: "date" }, { name: "countryId" }],
        metrics: [{ name: "activeUsers" }, { name: "sessions" }],
        orderBys: [{ dimension: { dimensionName: "date" } }],
        limit: 10000,
      }),
      // Best-effort: only succeeds once event_label is registered as an event-scoped custom dimension in GA4
      ga4RunReport(propertyId, token, {
        dateRanges: dateRange,
        dimensions: [{ name: "customEvent:event_label" }],
        metrics: [{ name: "eventCount" }, { name: "activeUsers" }],
        dimensionFilter: {
          filter: {
            fieldName: "eventName",
            stringFilter: { matchType: "EXACT", value: "ui_click" },
          },
        },
        orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
        limit: 25,
      }).catch(() => null),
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
          engagementRate: Number((num(r.metricValues[3]) * 100).toFixed(1)),
        };
      }),
      landingPages: (landingRes.rows || []).map((r: any) => ({
        landingPage: String(r.dimensionValues[0].value),
        sourceMedium: String(r.dimensionValues[1].value),
        sessions: num(r.metricValues[0]),
        activeUsers: num(r.metricValues[1]),
        engagementRate: Number((num(r.metricValues[2]) * 100).toFixed(1)),
      })),
      newVsReturning: (nvrRes.rows || []).map((r: any) => ({
        segment: String(r.dimensionValues[0].value || "(not set)"),
        activeUsers: num(r.metricValues[0]),
        sessions: num(r.metricValues[1]),
        engagementRate: Number((num(r.metricValues[2]) * 100).toFixed(1)),
      })),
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
      topClicks: (clicksRes?.rows || [])
        .map((r: any) => ({
          label: String(r.dimensionValues[0].value || ""),
          eventCount: num(r.metricValues[0]),
          activeUsers: num(r.metricValues[1]),
        }))
        .filter((c: any) => c.label && c.label !== "(not set)"),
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
      cities: (citiesRes.rows || [])
        .map((r: any) => ({
          city: String(r.dimensionValues[0].value),
          country: String(r.dimensionValues[1].value),
          activeUsers: num(r.metricValues[0]),
          sessions: num(r.metricValues[1]),
        }))
        .filter((c: any) => c.city && c.city !== "(not set)"),
      dailyByCountry: (dailyCountryRes.rows || [])
        .map((r: any) => {
          const d = String(r.dimensionValues[0].value);
          return {
            date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
            countryId: String(r.dimensionValues[1].value || "").toUpperCase(),
            activeUsers: num(r.metricValues[0]),
            sessions: num(r.metricValues[1]),
          };
        })
        .filter((r: any) => /^[A-Z]{2}$/.test(r.countryId)),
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
    queryPages: [],
    quickWins: [],
    searchAppearance: [],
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

    const [dailyRes, queriesRes, pagesRes, countriesRes, devicesRes, queryPagesRes, appearanceRes] =
      await Promise.all([
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["date"], rowLimit: 500, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["query"], rowLimit: 500, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["page"], rowLimit: 100, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["country"], rowLimit: 20, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["device"], rowLimit: 5, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["query", "page"], rowLimit: 100, dataState: "all" }),
        gscQuery(siteUrl, token, { startDate, endDate, dimensions: ["searchAppearance"], rowLimit: 20, dataState: "all" }).catch(() => null),
      ]);

    const fmtMetrics = (r: any) => ({
      clicks: Math.round(Number(r?.clicks || 0)),
      impressions: Math.round(Number(r?.impressions || 0)),
      ctrPct: Number((Number(r?.ctr || 0) * 100).toFixed(1)),
      position: Number(Number(r?.position || 0).toFixed(1)),
    });

    const BRANDED_RE = /\b(design\s*round|thedesignround|tdr|arch\s*(25|50|75|all|30|70|100)|maco\s*(0?30|0?60|all))\b/i;
    const allQueries = (queriesRes.rows || []).map((r: any) => ({
      query: String(r.keys?.[0] || ""),
      ...fmtMetrics(r),
    }));
    const brandedSplit = allQueries.reduce(
      (acc: { brandedClicks: number; brandedImpressions: number; nonBrandedClicks: number; nonBrandedImpressions: number }, q: any) => {
        if (BRANDED_RE.test(q.query)) {
          acc.brandedClicks += q.clicks;
          acc.brandedImpressions += q.impressions;
        } else {
          acc.nonBrandedClicks += q.clicks;
          acc.nonBrandedImpressions += q.impressions;
        }
        return acc;
      },
      { brandedClicks: 0, brandedImpressions: 0, nonBrandedClicks: 0, nonBrandedImpressions: 0 }
    );

    const allPages = (pagesRes.rows || []).map((r: any) => ({
      page: String(r.keys?.[0] || ""),
      ...fmtMetrics(r),
    }));

    const tRow = totalsRes.rows?.[0];
    const daily = (dailyRes.rows || [])
      .map((r: any) => ({ date: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => a.date.localeCompare(b.date));
    const topQueries = [...allQueries]
      .sort((a: any, b: any) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, 25);
    const topPages = [...allPages]
      .sort((a: any, b: any) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 25);
    const countries = (countriesRes.rows || [])
      .map((r: any) => ({ country: String(r.keys?.[0] || "").toUpperCase(), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 15);
    const devices = (devicesRes.rows || [])
      .map((r: any) => ({ device: String(r.keys?.[0] || ""), ...fmtMetrics(r) }))
      .sort((a: any, b: any) => b.clicks - a.clicks || b.impressions - a.impressions);
    const queryPages = (queryPagesRes.rows || [])
      .map((r: any) => ({
        query: String(r.keys?.[0] || ""),
        page: String(r.keys?.[1] || ""),
        ...fmtMetrics(r),
      }))
      .sort((a: any, b: any) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 25);
    const quickWins = [
      ...allQueries
        .filter((q: any) => !BRANDED_RE.test(q.query) && q.position >= 8 && q.position <= 25 && q.impressions >= 10)
        .map((q: any) => ({ type: "query" as const, label: q.query, clicks: q.clicks, impressions: q.impressions, ctrPct: q.ctrPct, position: q.position })),
      ...allPages
        .filter((p: any) => p.position >= 8 && p.position <= 45 && p.impressions >= 25)
        .map((p: any) => ({
          type: "page" as const,
          label: p.page.replace(/^https?:\/\/[^/]+/, "") || "/",
          clicks: p.clicks,
          impressions: p.impressions,
          ctrPct: p.ctrPct,
          position: p.position,
        })),
    ]
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 15);
    const searchAppearance = (appearanceRes?.rows || []).map((r: any) => ({
      appearance: String(r.keys?.[0] || ""),
      ...fmtMetrics(r),
    }));

    return {
      enabled: true,
      siteUrl,
      totals: fmtMetrics(tRow),
      daily,
      topQueries,
      topPages,
      countries,
      devices,
      brandedSplit,
      queryPages,
      quickWins,
      searchAppearance,
    };
  } catch (err) {
    console.warn("⚠️ GSC fetch skipped due to error:", (err as Error).message);
    return {
      ...empty,
      reason: `GSC fetch failed: ${(err as Error).message}`,
    };
  }
}

// ── Offline Playable World-Map Timeline (zero CDN deps) ──
const COUNTRY_COORDS: Record<string, [number, number, string]> = {
  IN: [21, 79, "India"], US: [39, -98, "United States"], GB: [54, -2, "United Kingdom"],
  CA: [56, -106, "Canada"], DE: [51, 10, "Germany"], FR: [46, 2, "France"],
  SG: [1.3, 103.8, "Singapore"], CN: [35, 104, "China"], HK: [22.3, 114.2, "Hong Kong"],
  JP: [36, 138, "Japan"], AU: [-25, 133, "Australia"], BR: [-14, -51, "Brazil"],
  NL: [52.1, 5.3, "Netherlands"], PL: [52, 19, "Poland"], ES: [40, -4, "Spain"],
  IT: [42, 12.5, "Italy"], SE: [62, 15, "Sweden"], NO: [60, 8.5, "Norway"],
  FI: [64, 26, "Finland"], DK: [56, 10, "Denmark"], CH: [47, 8, "Switzerland"],
  IE: [53.4, -8, "Ireland"], RU: [60, 95, "Russia"], UA: [49, 32, "Ukraine"],
  TR: [39, 35, "Turkey"], AE: [24, 54, "UAE"], IL: [31.5, 34.8, "Israel"],
  SA: [24, 45, "Saudi Arabia"], KR: [36, 128, "South Korea"], TW: [23.7, 121, "Taiwan"],
  VN: [16, 106, "Vietnam"], TH: [15, 101, "Thailand"], MY: [4.2, 102, "Malaysia"],
  ID: [-2, 118, "Indonesia"], PH: [12.9, 122, "Philippines"], PK: [30, 69, "Pakistan"],
  BD: [24, 90, "Bangladesh"], LK: [7.9, 80.7, "Sri Lanka"], NP: [28.4, 84.1, "Nepal"],
  NZ: [-41, 174, "New Zealand"], MX: [23, -102, "Mexico"], AR: [-34, -64, "Argentina"],
  CO: [4, -74, "Colombia"], CL: [-35, -71, "Chile"], PE: [-9, -75, "Peru"],
  ZA: [-29, 24, "South Africa"], NG: [9, 8, "Nigeria"], EG: [27, 30, "Egypt"],
  KE: [1, 38, "Kenya"], PT: [39.5, -8, "Portugal"], BE: [50.5, 4.5, "Belgium"],
  AT: [47.5, 14.5, "Austria"], CZ: [49.8, 15.5, "Czechia"], RO: [46, 25, "Romania"],
  HU: [47, 19.5, "Hungary"], GR: [39, 22, "Greece"], BG: [42.7, 25.5, "Bulgaria"],
  SK: [48.7, 19.7, "Slovakia"], HR: [45.1, 15.2, "Croatia"], RS: [44, 21, "Serbia"],
  QA: [25.3, 51.2, "Qatar"], KW: [29.3, 47.5, "Kuwait"], OM: [21.5, 57, "Oman"],
MA: [32, -6, "Morocco"], DZ: [28, 2, "Algeria"],
  GH: [8, -1, "Ghana"], ET: [9, 40, "Ethiopia"], TZ: [-6, 35, "Tanzania"],
  UZ: [41, 64, "Uzbekistan"], KZ: [48, 67, "Kazakhstan"], GE: [42, 43.5, "Georgia"],
  AM: [40, 45, "Armenia"], BY: [53.7, 28, "Belarus"], LT: [55.2, 24, "Lithuania"],
  LV: [56.9, 24.6, "Latvia"], EE: [58.6, 25, "Estonia"], IS: [65, -18, "Iceland"],
  EC: [-1.8, -78, "Ecuador"], UY: [-33, -56, "Uruguay"], CR: [10, -84, "Costa Rica"],
  PA: [8.5, -80, "Panama"], DO: [18.7, -70.2, "Dominican Rep."], PR: [18.2, -66.6, "Puerto Rico"],
  MM: [21, 96, "Myanmar"], KH: [12.6, 105, "Cambodia"], LB: [33.9, 35.8, "Lebanon"],
  JO: [31, 36, "Jordan"], IQ: [33, 44, "Iraq"], IR: [32, 53, "Iran"],
  SI: [46.1, 14.8, "Slovenia"], LU: [49.8, 6.1, "Luxembourg"], CY: [35.1, 33.4, "Cyprus"],
  MT: [35.9, 14.4, "Malta"], TN: [34, 9, "Tunisia"],
};

function renderWorldMapTimeline(
  dailyByCountry: Ga4Report["dailyByCountry"],
  allDates: string[]
): string {
  if (!dailyByCountry || dailyByCountry.length === 0) {
    return `<div class="card notice"><h3>World Map Timeline (Daily Active Users)</h3><p>No country-by-day GA4 data available yet.</p></div>`;
  }
  const datesSet = new Set(allDates);
  for (const r of dailyByCountry) datesSet.add(r.date);
  const dates = [...datesSet].sort();

  const coordsSubset: Record<string, [number, number, string]> = {};
  const byDate: Record<string, Array<[string, number, number]>> = {};
  for (const r of dailyByCountry) {
    const coord = COUNTRY_COORDS[r.countryId];
    if (!coord) continue;
    coordsSubset[r.countryId] = coord;
    (byDate[r.date] ||= []).push([r.countryId, r.activeUsers, r.sessions]);
  }

  const payloadJson = JSON.stringify({ dates, coords: coordsSubset, byDate }).replace(/</g, "\\u003c");

  // Simplified offline continent silhouettes (equirectangular 960x460: x=(lon+180)*960/360, y=(90-lat)*460/180)
  const continents = [
    // North America
    "40,95 95,55 190,48 275,70 295,105 268,142 232,162 215,186 240,210 225,222 195,205 162,176 112,145 55,120",
    // Greenland
    "318,32 395,22 422,42 392,82 342,92 315,65",
    // South America
    "255,212 315,218 352,258 340,308 308,358 292,415 275,402 272,330 245,270 240,235",
    // Europe
    "448,132 458,92 492,62 548,58 585,82 572,118 545,134 510,145 480,142",
    // UK / Ireland
    "456,88 470,84 472,102 456,104",
    // Africa
    "442,160 518,150 568,175 618,215 605,278 575,335 538,370 512,350 495,278 446,232 432,192",
    // Asia
    "562,68 680,48 825,62 872,96 845,142 790,175 765,212 720,222 695,235 660,198 618,195 588,162 560,122",
    // Japan
    "838,118 852,112 856,138 840,148",
    // Indonesia / SE Asia islands
    "732,232 768,236 785,250 742,248",
    "792,238 822,242 820,256 792,252",
    // Australia
    "782,292 845,278 886,312 878,358 828,372 780,342",
    // New Zealand
    "910,368 924,362 918,396 904,398",
  ]
    .map((pts) => `<polygon points="${pts}" fill="#172235" stroke="#2d3f5a" stroke-width="0.9" />`)
    .join("");

  return `<div class="card" id="world-map-card">
    <div class="chart-head">
      <h3>Interactive World Map Timeline (GA4 Daily Active Users)</h3>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <button type="button" id="map-play-btn" class="map-btn">▶ Play</button>
        <select id="map-speed" class="map-select" aria-label="Playback speed">
          <option value="260">1×</option>
          <option value="130">2×</option>
          <option value="65">4×</option>
        </select>
        <button type="button" id="map-mode-btn" class="map-btn map-btn-alt">Mode: Single Day</button>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:12px;margin:8px 0 12px;font-size:13px;">
      <strong id="map-date-label" style="min-width:96px;font-variant-numeric:tabular-nums;color:#38bdf8;">—</strong>
      <input type="range" id="map-slider" min="0" max="${Math.max(0, dates.length - 1)}" value="${Math.max(0, dates.length - 1)}" style="flex:1;accent-color:#f97316;cursor:pointer;" />
      <span id="map-day-stats" class="muted" style="min-width:155px;text-align:right;font-variant-numeric:tabular-nums;">—</span>
    </div>
    <div style="display:grid;grid-template-columns:1fr 220px;gap:14px;align-items:start;" class="map-layout">
      <div style="position:relative;background:#0b1220;border:1px solid #273244;border-radius:10px;overflow:hidden;">
        <svg id="world-map-svg" viewBox="0 0 960 460" style="width:100%;height:auto;display:block;" role="img" aria-label="World map user timeline">
          ${continents}
          <g id="map-bubbles"></g>
        </svg>
        <div id="map-tooltip" style="display:none;position:fixed;z-index:999;pointer-events:none;background:#0f172a;border:1px solid #334155;color:#f1f5f9;padding:6px 10px;border-radius:8px;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.4);"></div>
      </div>
      <div style="background:#0b1220;border:1px solid #273244;border-radius:10px;padding:12px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#94a3b8;margin-bottom:8px;">Top Countries</div>
        <div id="map-top-list" style="display:flex;flex-direction:column;gap:6px;font-size:12px;"></div>
      </div>
    </div>
    <script id="world-map-data" type="application/json">${payloadJson}</script>
    <script>
      (function () {
        var dataEl = document.getElementById("world-map-data");
        if (!dataEl) return;
        var DATA = JSON.parse(dataEl.textContent || "{}");
        var dates = DATA.dates || [];
        var coords = DATA.coords || {};
        var byDate = DATA.byDate || {};
        var bubblesG = document.getElementById("map-bubbles");
        var slider = document.getElementById("map-slider");
        var dateLabel = document.getElementById("map-date-label");
        var dayStats = document.getElementById("map-day-stats");
        var topList = document.getElementById("map-top-list");
        var playBtn = document.getElementById("map-play-btn");
        var speedSel = document.getElementById("map-speed");
        var modeBtn = document.getElementById("map-mode-btn");
        var tooltip = document.getElementById("map-tooltip");
        var SVG_NS = "http://www.w3.org/2000/svg";
        var cumulative = false;
        var timer = null;

        function project(lat, lon) {
          return [((lon + 180) * 960) / 360, ((90 - lat) * 460) / 180];
        }

        function getSnapshot(idx) {
          var map = {};
          var start = cumulative ? 0 : idx;
          for (var i = start; i <= idx; i++) {
            var rows = byDate[dates[i]] || [];
            for (var j = 0; j < rows.length; j++) {
              var code = rows[j][0];
              if (!map[code]) map[code] = [0, 0];
              map[code][0] += rows[j][1];
              map[code][1] += rows[j][2];
            }
          }
          return map;
        }

        function render(idx) {
          if (!dates.length) return;
          var snap = getSnapshot(idx);
          var entries = Object.keys(snap).map(function (c) {
            return { code: c, users: snap[c][0], sessions: snap[c][1], name: (coords[c] && coords[c][2]) || c };
          }).sort(function (a, b) { return b.users - a.users; });

          var totalUsers = 0, totalSessions = 0, maxUsers = 1;
          for (var i = 0; i < entries.length; i++) {
            totalUsers += entries[i].users;
            totalSessions += entries[i].sessions;
            if (entries[i].users > maxUsers) maxUsers = entries[i].users;
          }

          dateLabel.textContent = dates[idx] || "—";
          dayStats.textContent = totalUsers.toLocaleString() + " u · " + totalSessions.toLocaleString() + " sess";

          while (bubblesG.firstChild) bubblesG.removeChild(bubblesG.firstChild);
          for (var k = 0; k < entries.length; k++) {
            var e = entries[k];
            var coord = coords[e.code];
            if (!coord) continue;
            var pt = project(coord[0], coord[1]);
            var r = Math.max(3.5, Math.min(34, Math.sqrt(e.users / maxUsers) * 32));
            var circle = document.createElementNS(SVG_NS, "circle");
            circle.setAttribute("cx", pt[0].toFixed(1));
            circle.setAttribute("cy", pt[1].toFixed(1));
            circle.setAttribute("r", r.toFixed(1));
            circle.setAttribute("fill", k === 0 ? "rgba(249,115,22,0.72)" : "rgba(56,189,248,0.60)");
            circle.setAttribute("stroke", k === 0 ? "#fdba74" : "#bae6fd");
            circle.setAttribute("stroke-width", "1.1");
            circle.style.cursor = "pointer";
            (function (item) {
              circle.addEventListener("mousemove", function (ev) {
                tooltip.style.display = "block";
                tooltip.style.left = (ev.clientX + 12) + "px";
                tooltip.style.top = (ev.clientY - 12) + "px";
                tooltip.textContent = item.name + " · " + item.users.toLocaleString() + " users · " + item.sessions.toLocaleString() + " sess";
              });
              circle.addEventListener("mouseleave", function () { tooltip.style.display = "none"; });
            })(e);
            bubblesG.appendChild(circle);
          }

          while (topList.firstChild) topList.removeChild(topList.firstChild);
          if (entries.length === 0) {
            var emptyEl = document.createElement("div");
            emptyEl.className = "muted";
            emptyEl.textContent = "No activity on this day.";
            topList.appendChild(emptyEl);
          } else {
            entries.slice(0, 6).forEach(function (item) {
              var row = document.createElement("div");
              row.style.cssText = "display:flex;justify-content:space-between;gap:6px;";
              var nameSpan = document.createElement("span");
              nameSpan.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
              nameSpan.textContent = item.name;
              var valSpan = document.createElement("span");
              valSpan.style.cssText = "color:#38bdf8;font-variant-numeric:tabular-nums;";
              valSpan.textContent = item.users.toLocaleString();
              row.appendChild(nameSpan);
              row.appendChild(valSpan);
              topList.appendChild(row);
            });
          }
        }

        function stop() {
          if (timer) { clearInterval(timer); timer = null; }
          playBtn.textContent = "▶ Play";
        }

        playBtn.addEventListener("click", function () {
          if (timer) { stop(); return; }
          var cur = Number(slider.value);
          if (cur >= dates.length - 1) slider.value = "0";
          playBtn.textContent = "⏸ Pause";
          timer = setInterval(function () {
            var next = Number(slider.value) + 1;
            if (next >= dates.length) { stop(); return; }
            slider.value = String(next);
            render(next);
          }, Number(speedSel.value));
        });
        speedSel.addEventListener("change", function () {
          if (!timer) return;
          stop();
          playBtn.click();
        });
        modeBtn.addEventListener("click", function () {
          cumulative = !cumulative;
          modeBtn.textContent = cumulative ? "Mode: Cumulative" : "Mode: Single Day";
          render(Number(slider.value));
        });
        slider.addEventListener("input", function () { render(Number(slider.value)); });
        render(Number(slider.value));
      })();
    </script>
  </div>`;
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
          ...(gsc.brandedSplit
            ? [
                `| Branded clicks / imp | ${gsc.brandedSplit.brandedClicks} / ${gsc.brandedSplit.brandedImpressions} |`,
                `| Non-branded clicks / imp | ${gsc.brandedSplit.nonBrandedClicks} / ${gsc.brandedSplit.nonBrandedImpressions} |`,
              ]
            : []),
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
  .map-btn { background:#f97316; color:#fff; border:none; border-radius:8px; padding:6px 12px; font-size:12px; font-weight:600; cursor:pointer; }
  .map-btn-alt { background:#0f172a; color:#f1f5f9; border:1px solid #334155; }
  .map-select { background:#0f172a; color:#f1f5f9; border:1px solid #334155; border-radius:8px; padding:5px 8px; font-size:12px; }
  @media (max-width:760px) { .map-layout { grid-template-columns:1fr !important; } }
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
  ${ga4.enabled ? renderWorldMapTimeline(ga4.dailyByCountry, ga4.daily.map((d) => d.date)) : ""}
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
    <div class="card"><h3>Top Pages (Page Views)</h3><div class="table-wrap"><table><thead><tr><th>Path</th><th>Views</th><th>Users</th><th>Avg Eng.</th><th>Eng %</th></tr></thead><tbody>${ga4.topPages.map((p) => `<tr><td>${escapeHtml(p.path)}</td><td>${p.pageViews}</td><td>${p.activeUsers}</td><td>${p.avgEngagementSec}s</td><td>${p.engagementRate}%</td></tr>`).join("")}</tbody></table></div></div>
    <div class="card"><h3>Traffic Sources</h3>${renderHtmlBarRows(ga4.sources.map((s) => ({ label: s.sourceMedium, value: s.sessions, meta: `${s.activeUsers}u` })), "#38bdf8")}</div>
    <div class="card"><h3>Landing Page × Source (Top 25)</h3><div class="table-wrap"><table><thead><tr><th>Landing Page</th><th>Source / Medium</th><th>Sess.</th><th>Eng %</th></tr></thead><tbody>${ga4.landingPages.map((l) => `<tr><td>${escapeHtml(l.landingPage)}</td><td>${escapeHtml(l.sourceMedium)}</td><td>${l.sessions}</td><td>${l.engagementRate}%</td></tr>`).join("")}</tbody></table></div></div>
    <div class="card"><h3>New vs. Returning</h3>${renderHtmlBarRows(ga4.newVsReturning.map((n) => ({ label: n.segment, value: n.activeUsers, meta: `${n.engagementRate}% eng` })), "#2dd4bf")}</div>
    <div class="card"><h3>Top Events (incl. ui_click)</h3>${renderHtmlBarRows(ga4.topEvents.map((e) => ({ label: e.eventName, value: e.eventCount })), "#a78bfa")}</div>
    <div class="card"><h3>Top Clicked UI Labels</h3>${ga4.topClicks.length > 0 ? renderHtmlBarRows(ga4.topClicks.slice(0, 15).map((c) => ({ label: c.label, value: c.eventCount, meta: `${c.activeUsers}u` })), "#f472b6") : `<p class="muted" style="font-size:13px;margin:6px 0 0;">Register <code>event_label</code> as an event-scoped Custom Dimension in GA4 Admin to populate click labels.</p>`}</div>
    <div class="card"><h3>Top Countries</h3>${renderHtmlBarRows(ga4.countries.map((c) => ({ label: c.country, value: c.activeUsers })), "#22c55e")}</div>
    <div class="card"><h3>Top Cities (Bot vs. Tech Hubs)</h3><div class="table-wrap"><table><thead><tr><th>City</th><th>Country</th><th>Users</th><th>Sess.</th></tr></thead><tbody>${ga4.cities.map((c) => `<tr><td>${escapeHtml(c.city)}</td><td>${escapeHtml(c.country)}</td><td>${c.activeUsers}</td><td>${c.sessions}</td></tr>`).join("")}</tbody></table></div></div>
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
    <div class="card table-wrap"><h3>Branded vs. Non-Branded (Top 500 Queries)</h3>${gsc.brandedSplit ? renderHtmlBarRows([
      { label: "Branded (imp)", value: gsc.brandedSplit.brandedImpressions, meta: `${gsc.brandedSplit.brandedClicks}c` },
      { label: "Non-Branded (imp)", value: gsc.brandedSplit.nonBrandedImpressions, meta: `${gsc.brandedSplit.nonBrandedClicks}c` },
    ], "#a78bfa") : `<p class="muted" style="font-size:13px;">No split data.</p>`}</div>
    <div class="card table-wrap"><h3>Quick-Win Opportunities (Pos 8–45)</h3><table><thead><tr><th>Type</th><th>Query / Page</th><th>Imp.</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.quickWins.length > 0 ? gsc.quickWins.map((q) => `<tr><td><span class="pill">${q.type}</span></td><td>${escapeHtml(q.label)}</td><td>${q.impressions}</td><td>${q.ctrPct}%</td><td>${q.position}</td></tr>`).join("") : `<tr><td colspan="5" class="muted">None found in window.</td></tr>`}</tbody></table></div>
    <div class="card table-wrap"><h3>Top Queries</h3><table><thead><tr><th>Query</th><th>Clicks</th><th>Imp.</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.topQueries.map((q) => `<tr><td>${escapeHtml(q.query)}</td><td>${q.clicks}</td><td>${q.impressions}</td><td>${q.ctrPct}%</td><td>${q.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Top Pages (by Impressions)</h3><table><thead><tr><th>Page</th><th>Imp.</th><th>Clicks</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${gsc.topPages.map((p) => `<tr><td>${escapeHtml(p.page.replace(/^https?:\/\/[^/]+/, "") || "/")}</td><td>${p.impressions}</td><td>${p.clicks}</td><td>${p.ctrPct}%</td><td>${p.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Query × Page (Top 25)</h3><table><thead><tr><th>Query</th><th>Page</th><th>Imp.</th><th>Clicks</th><th>Pos</th></tr></thead><tbody>${gsc.queryPages.map((qp) => `<tr><td>${escapeHtml(qp.query)}</td><td>${escapeHtml(qp.page.replace(/^https?:\/\/[^/]+/, "") || "/")}</td><td>${qp.impressions}</td><td>${qp.clicks}</td><td>${qp.position}</td></tr>`).join("")}</tbody></table></div>
    <div class="card table-wrap"><h3>Search Appearance</h3>${gsc.searchAppearance.length > 0 ? `<table><thead><tr><th>Type</th><th>Clicks</th><th>Imp.</th><th>CTR</th></tr></thead><tbody>${gsc.searchAppearance.map((sa) => `<tr><td>${escapeHtml(sa.appearance)}</td><td>${sa.clicks}</td><td>${sa.impressions}</td><td>${sa.ctrPct}%</td></tr>`).join("")}</tbody></table>` : `<p class="muted" style="font-size:13px;margin:6px 0 0;">No rich-result search appearances yet.</p>`}</div>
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
