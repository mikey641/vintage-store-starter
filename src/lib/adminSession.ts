import "server-only";
import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Admin session tokens.
 *
 * Instead of stuffing the raw ADMIN_SECRET into the `admin_session` cookie
 * (which would leak the server password to anyone who can read the cookie —
 * logs, browser devtools, malicious extensions, accidental screenshots), we
 * issue a signed, random, opaque token:
 *
 *   v1.<base64url(random 32 bytes)>.<base64url(hmac-sha256(random, ADMIN_SECRET))>
 *
 * - `v1` lets us rotate the format later without breaking existing cookies.
 * - The random half is unguessable (32 bytes of CSPRNG entropy).
 * - The HMAC binds the token to the server secret. An attacker who steals
 *   the cookie still can't forge a new one without ADMIN_SECRET.
 * - No server-side session store needed — verification is pure crypto.
 *
 * Caveats:
 * - The token is bearer-auth, so anyone who copies the cookie is "logged in"
 *   until logout/expiry. httpOnly + secure + sameSite=lax on the cookie is
 *   the mitigation.
 * - There's no server-side revocation list — logout just clears the
 *   cookie in the browser. If ADMIN_SECRET is rotated, all existing tokens
 *   are invalidated automatically because their HMAC won't verify.
 */

const TOKEN_VERSION = "v1";
const RANDOM_BYTES = 32;

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function b64urlDecode(s: string): Buffer | null {
  try {
    return Buffer.from(s, "base64url");
  } catch {
    return null;
  }
}

function getSecret(): string | null {
  const secret = process.env.ADMIN_SECRET;
  return secret && secret.length > 0 ? secret : null;
}

function sign(randomPart: Buffer, secret: string): Buffer {
  return createHmac("sha256", secret).update(randomPart).digest();
}

/**
 * Mint a fresh admin session token. Call this inside the login handler
 * after the password has been verified.
 */
export function issueAdminSession(): string {
  const secret = getSecret();
  if (!secret) {
    throw new Error("ADMIN_SECRET not set — cannot issue admin session");
  }
  const random = randomBytes(RANDOM_BYTES);
  const mac = sign(random, secret);
  return `${TOKEN_VERSION}.${b64url(random)}.${b64url(mac)}`;
}

/**
 * Verify an admin session token. Returns true iff:
 *   - the token has the expected `v1.<random>.<mac>` shape,
 *   - the HMAC recomputes to the same value under ADMIN_SECRET.
 *
 * Uses timing-safe comparison so attackers can't learn the HMAC byte-by-byte
 * via response latency.
 */
export function verifyAdminSession(token: string | undefined | null): boolean {
  if (!token) return false;
  const secret = getSecret();
  if (!secret) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, randomB64, macB64] = parts;
  if (version !== TOKEN_VERSION) return false;

  const random = b64urlDecode(randomB64);
  const providedMac = b64urlDecode(macB64);
  if (!random || !providedMac) return false;
  if (random.length !== RANDOM_BYTES) return false;

  const expectedMac = sign(random, secret);
  if (providedMac.length !== expectedMac.length) return false;

  return timingSafeEqual(providedMac, expectedMac);
}

/**
 * Name of the cookie we set on login. Centralized so the login, logout,
 * requireAdmin, and proxy code can't drift.
 */
export const ADMIN_COOKIE_NAME = "admin_session";

/**
 * Default cookie options for `cookieStore.set(...)`. Shared by login and
 * any future "refresh" flows to keep the security flags consistent.
 */
export const ADMIN_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 7, // 7 days
  path: "/",
};
