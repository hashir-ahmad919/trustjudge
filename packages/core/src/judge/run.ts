import { parseJudgeResponse } from "./parse";
import type { JudgeProvider, JudgeRequest } from "./provider";

export type JudgeOutcome =
  | {
      kind: "scored";
      score: number;
      reasoning: string;
      raw: string;
      durationMs: number;
    }
  | {
      kind: "inconclusive";
      reason: string;
      /** Set when the call timed out, so runJudge can retry it once. */
      timedOut?: true;
      raw?: string;
      durationMs: number;
    };

class JudgeTimeoutError extends Error {}

/**
 * Call the judge once. This function never throws: any timeout, provider
 * error or unparseable reply comes back as `kind: "inconclusive"` with a
 * human-readable reason. Deciding what an inconclusive result means for the
 * test is the caller's job (see resolveOutcome).
 */
export async function runJudge(
  provider: JudgeProvider,
  request: JudgeRequest,
  timeoutMs: number,
): Promise<JudgeOutcome> {
  const first = await runJudgeOnce(provider, request, timeoutMs);
  if (first.kind !== "inconclusive" || !first.timedOut) {
    return first;
  }
  // A timeout is usually a slow moment, like a server error, so try once more.
  // Only a second timeout counts as inconclusive. Total wait is at most twice
  // the timeout.
  const second = await runJudgeOnce(provider, request, timeoutMs);
  if (second.kind === "inconclusive" && second.timedOut) {
    return {
      ...second,
      reason: `judge timed out after ${timeoutMs} ms, and again on one retry`,
      durationMs: first.durationMs + second.durationMs,
    };
  }
  return { ...second, durationMs: first.durationMs + second.durationMs };
}

async function runJudgeOnce(
  provider: JudgeProvider,
  request: JudgeRequest,
  timeoutMs: number,
): Promise<JudgeOutcome> {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new JudgeTimeoutError());
    }, timeoutMs);
  });

  let raw: unknown;
  try {
    // Promise.resolve().then(...) also catches providers that throw synchronously.
    const call = Promise.resolve().then(() =>
      provider.complete(request, { signal: controller.signal }),
    );
    raw = await Promise.race([call, timeout]);
  } catch (error) {
    if (error instanceof JudgeTimeoutError) {
      return {
        kind: "inconclusive",
        reason: `judge timed out after ${timeoutMs} ms`,
        timedOut: true,
        durationMs: elapsed(),
      };
    }
    return {
      kind: "inconclusive",
      reason: `judge call failed: ${describeError(error)}`,
      durationMs: elapsed(),
    };
  } finally {
    clearTimeout(timer);
  }

  if (typeof raw !== "string") {
    return {
      kind: "inconclusive",
      reason: `judge provider returned ${typeof raw} instead of text`,
      durationMs: elapsed(),
    };
  }

  const parsed = parseJudgeResponse(raw);
  if (!parsed.ok) {
    return {
      kind: "inconclusive",
      reason: `judge reply could not be parsed: ${parsed.error}`,
      raw,
      durationMs: elapsed(),
    };
  }

  return {
    kind: "scored",
    score: parsed.score,
    reasoning: parsed.reasoning,
    raw,
    durationMs: elapsed(),
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  return String(error);
}
