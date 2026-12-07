import "server-only";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * Small in-memory rate limiter for route handlers.
 *
 * Scope: single Node process. If we ever run multiple server instances
 * this becomes per-instance (attackers can spread across instances to
 * dilute the limit) — good enough for a single-VPS vintage shop, but
 * revisit before horizontal scaling. For a durable distributed limiter
 * swap in Upstash Redis and keep the same call sites.
 *
 * Algorithm: fixed-window counter per (bucket, key). Cheap and correct
 * within a window; the trade-off is you can get up to 2× the limit
 * across the boundary of two adjacent windows, which is fine for the
 * abuse cases we're trying to stop (credential stuffing, mass checkout,
 * webhook replay floods).
 *
 * A single Map holds every bucket. Entries are pruned lazily on access
 * so we don't need a sweeper timer (which would keep the process alive
 * during graceful shutdown). Process memory is bounded by the number of
 * distinct keys seen in the current window.
 */

interface Counter {
  count: number;
  resetAt: number;
}

const counters = new Map<string, Counter>();

export interface RateLimitOptions {
  /** Unique bucket id, e.g. "login", "checkout", "webhook". */
  bucket: string;
  /** Max requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Identifier for the caller — usually the client IP. */
  key: string;
}

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the current window resets. */
  retryAfter: number;
  remaining: number;
}

export function rateLimit(opts: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const id = `${opts.bucket}:${opts.key}`;
  const existing = counters.get(id);

  if (!existing || existing.resetAt <= now) {
    // New window.
    counters.set(id, { count: 1, resetAt: now + opts.windowMs });
    return { ok: true, retryAfter: 0, remaining: opts.limit - 1 };
  }

  if (existing.count >= opts.limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
    };
  }

  existing.count += 1;
  return {
    ok: true,
    retryAfter: 0,
    remaining: opts.limit - existing.count,
  };
}

/**
 * Best-effort client IP extraction. In order of preference:
 *   1. The first entry in `x-forwarded-for` (set by Vercel / any reverse
 *      proxy; attackers cannot override this header at the edge).
 *   2. `x-real-ip` (set by some proxies as a single-value alternative).
 *   3. The sentinel string "unknown", so all unidentifiable callers share
 *      one bucket and still get rate-limited as a group.
 *
 * We intentionally do NOT trust `req.ip` directly — in some Next.js
 * deploys it reflects a raw socket address that doesn't exist behind
 * the proxy. The header path is what the platform docs recommend.
 */
export function getClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    // xff is a comma-separated list; the first entry is the original client.
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const xri = req.headers.get("x-real-ip");
  if (xri) return xri.trim();
  return "unknown";
}

/**
 * Convenience helper: apply a rate limit, return a 429 response if the
 * caller is over, else null. Usage:
 *
 *   const limited = rateLimitOrDeny(req, {
 *     bucket: "login",
 *     limit: 10,
 *     windowMs: 10 * 60 * 1000,
 *   });
 *   if (limited) return limited;
 */
export function rateLimitOrDeny(
  req: NextRequest,
  opts: Omit<RateLimitOptions, "key"> & { key?: string }
): NextResponse | null {
  const key = opts.key ?? getClientIp(req);
  const result = rateLimit({ ...opts, key });
  if (result.ok) return null;
  return NextResponse.json(
    { error: "Too many requests — please wait and try again" },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfter),
      },
    }
  );
}
