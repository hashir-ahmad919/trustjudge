import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { TrustjudgeUsageError } from "../errors";
import type { MatcherCalibration } from "./calibrate";

/**
 * `trustjudge.calibration.json`: the result of the last calibration of each
 * matcher. Meant to be committed, so tests can later warn when the judge has
 * changed since it was calibrated (each entry records the judge hash).
 */
export interface CalibrationFile {
  tool: "trustjudge";
  kind: "calibration";
  version: 1;
  /**
   * Keyed by matcher, or by "toSatisfyRubric:<rubricId>" for a rubric.
   * Files made before rubric ids existed are keyed by matcher only; their
   * entries for other matchers still apply.
   */
  matchers: Record<string, MatcherCalibration>;
}

/** Undefined when the file does not exist. Throws when it exists but is not a calibration file. */
export function readCalibrationFile(path: string): CalibrationFile | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new TrustjudgeUsageError(
      `${path} is not valid JSON. Move it aside or choose another --out.`,
    );
  }
  const file = value as Partial<CalibrationFile> | null;
  if (
    file?.tool !== "trustjudge" ||
    file.kind !== "calibration" ||
    file.version !== 1 ||
    typeof file.matchers !== "object" ||
    file.matchers === null
  ) {
    throw new TrustjudgeUsageError(
      `${path} is not a trustjudge calibration file (version 1). Move it aside or choose another --out.`,
    );
  }
  return file as CalibrationFile;
}

/** Replace the entries for the matchers just calibrated; keep the others. */
export function mergeCalibrations(
  existing: CalibrationFile | undefined,
  results: readonly MatcherCalibration[],
): CalibrationFile {
  const matchers: CalibrationFile["matchers"] = { ...existing?.matchers };
  for (const result of results) {
    matchers[result.key] = result;
  }
  return { tool: "trustjudge", kind: "calibration", version: 1, matchers };
}

export function writeCalibrationFile(
  path: string,
  file: CalibrationFile,
): void {
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
}
