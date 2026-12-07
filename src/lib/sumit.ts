// Sumit (formerly OfficeGuy) API client.
// Docs: https://app.sumit.co.il/help/developers/swagger/index.html
//
// Sumit doesn't publish a public sandbox — the `dev.api.sumit.co.il` host
// referenced in their older WooCommerce plugin is NXDOMAIN. For test
// payments use the live API with a small amount and a real card.

const PRODUCTION_BASE = "https://api.sumit.co.il";

function baseUrl(): string {
  return PRODUCTION_BASE;
}

function credentials() {
  const id = process.env.SUMIT_COMPANY_ID;
  const key = process.env.SUMIT_API_KEY;
  if (!id || !key) {
    throw new Error(
      "Sumit credentials missing — set SUMIT_COMPANY_ID and SUMIT_API_KEY"
    );
  }
  return { CompanyID: Number(id), APIKey: key };
}

// Sumit always wraps responses in this envelope. Status === 0 means success;
// anything else carries a user-facing message in UserErrorMessage.
interface SumitResponse<T> {
  Status: number | string;
  UserErrorMessage?: string;
  TechnicalErrorDetails?: string;
  Data: T | null;
}

function isSuccess(r: { Status: number | string }): boolean {
  // The swagger examples show "Success (0)" for enums but real responses
  // return the integer 0. Accept both to be safe.
  return r.Status === 0 || r.Status === "0" || r.Status === "Success (0)";
}

