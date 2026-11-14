/**
 * Thrown when a matcher is called incorrectly (missing provider, bad option
 * values, wrong argument types). These are bugs in the test, not verdicts
 * about the AI output, so they throw immediately and always fail the test.
 * They are never turned into "inconclusive" or "skip".
 */
export class TrustjudgeUsageError extends Error {
  override name = "TrustjudgeUsageError";
}

/**
 * Thrown in strict calibration mode when the judge is not calibrated as it
 * is now (stale or missing calibration). Thrown before the judge is called,
 * so no tokens are spent.
 */
export class TrustjudgeCalibrationError extends TrustjudgeUsageError {
  override name = "TrustjudgeCalibrationError";
}
