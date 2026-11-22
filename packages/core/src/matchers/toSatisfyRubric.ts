import { TrustjudgeUsageError } from "../errors";
import { RUBRIC_ID_PATTERN } from "../calibration/golden";
import { rubricPrompt } from "../judge/prompts/rubric";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { checkHasWords } from "../prechecks/words";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toSatisfyRubric";

export interface RubricOptions extends JudgeOptions {
  /**
   * The text the output was produced from, when the rubric refers to it
   * (e.g. "only recommends suppliers the notes back up"). Sent to the
   * judge as context.
   */
  original?: string;
  /**
   * A short id for this rule, e.g. "no-doses". Calibration is per rubric id:
   * with it, the matcher checks the calibration made for this rubric (and
   * warns when the rubric text or the judge changed since). Without it the
   * rubric cannot be checked, and strict calibration fails.
   */
  rubricId?: string;
}

/**
 * Generic escape hatch: ask the judge whether `output` satisfies a free-text
 * rubric, e.g. "is polite and mentions the refund policy".
 */
export async function toSatisfyRubric(
  output: string,
  rubric: string,
  options?: RubricOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "rubric", rubric);
  const original = options?.original;
  if (original !== undefined) {
    requireText(MATCHER, "original", original);
  }
  const rubricId = options?.rubricId;
  if (rubricId !== undefined && !RUBRIC_ID_PATTERN.test(rubricId)) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: rubricId must be lower case letters, digits and dashes, at most 40 characters (e.g. "no-doses"), got ${JSON.stringify(rubricId)}`,
    );
  }
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = {
    matcher: MATCHER,
    output,
    rubric,
    ...(original !== undefined && { original }),
  };

  // Cheap checks first: no tokens spent on output that is obviously broken.
  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }
  // Only with an original: without one, a rubric such as "is a price in
  // pounds" can fairly be met by "£12.50", which has no letters.
  if (original !== undefined) {
    const hasWords = checkHasWords(output, original);
    if (!hasWords.ok) {
      return precheckFailure(base, hasWords.reason);
    }
  }

  return askJudge(
    base,
    rubricPrompt,
    { rubric, output, ...(original !== undefined && { original }) },
    opts,
    { rubric: { id: rubricId, text: rubric } },
  );
}
