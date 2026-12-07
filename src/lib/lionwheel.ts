// LionWheel API client.
// Docs: https://github.com/lionwheel/api
//
// Auth is a `?key=` query param, not a header. Customer tokens start with
// `c_key_` and identify the store; the shipping company is resolved from
// the token on LionWheel's side.
//
// Sandbox: https://test.lionwheel.com
// Production: https://members.lionwheel.com

import "server-only";

const PRODUCTION_BASE = "https://members.lionwheel.com";

function baseUrl(): string {
  return process.env.LIONWHEEL_BASE_URL || PRODUCTION_BASE;
}

function apiKey(): string {
  const key = process.env.LIONWHEEL_API_KEY;
  if (!key) {
    throw new Error("LionWheel credentials missing — set LIONWHEEL_API_KEY");
  }
  return key;
}

export function isLionWheelConfigured(): boolean {
  return !!process.env.LIONWHEEL_API_KEY;
}

// LionWheel requires dd/mm/yyyy.
function formatPickupDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export interface LionWheelLineItem {
  name: string;
  quantity: number;
  price?: string;
  sku?: string;
}

export interface CreateTaskSource {
  recipientName?: string;
  phone?: string;
  email?: string;
  city?: string;
  street?: string;
  number?: string;
  apartment?: string;
  floor?: string;
  zipCode?: string;
  notes?: string;
}

export interface CreateTaskArgs {
  /** External order id — must be unique per shop. We use our order UUID. */
  originalOrderId: string;
  pickupAt?: Date; // defaults to today
  /** Pickup (source) address. When omitted, falls back to LIONWHEEL_PICKUP_*
   *  env vars; when those are also empty, LionWheel uses the account default. */
  source?: CreateTaskSource;
  destination: {
    city: string;
    street: string;
    number: string;
    apartment?: string;
    floor?: string;
    zipCode?: string;
    recipientName: string;
    phone: string;
    email?: string;
    notes?: string;
  };
  packagesQuantity?: number;
  lineItems?: LionWheelLineItem[];
  notes?: string;
}

export interface CreateTaskResponse {
  task_id: number;
  public_id: string;
  original_order_id: string;
  destination_region_str?: string;
  label?: string;
  barcode?: string;
  tracking_link: string;
}

export async function createTask(args: CreateTaskArgs): Promise<CreateTaskResponse> {
  const url = `${baseUrl()}/api/v1/tasks/create?key=${encodeURIComponent(apiKey())}`;

  const companyId = process.env.LIONWHEEL_COMPANY_ID;

  // Pickup (source) address. Priority order:
  //   1. `args.source` — explicit override (admin settings page)
  //   2. LIONWHEEL_PICKUP_* env vars — legacy fallback for local dev
  //   3. Empty strings — LionWheel uses the account default if any
  // Sending an explicit pickup avoids the "חשד לאי דיוק בכתובת מוצא"
  // warning that LionWheel shows when no source address is supplied AND
  // no default is set on the account.
  const s = args.source ?? {};
  const pick = (override: string | undefined, env: string | undefined) =>
    (override && override.trim()) || env || "";
  const source = {
    source_recipient_name: pick(s.recipientName, process.env.LIONWHEEL_PICKUP_NAME),
    source_phone: pick(s.phone, process.env.LIONWHEEL_PICKUP_PHONE),
    source_email: pick(s.email, process.env.LIONWHEEL_PICKUP_EMAIL),
    source_city: pick(s.city, process.env.LIONWHEEL_PICKUP_CITY),
    source_street: pick(s.street, process.env.LIONWHEEL_PICKUP_STREET),
    source_number: pick(s.number, process.env.LIONWHEEL_PICKUP_NUMBER),
    source_apartment: pick(s.apartment, process.env.LIONWHEEL_PICKUP_APARTMENT),
    source_floor: pick(s.floor, process.env.LIONWHEEL_PICKUP_FLOOR),
    source_zip_code: pick(s.zipCode, process.env.LIONWHEEL_PICKUP_ZIP),
    source_notes: pick(s.notes, process.env.LIONWHEEL_PICKUP_NOTES),
  };

  const body = {
    pickup_at: formatPickupDate(args.pickupAt ?? new Date()),
    original_order_id: args.originalOrderId,
    ...(companyId ? { company_id: companyId } : {}),
    notes: args.notes ?? "",
    ...source,
    destination_city: args.destination.city,
    destination_street: args.destination.street,
    destination_number: args.destination.number,
    destination_apartment: args.destination.apartment ?? "",
    destination_floor: args.destination.floor ?? "",
    destination_zip_code: args.destination.zipCode ?? "",
    destination_recipient_name: args.destination.recipientName,
    destination_phone: args.destination.phone,
    destination_email: args.destination.email ?? "",
    destination_notes: args.destination.notes ?? "",
    packages_quantity: args.packagesQuantity ?? 1,
    money_collect: 0,
    is_roundtrip: false,
    is_self_pickup: false,
    urgency: 0,
    line_items: args.lineItems ?? [],
  };

  return submitTask(url, body);
}