async function post<T>(path: string, body: unknown): Promise<SumitResponse<T>> {
  const url = `${baseUrl()}${path}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Language": "he-IL",
      "X-OG-Client": "vintage-store",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const raw = await res.text();
  console.log(`[sumit] POST ${path} ← ${res.status} ${res.statusText}`, raw);

  if (!res.ok) {
    throw new Error(`Sumit ${path} failed (${res.status}): ${raw}`);
  }

  try {
    return JSON.parse(raw) as SumitResponse<T>;
  } catch {
    throw new Error(`Sumit ${path} non-JSON body: ${raw.slice(0, 500)}`);
  }
}

// ---------- begin redirect ----------

export interface SumitCustomer {
  Name: string;
  Phone?: string;
  EmailAddress?: string;
  City?: string;
  Address?: string;
  ZipCode?: string;
  SearchMode?: number;
}

export interface SumitItem {
  Item: { Name: string; Description?: string };
  Quantity: number;
  UnitPrice: number; // shekels — flat price (we're עוסק פטור, no VAT)
  Currency?: "ILS";
  Description?: string;
}

export interface BeginRedirectArgs {
  customer: SumitCustomer;
  items: SumitItem[];
  redirectUrl: string;
  cancelRedirectUrl: string;
  ipnUrl: string;
  documentDescription: string;
  externalIdentifier: string;
  maximumPayments?: number;
  sendUpdateByEmailAddress?: string;
  language?: string;
}

export interface BeginRedirectData {
  RedirectURL: string;
}

/**
 * Create a Sumit hosted payment page. Returns the URL to redirect the
 * customer's browser to. After payment, Sumit redirects back to `redirectUrl`
 * with query params including `OG-PaymentID` — the server then verifies via
 * `getPayment()` before marking the order paid.
 */
export async function beginRedirect(
  args: BeginRedirectArgs
): Promise<BeginRedirectData> {
  // Sumit's Language field is an integer enum, not an ISO code. Passing
  // the string "he" returns: `Error converting value "he". Path 'Language'`.
  // Rather than guess the enum mapping, omit the field — Sumit defaults
  // to Hebrew for Israeli company accounts, which is what we want anyway.
  const body = {
    Credentials: credentials(),
    Customer: args.customer,
    Items: args.items,
    // עוסק פטור — our account has no VAT. `false` here tells Sumit the
    // UnitPrices are the whole amount, not a gross that needs VAT split
    // out of it. Combined with the company's עוסק פטור status in Sumit
    // admin, the issued document is a קבלה (receipt), not חשבונית מס.
    VATIncluded: false,
    DocumentDescription: args.documentDescription,
    ExternalIdentifier: args.externalIdentifier,
    RedirectURL: args.redirectUrl,
    CancelRedirectURL: args.cancelRedirectUrl,
    IPNURL: args.ipnUrl,
    MaximumPayments: args.maximumPayments ?? 1,
    SendUpdateByEmailAddress: args.sendUpdateByEmailAddress,
  };

  console.log(
    "[sumit] POST /billing/payments/beginredirect/ →",
    JSON.stringify({ ...body, Credentials: { CompanyID: body.Credentials.CompanyID, APIKey: "***" } }, null, 2)
  );

  const res = await post<BeginRedirectData>(
    "/billing/payments/beginredirect/",
    body
  );

  if (!isSuccess(res) || !res.Data?.RedirectURL) {
    throw new Error(
      `Sumit beginredirect rejected: ${res.UserErrorMessage || JSON.stringify(res)}`
    );
  }

  return res.Data;
}

// ---------- get payment ----------

export interface SumitPaymentDetails {
  Payment: {
    ID: number;
    ValidPayment: boolean;
    StatusDescription?: string;
    Amount: number; // shekels
    AuthNumber?: string;
    CustomerID?: number;
    PaymentMethod?: {
      CreditCard_LastDigits?: string;
      // Needed to issue a card refund via the CreditGuy gateway —
      // the token alone is rejected without the expiry (ResultCode
      // OG_06). Populated by /billing/payments/get/.
      CreditCard_Token?: string;
      CreditCard_ExpirationMonth?: number;
      CreditCard_ExpirationYear?: number;
    };
  };
  DocumentID?: number;
  CustomerID?: number;
}

/**
 * Fetch a payment by id. Used by the return handler and IPN webhook to verify
 * the payment server-side — we never trust `ValidPayment` from the browser
 * redirect since the customer could tamper with query params.
 */
export async function getPayment(
  paymentId: number | string
): Promise<SumitPaymentDetails> {
  const res = await post<SumitPaymentDetails>("/billing/payments/get/", {
    Credentials: credentials(),
    PaymentID: Number(paymentId),
  });

  if (!isSuccess(res) || !res.Data) {
    throw new Error(
      `Sumit getpayment failed: ${res.UserErrorMessage || JSON.stringify(res)}`
    );
  }

  return res.Data;
}

export function isSumitConfigured(): boolean {
  return !!process.env.SUMIT_COMPANY_ID && !!process.env.SUMIT_API_KEY;
}

// ---------- credit note (refund) ----------

/**
 * Sumit document type codes. Israeli accounting uses different document
 * types for different scenarios; for our store the relevant ones are
 * the original sale (issued by beginredirect, code varies) and the
 * credit note (חשבונית זיכוי) we issue when refunding.
 *
 * Sumit's doc type IDs aren't published cleanly — the canonical value
 * for credit-note across OfficeGuy/Sumit deployments is 4, but if your
 * account is configured differently (e.g. עוסק פטור variants) set
 * `SUMIT_CREDIT_NOTE_TYPE` in env to override.
 */
const DEFAULT_CREDIT_NOTE_TYPE = 4;

export interface CreditNoteItem {
  Item: { Name: string };
  Quantity: number;
  /** Shekels (positive). The credit-note format itself signals the
   *  reversal — items are listed as positive amounts. */
  UnitPrice: number;
  Currency?: "ILS";
}

export interface CreditNoteArgs {
  /** Original sale document id. Optional — when Sumit's getpayment
   *  doesn't expose it, we issue a standalone credit note instead of
   *  failing. Linking is nice-to-have, not required to refund the card. */
  originalDocumentId?: number | string | null;
  customerId?: number | null;
  customer: SumitCustomer;
  items: CreditNoteItem[];
  /** Total amount of the refund in shekels. Sent in the Payments array
   *  back to the same card the customer paid with — Sumit handles the
   *  actual card refund based on the original payment. */
  amountShekels: number;
  cardLast4?: string;
  description?: string;
  externalReference?: string;
  sendByEmail?: string;
}

export interface CreditNoteResponseData {
  DocumentID?: number;
  DocumentNumber?: number;
  DocumentURL?: string;
}

/**
 * Issue a credit note in Sumit. References the original sale document so
 * Sumit ties them together for tax reporting AND (when the original was
 * a card payment) initiates the actual refund to the customer's card.
 *
 * NOTE: until verified end-to-end with a real Sumit account, treat this
 * as best-effort — the request body matches the public schema but the
 * exact Type code and Payments shape for credit-card refunds may need
 * tweaking based on each merchant's Sumit configuration. The caller
 * should log the full response and reconcile with Sumit's dashboard.
 */
export async function createCreditNote(
  args: CreditNoteArgs
): Promise<CreditNoteResponseData> {
  const typeFromEnv = Number(process.env.SUMIT_CREDIT_NOTE_TYPE);
  const docType = Number.isInteger(typeFromEnv) && typeFromEnv > 0
    ? typeFromEnv
    : DEFAULT_CREDIT_NOTE_TYPE;

  // Only chain to the original document when we actually have an id —
  // sending OriginalDocumentID: NaN/null makes Sumit reject the request.
  const hasOriginal =
    args.originalDocumentId != null &&
    !Number.isNaN(Number(args.originalDocumentId));

  const body = {
    Credentials: credentials(),
    Details: {
      Type: docType,
      Customer: args.customerId
        ? { ID: args.customerId }
        : { ...args.customer, SearchMode: 0 },
      Description: args.description ?? "החזר ללקוח",
      ExternalReference: args.externalReference,
      SendByEmail: args.sendByEmail
        ? { EmailAddress: args.sendByEmail, Original: true, SendAsPaymentRequest: false }
        : undefined,
    },
    Items: args.items,
    Payments: [
      {
        Amount: args.amountShekels,
        Details_CreditCard: args.cardLast4
          ? { Last4Digits: args.cardLast4 }
          : null,
      },
    ],
    VATIncluded: false, // עוסק פטור — flat prices, see beginRedirect notes
    ...(hasOriginal
      ? { OriginalDocumentID: Number(args.originalDocumentId) }
      : {}),
  };

  console.log(
    "[sumit] POST /accounting/documents/create/ (credit note) →",
    JSON.stringify(
      { ...body, Credentials: { CompanyID: body.Credentials.CompanyID, APIKey: "***" } },
      null,
      2
    )
  );

  const res = await post<CreditNoteResponseData>(
    "/accounting/documents/create/",
    body
  );

  if (!isSuccess(res) || !res.Data) {
    throw new Error(
      `Sumit credit-note rejected: ${res.UserErrorMessage || JSON.stringify(res)}`
    );
  }

  return res.Data;
}

// ---------- card refund (CreditGuy gateway) ----------

export interface CardRefundResult {
  transactionId: number;
  authNumber?: string;
  cardPattern?: string;
}

interface GatewayTransactionData {
  Success?: boolean;
  ResultCode?: string | null;
  ResultDescription?: string | null;
  TransactionID?: number;
  AuthNumber?: string;
  CardPattern?: string;
}

/**
 * Issue a real refund back to the customer's card.
 *
 * עוסק־פטור accounts can't create credit-note documents via API, and
 * there's no /billing/payments/refund endpoint — the actual card
 * reversal is a clearing-level operation: a CreditGuy "Credit"
 * transaction (TransactionType=51) against the saved card token.
 * Verified end-to-end against the live gateway:
 *   - ParamJ=4 (Charge — actually process, not just validate)
 *   - TransactionType=51 (Credit / זיכוי)
 *   - Currency=0 (ILS)
 *   - CardToken + ExpirationMonth/Year are BOTH required (token alone
 *     → ResultCode OG_06 "תוקף כרטיס לא תקין")
 *
 * Supports partial amounts (any value ≤ original). Throws on a declined
 * or malformed transaction with the gateway's Hebrew reason so the
 * caller can surface it and NOT record the refund.
 */
export async function refundCardPayment(args: {
  paymentId: number | string;
  amountShekels: number;
}): Promise<CardRefundResult> {
  const details = await getPayment(args.paymentId);
  const pm = details.Payment.PaymentMethod;
  const token = pm?.CreditCard_Token;
  const expM = pm?.CreditCard_ExpirationMonth;
  const expY = pm?.CreditCard_ExpirationYear;

  if (!token || !expM || !expY) {
    throw new Error(
      `Sumit refund: payment ${args.paymentId} has no card token/expiry to credit (not a tokenized card payment?)`
    );
  }

  const body = {
    Credentials: credentials(),
    ParamJ: 4, // Charge — actually process the transaction
    CardToken: token,
    ExpirationMonth: expM,
    ExpirationYear: expY,
    Amount: args.amountShekels,
    TransactionType: 51, // Credit / refund
    Currency: 0, // ILS
  };

  console.log(
    "[sumit] POST /creditguy/gateway/transaction/ (refund) →",
    JSON.stringify(
      {
        ...body,
        Credentials: { CompanyID: body.Credentials.CompanyID, APIKey: "***" },
        CardToken: "***",
      },
      null,
      2
    )
  );

  const res = await post<GatewayTransactionData>(
    "/creditguy/gateway/transaction/",
    body
  );

  // Status=0 means the request was accepted; the clearing outcome is in
  // Data.Success. A declined credit (insufficient, expired, etc.) comes
  // back Success=false with a Hebrew ResultDescription.
  if (!isSuccess(res) || !res.Data) {
    throw new Error(
      `Sumit refund request rejected: ${res.UserErrorMessage || JSON.stringify(res)}`
    );
  }
  if (!res.Data.Success) {
    throw new Error(
      `Sumit refund declined: ${res.Data.ResultDescription || res.Data.ResultCode || "unknown"}`
    );
  }

  return {
    transactionId: res.Data.TransactionID ?? 0,
    authNumber: res.Data.AuthNumber,
    cardPattern: res.Data.CardPattern,
  };
}

interface SumitDocumentListItem {
  DocumentID?: number;
  DocumentNumber?: number;
  Type?: number;
  Description?: string;
}

/**
 * Find the original sale document's id for an order.
 *
 * Sumit's getpayment response carries NO document id, and beginredirect's
 * ExternalIdentifier never lands on the resulting document
 * (ExternalReference is always null). The one stable handle we have is
 * the document Description — checkout sets it to the exact string
 * `Vintage Store — הזמנה #<order_number>`. `documents/list` has no
 * server-side filter, so we page through (newest activity first) and
 * match on that description + Type=1 (the sale doc, not a Type-4 credit
 * note). Returns null if not found within the page cap → caller issues
 * a standalone credit note instead of failing.
 */
export async function findOriginalDocumentId(
  orderNumber: number
): Promise<number | null> {
  const needle = `Vintage Store — הזמנה #${orderNumber}`;
  let skip = 0;
  for (let page = 0; page < 25; page++) {
    const res = await post<{
      Documents?: SumitDocumentListItem[];
      HasNextPage?: boolean;
    }>("/accounting/documents/list/", {
      Credentials: credentials(),
      Skip: skip,
    });
    if (!isSuccess(res) || !res.Data) return null;
    const docs = res.Data.Documents ?? [];
    const match = docs.find(
      (d) => d.Type === 1 && d.Description === needle
    );
    if (match?.DocumentID) return match.DocumentID;
    if (!res.Data.HasNextPage || docs.length === 0) return null;
    skip += docs.length;
  }
  return null;
}
