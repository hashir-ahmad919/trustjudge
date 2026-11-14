import { tonePrompt } from "../judge/prompts/tone";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { checkNotEmpty } from "../prechecks/notEmpty";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toMatchTone";

/** The output matches a described tone, e.g. "professional, confident, not salesy". */
export async function toMatchTone(
  output: string,
  tone: string,
  options?: JudgeOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "tone", tone);
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = { matcher: MATCHER, output, tone };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }

  return askJudge(base, tonePrompt, { tone, output }, opts);
}
