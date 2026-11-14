import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { normalizeLocale } from "../prechecks/locale";

/**
 * Golden sets: human-labelled examples used to calibrate the judge.
 *
 * Format: JSON Lines (`.jsonl`), one case per line, for example
 *
 *   {"id":"facts-001","matcher":"toNotInventFactsFrom","original":"We raised 200k.","output":"We secured £200k.","human":"fail","note":"adds a currency the original never gave"}
 *
 * `human` is the verdict a correct matcher should reach: "pass" means the
 * output is fine by that matcher's criterion, "fail" means it is not.
 */

export type HumanLabel = "pass" | "fail";

/**
 * Matchers that use the judge, and therefore need calibrating, mapped to the
 * argument each one needs besides `output`. toBeWithinLengthOf is
 * deterministic, so it is not here.
 */
export const CALIBRATED_MATCHERS = {
  toPreserveMeaningOf: "original",
  toNotInventFactsFrom: "original",
  toKeepLanguageOf: "original",
  toMatchTone: "tone",
  toSatisfyRubric: "rubric",
  toMatchLocale: "locale",
  toBeImprovementOf: "rubric",
} as const;

export type CalibratedMatcher = keyof typeof CALIBRATED_MATCHERS;

/** A rubric id: short, lower case, e.g. "no-competitors". */
export const RUBRIC_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * What a calibration is keyed by. Most matchers are one judge each, so the
 * key is the matcher name. A rubric is a different rule every time, so a
 * rubric calibration is keyed by matcher AND rubric id: "toSatisfyRubric:no-competitors".
 */
export function calibrationKey(parts: {
  matcher: string;
  rubricId?: string | undefined;
  locale?: string | undefined;
}): string {
  // A rubric is keyed by its id, a locale by its code: each is its own judge.
  const variant = parts.rubricId ?? parts.locale;
  return variant === undefined ? parts.matcher : `${parts.matcher}:${variant}`;
}

export interface GoldenCase {
  /** Unique across the whole golden set. */
  id: string;
  matcher: CalibratedMatcher;
  /** The AI output being judged. */
  output: string;
  /** The verdict a correct matcher should reach. */
  human: HumanLabel;
  /**
   * Required for toPreserveMeaningOf, toNotInventFactsFrom and toKeepLanguageOf.
   * Optional context for toSatisfyRubric, when the rubric refers to the source.
   */
  original?: string;
  /** For toMatchTone. */
  tone?: string;
  /** For toSatisfyRubric. */
  rubric?: string;
  /** Required for toMatchLocale: the locale, written like "en-GB". */
  locale?: string;
  /**
   * Optional for toNotInventFactsFrom: extra known facts (company name, dates)
   * that count as part of the original, for the precheck and the judge.
   */
  context?: string;
  /**
   * Required for toSatisfyRubric: a short id for the rule, e.g. "no-doses".
   * Calibration, the report and the stale-calibration check work per id, and
   * every case with the same id must have the same rubric text.
   */
  rubricId?: string;
  /** Why the label is what it is. Shown in reports next to disagreements. */
  note?: string;
  /** Free-form labels such as "near-miss" or "currency", for grouping in reports. */
  tags?: string[];
  /** Where the case was read from. */
  source: { file: string; line: number };
}

/** Thrown when a golden set has problems. Lists every problem, not just the first. */
export class GoldenSetError extends Error {
  override name = "GoldenSetError";

  constructor(readonly problems: string[]) {
    super(
      `Golden set has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n` +
        problems.map((problem) => `  ${problem}`).join("\n"),
    );
  }
}

const ARGUMENT_FIELDS = [
  "original",
  "tone",
  "rubric",
  "context",
  "locale",
] as const;

/** Argument fields a matcher may take besides its required one. */
const OPTIONAL_FIELDS: Partial<
  Record<CalibratedMatcher, ReadonlyArray<(typeof ARGUMENT_FIELDS)[number]>>