/**
 * Create a RETURN task — driver collects the item(s) from the customer
 * and brings them back to the store. Source and destination are the
 * reverse of the outbound shipment: source = customer's address,
 * destination = the store's pickup address.
 *
 * `original_order_id` must be globally unique on the LionWheel account,
 * and the outbound shipment already used the bare order UUID — so the
 * caller passes a distinct id (we use `<orderId>-return`).
 */
export async function createReturnTask(args: {
  returnExternalId: string;
  pickupAt?: Date;
  /** Customer's address — becomes the LionWheel source (pickup point). */
  from: CreateTaskSource & { recipientName: string; phone: string };
  /** Store's address — becomes the LionWheel destination. */
  to: {
    city: string;
    street: string;
    number: string;
    apartment?: string;
    floor?: string;
    zipCode?: string;
    recipientName: string;
    phone: string;
    email?: string;
    notes?: string;
  };
  notes?: string;
}): Promise<CreateTaskResponse> {
  const url = `${baseUrl()}/api/v1/tasks/create?key=${encodeURIComponent(apiKey())}`;
  const companyId = process.env.LIONWHEEL_COMPANY_ID;

  const body = {
    pickup_at: formatPickupDate(args.pickupAt ?? new Date()),
    original_order_id: args.returnExternalId,
    ...(companyId ? { company_id: companyId } : {}),
    notes: args.notes ?? "החזרה מהלקוח",
    // Source = the customer (no env fallback here — a return must collect
    // from the customer, never from the store default).
    source_recipient_name: args.from.recipientName,
    source_phone: args.from.phone,
    source_email: args.from.email ?? "",
    source_city: args.from.city ?? "",
    source_street: args.from.street ?? "",
    source_number: args.from.number ?? "",
    source_apartment: args.from.apartment ?? "",
    source_floor: args.from.floor ?? "",
    source_zip_code: args.from.zipCode ?? "",
    source_notes: args.from.notes ?? "",
    // Destination = the store.
    destination_city: args.to.city,
    destination_street: args.to.street,
    destination_number: args.to.number,
    destination_apartment: args.to.apartment ?? "",
    destination_floor: args.to.floor ?? "",
    destination_zip_code: args.to.zipCode ?? "",
    destination_recipient_name: args.to.recipientName,
    destination_phone: args.to.phone,
    destination_email: args.to.email ?? "",
    destination_notes: args.to.notes ?? "",
    packages_quantity: 1,
    money_collect: 0,
    is_roundtrip: false,
    is_self_pickup: false,
    urgency: 0,
    line_items: [],
  };

  return submitTask(url, body);
}

/**
 * Shared POST + error-handling for both outbound and return task
 * creation. Keeps the duplicate-id detection and HTML-error
 * summarization in one place.
 */
