import { resolve } from "node:path";
import { TrustjudgeUsageError } from "./errors";
import type { JudgeProvider } from "./judge/provider";
import { assertOnInconclusive, type OnInconclusive } from "./verdict";

/** How matchers check the judge against the calibration file. */
export interface CalibrationCheckOptions {
  /**
   * The calibration file. Defaults to the TRUSTJUDGE_CALIBRATION environment
   * variable, then trustjudge.calibration.json in the current directory.
   */
  file?: string;
  /**
   * Fail instead of warning when the judge is not calibrated as it is now
   * (stale calibration, no entry for the matcher, or no file at all).
   * Defaults to TRUSTJUDGE_CALIBRATION_STRICT=1. Useful in CI.
   */
  strict?: boolean;
}

/** Options shared by every matcher that calls the judge. */
export interface JudgeOptions {
  /** The judge to use. Required, either per call or via adapter defaults. */
  provider?: JudgeProvider;
  /** Minimum judge score (0 to 1) needed to pass. */
  threshold?: number;
  /** How long to wait for the judge before calling it inconclusive. */
  timeoutMs?: number;
  /** What an inconclusive judge does to the test. Defaults to "fail". */
  onInconclusive?: OnInconclusive;
  /**
   * Ask the judge this many times and go with the majority. Disagreement is
   * reported as a flakiness warning. Each sample is a paid call. Use an odd
   * number: a tie is inconclusive. Defaults to 1.
   */
  samples?: number;
  /** Calibration check settings, or false to skip the check. */
  calibration?: CalibrationCheckOptions | false;
}

export interface ResolvedJudgeOptions {
  provider: JudgeProvider;
  threshold: number;
  timeoutMs: number;
  onInconclusive: OnInconclusive;
  samples: number;
  /** Absolute file path and strictness, or false when the check is off. */
  calibration: { file: string; strict: boolean } | false;
}

export const DEFAULT_JUDGE_OPTIONS = {
  threshold: 0.7,
  timeoutMs: 30_000,
  onInconclusive: "fail",
  samples: 1,
} as const satisfies Omit<ResolvedJudgeOptions, "provider" | "calibration">;

export const DEFAULT_CALIBRATION_FILE = "trustjudge.calibration.json";

/** Apply defaults and validate. Throws TrustjudgeUsageError on bad input. */
export function resolveJudgeOptions(
  matcher: string,
  options: JudgeOptions = {},
): ResolvedJudgeOptions {
  const {
    provider,
    threshold = DEFAULT_JUDGE_OPTIONS.threshold,
    timeoutMs = DEFAULT_JUDGE_OPTIONS.timeoutMs,
    onInconclusive = DEFAULT_JUDGE_OPTIONS.onInconclusive,
    samples = DEFAULT_JUDGE_OPTIONS.samples,
    calibration = {},
  } = options;

  if (!provider || typeof provider.complete !== "function") {
    throw new TrustjudgeUsageError(
      `${matcher} needs a judge provider. Pass { provider } in the matcher options or in your adapter defaults.`,
    );
  }
  if (
    typeof threshold !== "number" ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1
  ) {
    throw new TrustjudgeUsageError(
      `${matcher}: threshold must be a number from 0 to 1, got ${String(threshold)}`,
    );
  }
  if (
    typeof timeoutMs !== "number" ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    throw new TrustjudgeUsageError(
      `${matcher}: timeoutMs must be a positive number, got ${String(timeoutMs)}`,
    );
  }
  if (!Number.isInteger(samples) || samples < 1) {
    throw new TrustjudgeUsageError(
      `${matcher}: samples must be a whole number of at least 1, got ${String(samples)}`,
    );
  }
  assertOnInconclusive(onInconclusive);

  return {
    provider,
    threshold,
    timeoutMs,
    onInconclusive,
    samples,
    calibration: resolveCalibration(matcher, calibration),
  };
}

function resolveCalibration(
  matcher: string,
  calibration: CalibrationCheckOptions | false,
): ResolvedJudgeOptions["calibration"] {
  if (calibration === false) {
    return false;
  }
  if (typeof calibration !== "object" || calibration === null) {
    throw new TrustjudgeUsageError(
      `${matcher}: calibration must be an object like { file, strict } or false`,
    );
  }
  const strictFromEnv = ["1", "true"].includes(
    (process.env.TRUSTJUDGE_CALIBRATION_STRICT ?? "").toLowerCase(),
  );
  return {
    file: resolve(
      calibration.file ??
        (process.env.TRUSTJUDGE_CALIBRATION || DEFAULT_CALIBRATION_FILE),
    ),
    strict: calibration.strict ?? strictFromEnv,
  };
}
