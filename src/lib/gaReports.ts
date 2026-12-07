import "server-only";
import { BetaAnalyticsDataClient } from "@google-analytics/data";

export interface GaSummary {
  range: { from: string; to: string };
  totals: {
    activeUsers: number;
    sessions: number;
    screenPageViews: number;
    conversions: number;
  };
  topPages: { path: string; views: number }[];
  topEvents: { name: string; count: number }[];
  ecommerce: {
    addToCart: number;
    beginCheckout: number;
    purchase: number;
    revenue: number;
    newsletterSignups: number;
  };
}

export interface GaKeyDiagnostics {
  length: number;
  startsWithPemHeader: boolean;
  endsWithPemFooter: boolean;
  hasRealNewlines: boolean;
  hasLiteralBackslashN: boolean;
  hasLiteralDoubleBackslashN: boolean;
  firstLine: string;
  lastLine: string;
}

export type GaResult =
  | { kind: "ok"; summary: GaSummary }
  | {
      kind: "missing";
      have: { propertyId: boolean; clientEmail: boolean; privateKey: boolean };
    }
  | { kind: "error"; message: string; diagnostics?: GaKeyDiagnostics };

// Normalize a PEM key pasted into a platform env-var UI. The env UI is
// a footgun — any stray wrapper character (balanced quotes, a stray
// leading quote from a half-edit, JSON escape sequences) turns a valid
// PEM into garbage and OpenSSL reports `DECODER routines::unsupported`.
// Rather than enumerate wrappers, find the PEM block explicitly and
// throw everything else away.
function normalizePrivateKey(raw: string): string {
  const unescaped = raw.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n");
  const beginIdx = unescaped.indexOf("-----BEGIN");
  const endMatch = unescaped.match(/-----END [A-Z ]+-----/);
  if (beginIdx === -1 || !endMatch || endMatch.index === undefined) {
    return unescaped.trim();
  }
  const endIdx = endMatch.index + endMatch[0].length;
  const block = unescaped.slice(beginIdx, endIdx);
  return block.endsWith("\n") ? block : `${block}\n`;
}

function diagnoseKey(raw: string): GaKeyDiagnostics {
  const normalized = normalizePrivateKey(raw);
  const firstNewline = normalized.indexOf("\n");
  const lastNewlineBeforeEnd = normalized.trimEnd().lastIndexOf("\n");
  return {
    length: normalized.length,
    startsWithPemHeader: normalized.startsWith("-----BEGIN"),
    endsWithPemFooter: normalized.trimEnd().endsWith("-----"),
    hasRealNewlines: normalized.includes("\n"),
    hasLiteralBackslashN: raw.includes("\\n"),
    hasLiteralDoubleBackslashN: raw.includes("\\\\n"),
    firstLine: firstNewline === -1 ? normalized.slice(0, 40) : normalized.slice(0, firstNewline),
    lastLine: lastNewlineBeforeEnd === -1
      ? normalized.slice(-40)
      : normalized.trimEnd().slice(lastNewlineBeforeEnd + 1),
  };
}

function getClient(): { client: BetaAnalyticsDataClient; propertyId: string } | null {
  const propertyId = process.env.GA4_PROPERTY_ID;
  const clientEmail = process.env.GA_SERVICE_ACCOUNT_CLIENT_EMAIL;
  const rawKey = process.env.GA_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!propertyId || !clientEmail || !rawKey) return null;
  const privateKey = normalizePrivateKey(rawKey);

  const client = new BetaAnalyticsDataClient({
    credentials: { client_email: clientEmail, private_key: privateKey },
  });
  return { client, propertyId };
}

