import { TrustjudgeUsageError } from "../../errors";

/** The subset of `fetch` the providers use. Injectable so tests never touch the network. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface PostJsonOptions {
  /** Provider name, for error messages. */
  provider: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  fetch: FetchLike;
  /** How many times to retry a rate limit, server error or network failure. */
  maxRetries: number;
  /** First backoff delay; doubles each retry. */
  retryBaseMs: number;
}

// Rate limits, timeouts, conflicts and server errors (529 is Anthropic's "overloaded").
const RETRYABLE_STATUSES = new Set([408, 409, 429, 500, 502, 503, 504, 529]);
const MAX_BACKOFF_MS = 30_000;

/**
 * POST a JSON body and return the parsed JSON reply.
 *
 * Rate limits, server errors and network failures are retried with
 * exponential backoff (honouring Retry-After), so a busy API makes a judge
 * call slower rather than inconclusive. Anything else throws, and runJudge
 * turns the error into an inconclusive verdict. The caller's AbortSignal
 * (the judge timeout) stops retries too.
 */
export async function postJson(
  url: string,
  body: unknown,
  options: PostJsonOptions,
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await options.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...options.headers },
        body: JSON.stringify(body),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal.aborted || attempt >= options.maxRetries) {
        throw error;
      }
      await sleep(backoffMs(attempt, options.retryBaseMs), options.signal);
      continue;
    }

    if (response.ok) {
      const text = await response.text();
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new Error(
          `${options.provider} returned a response that is not JSON`,
        );
      }
    }

    const detail = (await response.text().catch(() => "")).trim().slice(0, 300);
    if (
      RETRYABLE_STATUSES.has(response.status) &&
      attempt < options.maxRetries
    ) {
      await sleep(
        retryAfterMs(response) ?? backoffMs(attempt, options.retryBaseMs),
        options.signal,
      );
      continue;
    }
    throw new Error(
      `${options.provider} returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`,
    );
  }
}

/** Read an API key from the options or an environment variable, or throw a clear usage error. */
export function requireApiKey(
  value: string | undefined,
  envName: string,
  provider: string,
): string {
  const key = value ?? process.env[envName];
  if (!key) {
    throw new TrustjudgeUsageError(
      `${provider}: no API key. Set the ${envName} environment variable (or, in code, pass { apiKey }).`,
    );
  }
  return key;
}

function backoffMs(attempt: number, baseMs: number): number {
  return Math.min(baseMs * 2 ** attempt, MAX_BACKOFF_MS);
}

function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (header === null || header.trim() === "") {
    return undefined; // (Number(null) is 0, which would mean "retry instantly")
  }
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0
    ? Math.min(seconds * 1000, MAX_BACKOFF_MS)
    : undefined;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("judge call aborted"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("judge call aborted"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
