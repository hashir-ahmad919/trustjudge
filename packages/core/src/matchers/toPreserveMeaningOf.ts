import { preserveMeaningPrompt } from "../judge/prompts/preserveMeaning";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import {
  checkHedgeWords,
  hedgeChangeSummary,
  resolveHedgeWords,
  STRICT_HEDGE_NOTE,
  type HedgeWordsOptions,
} from "../prechecks/hedges";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { checkHasWords } from "../prechecks/words";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toPreserveMeaningOf";

export interface MeaningOptions extends JudgeOptions {
  /**
   * Change the hedge words the precheck looks for ("usually", "up to" and so
   * on), e.g. `{ add: ["normally"], remove: ["may"] }`. A hedge added to or
   * dropped from the original is a soft hit: listed, but the judge decides.
   * With `strict: true` it is a hard hit: the test fails without the judge.
   */
  hedgeWords?: HedgeWordsOptions;
}

/**
 * The rewrite says the same thing as the original, with nothing important
 * dropped or changed. A hedge word ("usually", "up to") that the rewrite adds
 * or drops is listed in the verdict as a soft hit, and the judge decides.
 * Soft hits are not put into the judge's prompt. With
 * `hedgeWords: { strict: true }` it fails the test without a judge call.
 */
export async function toPreserveMeaningOf(
  output: string,
  original: string,
  options?: MeaningOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "original", original);
  const hedgeWords = resolveHedgeWords(MATCHER, options?.hedgeWords);
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = { matcher: MATCHER, output, original };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }
  const hasWords = checkHasWords(output, original);
  if (!hasWords.ok) {
    return precheckFailure(base, hasWords.reason);
  }

  const { severity, findings } = checkHedgeWords(output, original, hedgeWords);
  if (severity === "hard" && findings.length > 0) {
    return precheckFailure(
      base,
      `output ${hedgeChangeSummary(findings.length)} compared with the original ${STRICT_HEDGE_NOTE}`,
      findings,
    );
  }
  return askJudge(
    { ...base, ...(findings.length > 0 && { findings }) },
    preserveMeaningPrompt,
    { original, output },
    opts,
  );
}
