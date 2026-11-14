import { TrustjudgeUsageError } from "../errors";
import { countChars } from "../prechecks/length";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { resolveOutcome, type Verdict } from "../verdict";
import { requireString } from "./args";

const MATCHER = "toBeWithinLengthOf";

// Absorbs floating point noise, e.g. 100 * 1.15 === 114.99999999999999 in JavaScript.
const EPSILON = 1e-9;

export interface LengthOptions {
  /** Output must be at least this many times the original length. */
  minRatio?: number;
  /** Output must be at most this many times the original length. */
  maxRatio?: number;
  /** Output must be at most this many characters. */
  maxChars?: number;
}

/**
 * Fully deterministic length check, no judge involved, so it is synchronous.
 * Lengths are counted in Unicode code points (see countChars).
 */
export function toBeWithinLengthOf(
  output: string,
  original: string,
  options: LengthOptions,
): Verdict {
  requireString(MATCHER, "output", output);
  requireString(MATCHER, "original", original);
  const { minRatio, maxRatio, maxChars } = validateOptions(options);

  const outputChars = countChars(output);
  const originalChars = countChars(original);
  const usesRatio = minRatio !== undefined || maxRatio !== undefined;
  if (usesRatio && originalChars === 0) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: the original text is empty, so minRatio/maxRatio cannot be applied. Use maxChars instead.`,
    );
  }

  const metrics: Record<string, number> = { outputChars, originalChars };
  if (originalChars > 0) {
    metrics.ratio = outputChars / originalChars;
  }
  const base = { matcher: MATCHER, output, original, metrics };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return {
      ...base,
      status: "fail",
      outcome: resolveOutcome("fail", "fail"),
      stage: "precheck",
      reason: notEmpty.reason,
    };
  }

  const problems: string[] = [];
  if (minRatio !== undefined) {
    const minAllowed = Math.ceil(originalChars * minRatio - EPSILON);
    if (outputChars < minAllowed) {
      problems.push(
        `output is ${outputChars} chars but minRatio ${minRatio} needs at least ${minAllowed} (original is ${originalChars} chars)`,
      );
    }
  }
  if (maxRatio !== undefined) {
    const maxAllowed = Math.floor(originalChars * maxRatio + EPSILON);
    if (outputChars > maxAllowed) {
      problems.push(
        `output is ${outputChars} chars but maxRatio ${maxRatio} allows at most ${maxAllowed} (original is ${originalChars} chars)`,
      );
    }
  }
  if (maxChars !== undefined && outputChars > maxChars) {
    problems.push(`output is ${outputChars} chars but maxChars is ${maxChars}`);
  }

  const passed = problems.length === 0;
  return {
    ...base,
    status: passed ? "pass" : "fail",
    outcome: resolveOutcome(passed ? "pass" : "fail", "fail"),
    stage: "deterministic",
    reason: passed
      ? `output is ${outputChars} chars, within the requested bounds`
      : problems.join("; "),
  };
}

function validateOptions(options: unknown): LengthOptions {
  if (typeof options !== "object" || options === null) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: pass at least one of { minRatio, maxRatio, maxChars }`,
    );
  }
  const { minRatio, maxRatio, maxChars } = options as LengthOptions;
  if (
    minRatio === undefined &&
    maxRatio === undefined &&
    maxChars === undefined
  ) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: pass at least one of { minRatio, maxRatio, maxChars }`,
    );
  }
  for (const [name, value] of Object.entries({
    minRatio,
    maxRatio,
    maxChars,
  })) {
    if (
      value !== undefined &&
      (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    ) {
      throw new TrustjudgeUsageError(
        `${MATCHER}: ${name} must be a non-negative number, got ${String(value)}`,
      );
    }
  }
  if (maxChars !== undefined && !Number.isInteger(maxChars)) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: maxChars must be a whole number, got ${maxChars}`,
    );
  }
  if (minRatio !== undefined && maxRatio !== undefined && minRatio > maxRatio) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: minRatio (${minRatio}) is larger than maxRatio (${maxRatio})`,
    );
  }
  return { minRatio, maxRatio, maxChars };
}
