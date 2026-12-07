/**
 * Next 16 instrumentation hook. `register()` is called once per server
 * instance before any request is handled. We use it for boot-time env
 * validation so misconfigurations fail loud and fast instead of quietly
 * running insecurely.
 *
 * Anything added here should be strictly boot-time side effects — no
 * request context, no DB calls, no imports that pull in request-scoped
 * modules.
 */

/**
 * Minimum acceptable length for the admin master password.
 *
 * ADMIN_SECRET serves two roles:
 *   1. The literal password typed into the admin login form.
 *   2. The HMAC key that signs every admin session token (see
 *      `src/lib/adminSession.ts`).
 *
 * HMAC-SHA-256 is fine with any key length, so the floor is set by the
 * password role: 32 characters comfortably defeats online brute-force
 * even when combined with the login rate limit. Rotate by changing the
 * env var — all existing signed sessions invalidate automatically.
 *
 * Keep this in sync with any README/deployment docs.
 */
const MIN_ADMIN_SECRET_LENGTH = 32;

function validateAdminSecret(): void {
  const secret = process.env.ADMIN_SECRET;
  const isProd = process.env.NODE_ENV === "production";

  if (!secret) {
    const msg =
      "ADMIN_SECRET is not set. The admin panel cannot issue or verify session tokens without it.";
    if (isProd) throw new Error(msg);
    console.warn(`[instrumentation] ${msg} (dev — set it in .env.local)`);
    return;
  }

  if (secret.length < MIN_ADMIN_SECRET_LENGTH) {
    const msg = `ADMIN_SECRET is too short (${secret.length} chars). Minimum is ${MIN_ADMIN_SECRET_LENGTH} — use a password manager to generate a long random string.`;
    if (isProd) throw new Error(msg);
    console.warn(`[instrumentation] ${msg} (dev — tighten before deploying)`);
    return;
  }

  // A couple of common obviously-weak values. Not an exhaustive dictionary
  // check, just a tripwire for the "developer pasted a placeholder into
  // .env.production" failure mode.
  const lowered = secret.toLowerCase();
  const WEAK_PATTERNS = ["change-me", "changeme", "admin", "password", "secret"];
  if (WEAK_PATTERNS.some((p) => lowered.includes(p))) {
    const msg = `ADMIN_SECRET contains an obviously weak substring — replace it with a random password.`;
    if (isProd) throw new Error(msg);
    console.warn(`[instrumentation] ${msg}`);
  }
}

export function register(): void {
  validateAdminSecret();
}
