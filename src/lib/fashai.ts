import "server-only";

/**
 * FashAI client for the model-image generation feature in the admin.
 *
 * Endpoint: https://api.fashn.ai/v1
 * Auth: Bearer header with FASHAI_API_KEY (already in .env.local).
 *
 * The store uses two FashAI features:
 *   - product-to-model — paste an uploaded garment onto a model we already
 *     own (random pick from fashn-ai/{shirts,pants}/final/). This is what
 *     the admin "generate model photo" button calls.
 *   - model-swap — only invoked from the standalone CLI script; not used
 *     at runtime, included here for completeness if/when we add it.
 *
 * Polling notes: jobs typically finish in 30–90s at quality/1k. We retry
 * every 4s up to a 5-minute ceiling. The route handler that calls this
 * sets `maxDuration` accordingly.
 */

const BASE_URL = "https://api.fashn.ai/v1";

// FashAI documented limits (https://docs.fashn.ai/api-overview):
//   /v1/run    — 50 req/60s, 6 concurrent generations
//   /v1/status — 50 req/10s
//   429 codes  — RateLimitExceeded, ConcurrencyLimitExceeded, OutOfCredits
//   No Retry-After header — must pick our own backoff.
//
// We retry 429s with exponential-with-jitter backoff. Concurrency
// errors get a shorter base because in-flight jobs typically finish
// in seconds; rate-limit errors get a longer base because the 60s
// window has to roll over. OutOfCredits is fatal — no point retrying.
const RETRY_MAX_ATTEMPTS = 5;
const RETRY_BACKOFF_CAP_MS = 30_000;

async function fetchWithRetry(
  url: string,
  init: RequestInit,
): Promise<Response> {
  for (let attempt = 0; attempt <= RETRY_MAX_ATTEMPTS; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429) return res;
    if (attempt === RETRY_MAX_ATTEMPTS) return res;

    let errorType: string | undefined;
    try {
      const data = await res.clone().json();
      errorType =
        typeof data?.error === "string" ? data.error : data?.error?.name;
    } catch {
      // body wasn't JSON — fall through with errorType undefined
    }
    if (errorType === "OutOfCredits") return res;

    const baseMs = errorType === "ConcurrencyLimitExceeded" ? 2_000 : 4_000;
    const wait = Math.min(
      RETRY_BACKOFF_CAP_MS,
      baseMs * Math.pow(1.6, attempt),
    ) + Math.random() * 500;
    await new Promise((r) => setTimeout(r, wait));
  }
  // unreachable — loop returns or throws
  return fetch(url, init);
}

interface RunResponse {
  id?: string;
  error?: string | { message?: string } | null;
}

interface StatusResponse {
  id: string;
  status: "starting" | "in_queue" | "processing" | "completed" | "failed";
  output?: string[] | null;
  error?: string | { message?: string } | null;
}

function apiKey(): string {
  const key = process.env.FASHAI_API_KEY;
  if (!key) throw new Error("FASHAI_API_KEY not set");
  return key;
}

async function submit(
  modelName: string,
  inputs: Record<string, unknown>,
): Promise<string> {
  const res = await fetchWithRetry(`${BASE_URL}/run`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model_name: modelName, inputs }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`FashAI POST /run ${res.status}: ${text.slice(0, 400)}`);
  }
  const data = JSON.parse(text) as RunResponse;
  if (!data.id) {
    throw new Error(`No id in submit response: ${text.slice(0, 400)}`);
  }
  return data.id;
}

async function poll(id: string, timeoutMs = 5 * 60 * 1000): Promise<string> {
  const start = Date.now();
  while (true) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`FashAI job ${id} timed out`);
    }
    await new Promise((r) => setTimeout(r, 4000));
    const res = await fetchWithRetry(`${BASE_URL}/status/${id}`, {
      headers: { Authorization: `Bearer ${apiKey()}` },
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`FashAI GET /status ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = (await res.json()) as StatusResponse;
    if (data.status === "completed") {
      const url = data.output?.[0];
      if (!url) throw new Error(`Completed but no output for ${id}`);
      return url;
    }
    if (data.status === "failed") {
      throw new Error(`FashAI job ${id} failed: ${JSON.stringify(data.error)}`);
    }
  }
}

export interface ProductToModelArgs {
  /** Uploaded garment as a data URI (data:image/...;base64,...) or public URL. */
  productImage: string;
  /** Existing model photo (also data URI or URL) we want the garment composited onto. */
  modelImage: string;
  /** Free-text guidance — see route.ts for the standard "preserve everything else" prompt. */
  prompt: string;
}

/**
 * product-to-model with both product_image and model_image set is the
 * try-on path: keep the model, replace the clothing. Locked to
 * balanced mode at 1k = 2 credits per image — middle tier, gives
 * cleaner fabric/fold detail than fast without paying for quality.
 */
export async function productToModel(args: ProductToModelArgs): Promise<string> {
  const id = await submit("product-to-model", {
    product_image: args.productImage,
    model_image: args.modelImage,
    prompt: args.prompt,
    resolution: "1k",
    generation_mode: "balanced",
    output_format: "jpeg",
  });
  return await poll(id);
}
