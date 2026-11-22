import { preserveMeaningPrompt } from "../judge/prompts/preserveMeaning";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { checkHasWords } from "../prechecks/words";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toPreserveMeaningOf";

/** The rewrite says the same thing as the original, with nothing important dropped or changed. */
export async function toPreserveMeaningOf(
  output: string,
  original: string,
  options?: JudgeOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "original", original);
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

  return askJudge(base, preserveMeaningPrompt, { original, output }, opts);
}