async function submitTask(
  url: string,
  body: Record<string, unknown>
): Promise<CreateTaskResponse> {
  const safeUrl = url.replace(/key=[^&]+/, "key=***");
  console.log(`[lionwheel] POST ${safeUrl} →`, JSON.stringify(body));

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const raw = await res.text();
  console.log(`[lionwheel] ← ${res.status} ${res.statusText}`, raw);

  if (!res.ok) {
    const summary = summarizeError(raw);
    // Detect the common "original_order_id already used" case — LionWheel
    // enforces uniqueness, so once a task exists for an order UUID we
    // can't recreate it. Bubble this up with a tagged error type so the
    // caller can offer a manual tracking-entry fallback.
    if (looksLikeDuplicate(summary)) {
      throw new LionWheelError(
        `קיים כבר משלוח ב-LionWheel עבור מזהה זה. בטל את המשלוח הקיים ב-LionWheel או הזן מספר מעקב ידנית.`,
        { kind: "duplicate", status: res.status }
      );
    }
    throw new LionWheelError(
      `LionWheel tasks/create failed (${res.status}): ${summary}`,
      { kind: "http", status: res.status }
    );
  }

  let parsed: CreateTaskResponse;
  try {
    parsed = JSON.parse(raw) as CreateTaskResponse;
  } catch {
    throw new LionWheelError(
      `LionWheel tasks/create non-JSON body: ${raw.slice(0, 500)}`,
      { kind: "parse" }
    );
  }

  if (!parsed.task_id || !parsed.tracking_link) {
    throw new LionWheelError(
      `LionWheel tasks/create missing task_id/tracking_link: ${raw.slice(0, 500)}`,
      { kind: "parse" }
    );
  }

  return parsed;
}

// ───────────── tasks/by_order_id (status polling) ─────────────

export interface LionWheelTaskInfo {
  task_id?: number;
  public_id?: string;
  original_order_id?: string;
  /** LionWheel returns status as either an integer code or a string slug
   *  depending on the endpoint. We surface both so callers can decide. */
  status?: number | string;
  status_label?: string;
  tracking_link?: string;
}

/**
 * Look up an existing task by the external order id we passed in when
 * creating it. Used by the delivery-status poll to find out whether a
 * shipped task is now delivered.
 *
 * Returns null when LionWheel doesn't recognize the order id (404),
 * throws on any other unexpected response.
 */
export async function getTaskByOrderId(
  originalOrderId: string
): Promise<LionWheelTaskInfo | null> {
  const url = `${baseUrl()}/api/v1/tasks/by_order_id/${encodeURIComponent(
    originalOrderId
  )}?key=${encodeURIComponent(apiKey())}`;

  const res = await fetch(url, { method: "GET", cache: "no-store" });
  const raw = await res.text();

  if (res.status === 404) return null;
  if (!res.ok) {
    throw new LionWheelError(
      `LionWheel by_order_id failed (${res.status}): ${summarizeError(raw)}`,
      { kind: "http", status: res.status }
    );
  }

  try {
    return JSON.parse(raw) as LionWheelTaskInfo;
  } catch {
    throw new LionWheelError(
      `LionWheel by_order_id non-JSON body: ${raw.slice(0, 500)}`,
      { kind: "parse" }
    );
  }
}

/**
 * LionWheel's status field can be a number (0-10) or a string slug.
 * Mirrors the webhook detector so polling and push paths stay in sync.
 */
export function looksDelivered(status: unknown): boolean {
  if (status == null) return false;
  if (typeof status === "number") {
    return status === 5 || status === 6;
  }
  if (typeof status === "string") {
    const s = status.toLowerCase();
    return (
      s.includes("delivered") ||
      s.includes("completed") ||
      s.includes("done") ||
      s.includes("נמסר")
    );
  }
  return false;
}

/**
 * Strip an HTML error page down to its title / first text line so the
 * admin-facing error message isn't 500 chars of markup. Falls back to a
 * truncated raw string when the body isn't HTML.
 */
function summarizeError(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("<")) return trimmed.slice(0, 500);
  const titleMatch = trimmed.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) return titleMatch[1].trim();
  // No <title> — strip tags and return the first meaningful line.
  const stripped = trimmed.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return stripped.slice(0, 300) || "Empty error body";
}

function looksLikeDuplicate(msg: string): boolean {
  const m = msg.toLowerCase();
  return (
    m.includes("already") ||
    m.includes("duplicate") ||
    m.includes("taken") ||
    m.includes("exists") ||
    m.includes("קיים")
  );
}

export interface LionWheelErrorInfo {
  kind: "duplicate" | "http" | "parse";
  status?: number;
}

export class LionWheelError extends Error {
  info: LionWheelErrorInfo;
  constructor(message: string, info: LionWheelErrorInfo) {
    super(message);
    this.name = "LionWheelError";
    this.info = info;
  }
}
