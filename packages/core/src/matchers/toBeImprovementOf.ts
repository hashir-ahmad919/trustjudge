import { RUBRIC_ID_PATTERN } from "../calibration/golden";
import { TrustjudgeUsageError } from "../errors";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { checkHasWords } from "../prechecks/words";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { precheckFailure } from "./judged";
import { askJudgePair } from "./pairwise";

const MATCHER = "toBeImprovementOf";

export interface ImprovementOptions extends JudgeOptions {
  /**
   * A short id for the rubric, e.g. "more-polite". Calibration is per rubric
   * id, exactly as for toSatisfyRubric: with it the matcher checks the
   * calibration made for this rubric. Without it the rubric cannot be
   * checked, and strict calibration fails it.
   */
  rubricId?: string;
}

/**
 * The output is better than the original on a rubric, e.g.
 * toBeImprovementOf(rewrite, original, "is clearer and more polite").
 *
 * Pairwise, in both orders: the judge is asked once with the original first
 * and once with the output first. The output must be judged better in both,
 * by at least `threshold` (0.5 would mean "no difference", so the default
 * 0.7 asks for a clear improvement). If the two orders disagree the verdict
 * is inconclusive, which fails the test: that is a judge going by position.
 *
 * Free prechecks: empty output, output with no letters when the original has
 * some, or output identical to the original, fails without a judge call.
 */
export async function toBeImprovementOf(
  output: string,
  original: string,
  rubric: string,
  options?: ImprovementOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "original", original);
  requireText(MATCHER, "rubric", rubric);
  const rubricId = options?.rubricId;
  if (rubricId !== undefined && !RUBRIC_ID_PATTERN.test(rubricId)) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: rubricId must be lower case letters, digits and dashes, at most 40 characters (e.g. "more-polite"), got ${JSON.stringify(rubricId)}`,
    );
  }
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = { matcher: MATCHER, output, original, rubric };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }
  const hasWords = checkHasWords(output, original);
  if (!hasWords.ok) {
    return precheckFailure(base, hasWords.reason);
  }
  // Nothing changed is not an improvement, and needs no judge to say so.
  if (sameText(output, original)) {
    return precheckFailure(
      base,
      "the output is identical to the original, so it cannot be an improvement",
    );
  }

  return askJudgePair(base, { original, output, rubric }, opts, {
    rubric: { id: rubricId, text: rubric },
  });
}

/** Equal once whitespace differences are ignored. */
function sameText(a: string, b: string): boolean {
  const squash = (text: string) => text.replace(/\s+/g, " ").trim();
  return squash(a) === squash(b);
}