> = {
  // The rubric may refer to the text the output was produced from.
  toSatisfyRubric: ["original"],
  // Extra known facts (company name, dates) that count as part of the original.
  toNotInventFactsFrom: ["context"],
};
/** Argument fields a matcher needs besides its defining one. */
const REQUIRED_FIELDS: Partial<
  Record<CalibratedMatcher, ReadonlyArray<(typeof ARGUMENT_FIELDS)[number]>>
> = {
  // Compares the output with the original, on the rubric.
  toBeImprovementOf: ["original"],
};
const KNOWN_FIELDS = new Set([
  "id",
  "matcher",
  "output",
  "human",
  ...ARGUMENT_FIELDS,
  "rubricId",
  "note",
  "tags",
]);

/**
 * Parse the text of one `.jsonl` file. Blank lines are ignored.
 * Throws GoldenSetError listing every problem with its file and line.
 */
export function parseGoldenSet(text: string, file: string): GoldenCase[] {
  const cases: GoldenCase[] = [];
  const problems: string[] = [];

  text.split(/\r?\n/).forEach((lineText, index) => {
    if (lineText.trim() === "") {
      return;
    }
    const line = index + 1;
    const result = parseCase(lineText, { file, line });
    if (typeof result === "string") {
      problems.push(`${file}:${line}: ${result}`);
    } else {
      cases.push(result);
    }
  });

  problems.push(...duplicateIdProblems(cases), ...rubricIdProblems(cases));
  if (problems.length > 0) {
    throw new GoldenSetError(problems);
  }
  return cases;
}

/**
 * Load a golden set from a `.jsonl` file, or from every `.jsonl` file in a
 * directory (in name order, not recursive). Ids must be unique across files.
 */
export function loadGoldenSet(path: string): GoldenCase[] {
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((name) => name.endsWith(".jsonl"))
        .sort()
        .map((name) => join(path, name))
    : [path];

  if (files.length === 0) {
    throw new GoldenSetError([`${path}: no .jsonl files found`]);
  }

  const cases: GoldenCase[] = [];
  const problems: string[] = [];
  for (const file of files) {
    try {
      cases.push(...parseGoldenSet(readFileSync(file, "utf8"), file));
    } catch (error) {
      if (!(error instanceof GoldenSetError)) {
        throw error;
      }
      problems.push(...error.problems);
    }
  }

  // parseGoldenSet already checked each file; this catches clashes between files.
  problems.push(...duplicateIdProblems(cases), ...rubricIdProblems(cases));
  if (problems.length > 0) {
    throw new GoldenSetError(problems);
  }
  return cases;
}