export async function getGaSummary(days = 28): Promise<GaResult> {
  const have = {
    propertyId: !!process.env.GA4_PROPERTY_ID,
    clientEmail: !!process.env.GA_SERVICE_ACCOUNT_CLIENT_EMAIL,
    privateKey: !!process.env.GA_SERVICE_ACCOUNT_PRIVATE_KEY,
  };
  const ctx = getClient();
  if (!ctx) return { kind: "missing", have };
  const { client, propertyId } = ctx;
  const property = `properties/${propertyId}`;
  const dateRange = { startDate: `${days}daysAgo`, endDate: "today" };

  try {
    const [totalsRes, topPagesRes, topEventsRes, eventBreakdownRes] =
      await Promise.all([
        client.runReport({
          property,
          dateRanges: [dateRange],
          metrics: [
            { name: "activeUsers" },
            { name: "sessions" },
            { name: "screenPageViews" },
            { name: "conversions" },
          ],
        }),
        client.runReport({
          property,
          dateRanges: [dateRange],
          dimensions: [{ name: "pagePath" }],
          metrics: [{ name: "screenPageViews" }],
          orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
          limit: 10,
        }),
        client.runReport({
          property,
          dateRanges: [dateRange],
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }],
          orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
          limit: 15,
        }),
        client.runReport({
          property,
          dateRanges: [dateRange],
          dimensions: [{ name: "eventName" }],
          metrics: [
            { name: "eventCount" },
            { name: "totalRevenue" },
          ],
          dimensionFilter: {
            filter: {
              fieldName: "eventName",
              inListFilter: {
                values: [
                  "add_to_cart",
                  "begin_checkout",
                  "purchase",
                  "newsletter_signup",
                ],
              },
            },
          },
        }),
      ]);

    const totalsRow = totalsRes[0].rows?.[0]?.metricValues ?? [];
    const totals = {
      activeUsers: Number(totalsRow[0]?.value ?? 0),
      sessions: Number(totalsRow[1]?.value ?? 0),
      screenPageViews: Number(totalsRow[2]?.value ?? 0),
      conversions: Number(totalsRow[3]?.value ?? 0),
    };

    const topPages = (topPagesRes[0].rows ?? []).map((r) => ({
      path: r.dimensionValues?.[0]?.value ?? "",
      views: Number(r.metricValues?.[0]?.value ?? 0),
    }));

    const topEvents = (topEventsRes[0].rows ?? []).map((r) => ({
      name: r.dimensionValues?.[0]?.value ?? "",
      count: Number(r.metricValues?.[0]?.value ?? 0),
    }));

    const byEvent = new Map<string, { count: number; revenue: number }>();
    for (const r of eventBreakdownRes[0].rows ?? []) {
      const name = r.dimensionValues?.[0]?.value ?? "";
      byEvent.set(name, {
        count: Number(r.metricValues?.[0]?.value ?? 0),
        revenue: Number(r.metricValues?.[1]?.value ?? 0),
      });
    }

    const ecommerce = {
      addToCart: byEvent.get("add_to_cart")?.count ?? 0,
      beginCheckout: byEvent.get("begin_checkout")?.count ?? 0,
      purchase: byEvent.get("purchase")?.count ?? 0,
      revenue: byEvent.get("purchase")?.revenue ?? 0,
      newsletterSignups: byEvent.get("newsletter_signup")?.count ?? 0,
    };

    const today = new Date();
    const from = new Date(Date.now() - days * 86400000);
    return {
      kind: "ok",
      summary: {
        range: {
          from: from.toISOString().split("T")[0],
          to: today.toISOString().split("T")[0],
        },
        totals,
        topPages,
        topEvents,
        ecommerce,
      },
    };
  } catch (err) {
    console.error("[ga] getGaSummary failed", err);
    const message =
      err instanceof Error
        ? `${err.name}: ${err.message}`
        : typeof err === "string"
          ? err
          : JSON.stringify(err);
    const rawKey = process.env.GA_SERVICE_ACCOUNT_PRIVATE_KEY;
    const diagnostics = rawKey ? diagnoseKey(rawKey) : undefined;
    return { kind: "error", message, diagnostics };
  }
}
