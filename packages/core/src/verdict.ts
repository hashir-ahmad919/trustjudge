import type { CalibrationVerdict } from "./calibration/rules";
import { TrustjudgeUsageError } from "./errors";
import type { JudgeRequest } from "./judge/provider";
import type { ModelSettings } from "./judge/settings";

/** What the check concluded about the output. */
export type VerdictStatus = "pass" | "fail" | "inconclusive";

/** What should happen to the test. Note there is no "inconclusive" here. */
export type Outcome = "pass" | "fail" | "skip";

/** What to do when the judge cannot give a usable answer. */
export type OnInconclusive = "fail" | "skip";

/** Which step decided the verdict. "precheck" means the judge was never called. */
export type VerdictStage = "precheck" | "deterministic" | "judge";

export interface JudgeDetails {
  provider: string;
  model: string;
  /** Provider settings such as effort. Absent means the model defaults. */
  modelSettings?: ModelSettings;
  promptId: string;
  promptVersion: string;
  durationMs: number;
  /** The judge's explanation, when it gave a parseable one. */
  reasoning?: string;
  /** The judge's raw reply, when there was one. */
  raw?: string;
  /** The exact prompt sent. Kept for report attachments (milestone 2). */
  request: JudgeRequest;
  /** One entry per judge call, when `samples` is more than 1. */
  samples?: JudgeSample[];
  /** For toBeImprovementOf: what the judge said in each reading order. */
  orders?: { forward: OrderDetails; swapped: OrderDetails };
  /** How this judge stands against the calibration file. */
  calibration?: CalibrationNote;
}

/**
 * One reading order of a pairwise judgement. "forward" shows the original
 * first, "swapped" shows the output first. Scores are always "how much better
 * the OUTPUT is than the original", whichever way round it was shown.
 */
export interface OrderDetails {
  request: JudgeRequest;
  vote: "pass" | "fail" | "inconclusive";
  /** Median over this order's samples, when any answered. */
  outputScore?: number;
  reasoning?: string;
  inconclusive?: string;
  /** Per sample, when `samples` is more than 1. */
  samples?: JudgeSample[];
}

/** One of several judge calls made for a single verdict (the `samples` option). */
export interface JudgeSample {
  vote: "pass" | "fail" | "inconclusive";
  score?: number;
  reasoning?: string;
  /** Why the call was inconclusive, if it was. */
  inconclusive?: string;
  raw?: string;
  durationMs: number;
}

export interface CalibrationNote {
  /**
   * current: calibrated with exactly this judge (same provider, model and prompt version).
   * stale: calibrated, but the judge has changed since.
   * missing: no calibration file, or no entry for this matcher.
   */
  status: "current" | "stale" | "missing";
  file: string;
  /** False when there is no calibration file at all (the project does not calibrate). */
  fileFound: boolean;
  /** The calibration's verdict on this judge, when status is current. */
  verdict?: CalibrationVerdict;
  calibratedAt?: string;
  /** What changed (stale) or what is missing. */
  detail?: string;
}

export interface Verdict {
  matcher: string;
  status: VerdictStatus;
  outcome: Outcome;
  stage: VerdictStage;
  /** One-line, human-readable explanation of the verdict. */
  reason: string;
  output: string;
  original?: string;
  rubric?: string;
  tone?: string;
  /** Extra known facts that counted as part of the original. */
  context?: string;
  /** The locale a toMatchLocale verdict is about, e.g. "en-GB". */
  locale?: string;
  /** Specific problems a deterministic check found, one per entry. */
  findings?: string[];
  score?: number;
  threshold?: number;
  /** Numbers measured by deterministic checks, e.g. lengths and ratios. */
  metrics?: Record<string, number>;
  judge?: JudgeDetails;
  /**
   * Things worth knowing that did not decide the verdict: a stale
   * calibration, or judge samples that disagreed (flakiness).
   */
  warnings?: string[];
}

export const ON_INCONCLUSIVE_VALUES: readonly OnInconclusive[] = [
  "fail",
  "skip",
];

/**
 * The "no silent passes" rule, in one place.
 *
 * An inconclusive verdict becomes a failed test, or (if the user opted in) a
 * skipped test. There is deliberately no input that turns it into a pass.
 */
export function resolveOutcome(
  status: VerdictStatus,
  onInconclusive: OnInconclusive,
): Outcome {
  assertOnInconclusive(onInconclusive);
  switch (status) {
    case "pass":
      return "pass";
    case "fail":
      return "fail";
    case "inconclusive":
      return onInconclusive === "skip" ? "skip" : "fail";
  }
}

/**
 * Runtime guard for plain JavaScript users, where the type system cannot stop
 * someone writing `onInconclusive: "pass"`.
 */
export function assertOnInconclusive(
  value: unknown,
): asserts value is OnInconclusive {
  if (!ON_INCONCLUSIVE_VALUES.includes(value as OnInconclusive)) {
    throw new TrustjudgeUsageError(
      `onInconclusive must be "fail" or "skip", got ${JSON.stringify(value)}. ` +
        "There is no setting that turns an inconclusive judge into a pass.",
    );
  }
}
