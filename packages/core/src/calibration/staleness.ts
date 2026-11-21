import { statSync } from "node:fs";
import { relative } from "node:path";
import { TrustjudgeUsageError } from "../errors";
import {
  describeModelSettings,
  sameModelSettings,
  type ModelSettings,
} from "../judge/settings";
import type { CalibrationNote } from "../verdict";
import { readCalibrationFile, type CalibrationFile } from "./file";
import { calibrationKey } from "./golden";
import { judgeHash } from "./hash";

/** Everything that defines a judge for one matcher (the inputs of judgeHash). */
export interface JudgeIdentity {
  provider: string;
  model: string;
  matcher: string;
  promptId: string;
  promptVersion: string;
  /** For a rubric: its id (which picks the calibration) and exact text. */
  rubricId?: string | undefined;
  rubric?: string | undefined;
  /** For toMatchLocale: the locale, which picks the calibration. */
  locale?: string | undefined;
  /** Provider settings that change answers, e.g. { effort: "high" }. */
  modelSettings?: ModelSettings | undefined;
}

// Read each calibration file once, and again only when it changes on disk.
const cache = new Map<
  string,
  { mtimeMs: number; size: number; file: CalibrationFile | Error }
>();

/**
 * Compare the judge about to be used with its entry in the calibration file.
 * Never throws; a missing or broken file comes back as status "missing".
 */
export function checkCalibration(
  judge: JudgeIdentity,
  filePath: string,
): CalibrationNote {
  const shown = displayPath(filePath);
  const loaded = load(filePath);
  if (loaded === undefined) {
    return {
      status: "missing",
      file: filePath,
      fileFound: false,
      detail: `no calibration file at ${shown}`,
    };
  }
  if (loaded instanceof Error) {
    return {
      status: "missing",
      file: filePath,
      fileFound: true,
      detail: loaded.message,
    };
  }

  const key = calibrationKey(judge);
  const entry = loaded.matchers[key];
  if (!entry) {
    return {
      status: "missing",
      file: filePath,
      fileFound: true,
      detail: `${shown} has no calibration for ${key}`,
    };
  }

  if (entry.hash === judgeHash(judge)) {
    return {
      status: "current",
      file: filePath,
      fileFound: true,
      verdict: entry.verdict,
      calibratedAt: entry.calibratedAt,
    };
  }

  // Say what changed, so the warning is actionable.
  const was = entry.judge;
  const changes: string[] = [];
  if (was?.provider !== judge.provider) {
    changes.push(`provider was ${was?.provider}, now ${judge.provider}`);
  }
  if (was?.model !== judge.model) {
    changes.push(`model was ${was?.model}, now ${judge.model}`);
  }
  if (
    was?.promptId !== judge.promptId ||
    was?.promptVersion !== judge.promptVersion
  ) {
    changes.push(
      `prompt was ${was?.promptId} v${was?.promptVersion}, now ${judge.promptId} v${judge.promptVersion}`,
    );
  }
  if (judge.locale !== undefined && entry.locale !== judge.locale) {
    changes.push(`locale was ${entry.locale}, now ${judge.locale}`);
  }
  if (judge.rubricId !== undefined && entry.rubric !== judge.rubric) {
    changes.push(`the text of rubric "${judge.rubricId}" changed`);
  }
  if (!sameModelSettings(was?.modelSettings, judge.modelSettings)) {
    changes.push(
      `model settings were ${describeModelSettings(was?.modelSettings)}, now ${describeModelSettings(judge.modelSettings)}`,
    );
  }
  return {
    status: "stale",
    file: filePath,
    fileFound: true,
    detail:
      changes.length > 0 ? changes.join("; ") : "the judge fingerprint differs",
    ...(entry.verdict && { verdict: entry.verdict }),
    ...(entry.calibratedAt && { calibratedAt: entry.calibratedAt }),
  };
}

function load(filePath: string): CalibrationFile | Error | undefined {
  let stats: { mtimeMs: number; size: number };
  try {
    stats = statSync(filePath);
  } catch {
    cache.delete(filePath);
    return undefined;
  }
  const cached = cache.get(filePath);
  if (
    cached &&
    cached.mtimeMs === stats.mtimeMs &&
    cached.size === stats.size
  ) {
    return cached.file;
  }
  let file: CalibrationFile | Error;
  try {
    file =
      readCalibrationFile(filePath) ??
      new Error(`no calibration file at ${filePath}`);
  } catch (error) {
    file =
      error instanceof TrustjudgeUsageError
        ? new Error(
            `${displayPath(filePath)} could not be read as a calibration file`,
          )
        : (error as Error);
  }
  cache.set(filePath, { mtimeMs: stats.mtimeMs, size: stats.size, file });
  return file;
}

function displayPath(filePath: string): string {
  const fromCwd = relative(process.cwd(), filePath);
  return fromCwd.startsWith("..") ? filePath : fromCwd;
}