/** Returns the case, or a description of what is wrong with it. */
function parseCase(
  lineText: string,
  source: GoldenCase["source"],
): GoldenCase | string {
  let value: unknown;
  try {
    value = JSON.parse(lineText);
  } catch {
    return "not valid JSON";
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "each line must be a JSON object";
  }
  const record = value as Record<string, unknown>;
  const problems: string[] = [];

  const unknown = Object.keys(record).filter((key) => !KNOWN_FIELDS.has(key));
  if (unknown.length > 0) {
    problems.push(
      `unknown field${unknown.length === 1 ? "" : "s"} ${unknown.map((key) => `"${key}"`).join(", ")}`,
    );
  }

  const { id, matcher, output, human, note, tags } = record;
  if (typeof id !== "string" || id.trim() === "") {
    problems.push('"id" must be a non-empty string');
  }
  if (typeof output !== "string") {
    problems.push('"output" must be a string');
  }
  if (human !== "pass" && human !== "fail") {
    problems.push('"human" must be "pass" or "fail"');
  }
  if (note !== undefined && typeof note !== "string") {
    problems.push('"note" must be a string');
  }
  if (
    tags !== undefined &&
    (!Array.isArray(tags) ||
      !tags.every((tag) => typeof tag === "string" && tag.trim() !== ""))
  ) {
    problems.push('"tags" must be a list of non-empty strings');
  }

  if (!isCalibratedMatcher(matcher)) {
    problems.push(
      matcher === "toBeWithinLengthOf"
        ? "toBeWithinLengthOf is deterministic, so it does not need calibrating"
        : `"matcher" must be one of ${Object.keys(CALIBRATED_MATCHERS).join(", ")}`,
    );
  } else {
    if (
      matcher === "toMatchLocale" &&
      typeof record.locale === "string" &&
      normalizeLocale(record.locale) !== record.locale
    ) {
      problems.push(
        '"locale" must be written like "en-GB" (language, then region in capitals)',
      );
    }
    const rubricId = record.rubricId;
    if (matcher === "toSatisfyRubric" || matcher === "toBeImprovementOf") {
      if (typeof rubricId !== "string" || !RUBRIC_ID_PATTERN.test(rubricId)) {
        problems.push(
          `${matcher} needs a "rubricId": lower case letters, digits and dashes, at most 40 characters (e.g. "no-doses")`,
        );
      }
    } else if (rubricId !== undefined) {
      problems.push(
        `"rubricId" is only used by toSatisfyRubric and toBeImprovementOf`,
      );
    }
    // Each matcher needs its own argument field, may take its optional ones,
    // and must not have any others.
    const needed = CALIBRATED_MATCHERS[matcher];
    const neededValue = record[needed];
    if (typeof neededValue !== "string" || neededValue.trim() === "") {
      problems.push(`${matcher} needs a non-empty "${needed}"`);
    }
    const optional = OPTIONAL_FIELDS[matcher] ?? [];
    for (const field of REQUIRED_FIELDS[matcher] ?? []) {
      const value = record[field];
      if (typeof value !== "string" || value.trim() === "") {
        problems.push(`${matcher} needs a non-empty "${field}"`);
      }
    }
    for (const field of ARGUMENT_FIELDS) {
      const value = record[field];
      if (
        field === needed ||
        value === undefined ||
        (REQUIRED_FIELDS[matcher] ?? []).includes(field)
      ) {
        continue;
      }
      if (!optional.includes(field)) {
        problems.push(`"${field}" is not used by ${matcher}`);
      } else if (typeof value !== "string" || value.trim() === "") {
        problems.push(`"${field}" must be a non-empty string when given`);
      }
    }
  }

  if (problems.length > 0) {
    return problems.join("; ");
  }

  const golden = record as Omit<GoldenCase, "source">;
  return {
    id: golden.id,
    matcher: golden.matcher,
    output: golden.output,
    human: golden.human,
    ...(golden.original !== undefined && { original: golden.original }),
    ...(golden.tone !== undefined && { tone: golden.tone }),
    ...(golden.rubric !== undefined && { rubric: golden.rubric }),
    ...(golden.rubricId !== undefined && { rubricId: golden.rubricId }),
    ...(golden.context !== undefined && { context: golden.context }),
    ...(golden.locale !== undefined && { locale: golden.locale }),
    ...(golden.note !== undefined && { note: golden.note }),
    ...(golden.tags !== undefined && { tags: golden.tags }),
    source,
  };
}

function isCalibratedMatcher(value: unknown): value is CalibratedMatcher {
  return typeof value === "string" && Object.hasOwn(CALIBRATED_MATCHERS, value);
}

/** Every case with one rubric id must have the same rubric text. */
function rubricIdProblems(cases: GoldenCase[]): string[] {
  const first = new Map<string, GoldenCase>();
  const problems: string[] = [];
  for (const golden of cases) {
    if (golden.rubricId === undefined) {
      continue;
    }
    const seen = first.get(golden.rubricId);
    if (!seen) {
      first.set(golden.rubricId, golden);
    } else if (seen.rubric !== golden.rubric) {
      problems.push(
        `${golden.source.file}:${golden.source.line}: rubricId "${golden.rubricId}" has a different rubric text than at ${seen.source.file}:${seen.source.line}. Use one id per rule.`,
      );
    }
  }
  return problems;
}

function duplicateIdProblems(cases: GoldenCase[]): string[] {
  const firstSeen = new Map<string, GoldenCase["source"]>();
  const problems: string[] = [];
  for (const golden of cases) {
    const first = firstSeen.get(golden.id);
    if (first) {
      problems.push(
        `${golden.source.file}:${golden.source.line}: duplicate id "${golden.id}" (first used at ${first.file}:${first.line})`,
      );
    } else {
      firstSeen.set(golden.id, golden.source);
    }
  }
  return problems;
}
