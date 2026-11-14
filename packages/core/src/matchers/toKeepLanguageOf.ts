import { keepLanguagePrompt } from "../judge/prompts/keepLanguage";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { checkNotEmpty } from "../prechecks/notEmpty";
import { checkSameScript } from "../prechecks/script";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toKeepLanguageOf";

/**
 * The rewrite is in the same language as the original (no surprise English
 * rewrite of a French pitch). A script check catches the obvious cases for
 * free; the judge handles languages that share a script.
 */
export async function toKeepLanguageOf(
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
  const sameScript = checkSameScript(output, original);
  if (!sameScript.ok) {
    return precheckFailure(base, sameScript.reason);
  }

  return askJudge(base, keepLanguagePrompt, { original, output }, opts);
}
