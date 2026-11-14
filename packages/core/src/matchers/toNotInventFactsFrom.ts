import { TrustjudgeUsageError } from "../errors";
import { noInventedFactsPrompt } from "../judge/prompts/noInventedFacts";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import { findInventedFacts, type InventedFact } from "../prechecks/facts";
import { checkNotEmpty } from "../prechecks/notEmpty";
import type { Verdict } from "../verdict";
import { requireString, requireText } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toNotInventFactsFrom";

export interface FactOptions extends JudgeOptions {
  /**
   * Extra text whose facts the rewrite is allowed to add, e.g. your product
   * name or a sign-off your enhance feature always appends.
   */
  allow?: string[];
  /**
   * Extra known facts, such as the company name or a launch date, that count
   * as present in the original. Used by the precheck (so they are not flagged
   * as invented) and sent to the judge as context. Unlike `allow`, which only
   * quiets the precheck.
   */
  context?: string | string[];
}

/**
 * The rewrite adds no new names, numbers, dates, amounts, claims or promises.
 *
 * Runs a deterministic fact diff first. A hard hit (any amount, or a number,
 * date or capitalised name that cannot be a restatement) fails at once,
 * without calling the judge. A soft hit (e.g. "14 days" for "two weeks") is
 * left to the judge, and listed in the verdict. The judge also looks for
 * subtler inventions. Soft hits are not put into the judge's prompt.
 */
export async function toNotInventFactsFrom(
  output: string,
  original: string,
  options?: FactOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireText(MATCHER, "original", original);
  const allow = options?.allow ?? [];
  if (
    !Array.isArray(allow) ||
    !allow.every((item) => typeof item === "string")
  ) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: allow must be an array of strings`,
    );
  }
  const rawContext = options?.context;
  const contexts =
    rawContext === undefined
      ? []
      : Array.isArray(rawContext)
        ? rawContext
        : [rawContext];
  if (
    rawContext !== undefined &&
    (contexts.length === 0 ||
      !contexts.every((item) => typeof item === "string" && item.trim() !== ""))
  ) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: context must be a non-empty string, or a non-empty list of them`,
    );
  }
  const context = contexts.length > 0 ? contexts.join("\n") : undefined;
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = {
    matcher: MATCHER,
    output,
    original,
    ...(context !== undefined && { context }),
  };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }

  const invented = findInventedFacts(output, original, [...allow, ...contexts]);
  const hard = invented.filter((fact) => fact.severity === "hard");
  // Hard hits first, then soft ones, so the deciding facts lead the list.
  const findings = [
    ...hard,
    ...invented.filter((f) => f.severity === "soft"),
  ].map(describeFact);
  if (hard.length > 0) {
    return precheckFailure(
      base,
      hard.length === 1
        ? "output contains 1 fact that is not in the original"
        : `output contains ${hard.length} facts that are not in the original`,
      findings,
    );
  }

  // Only soft hits (or none): the judge decides. The soft hits go on the
  // verdict, not into the prompt, so the judge is not nudged towards "fail".
  return askJudge(
    { ...base, ...(findings.length > 0 && { findings }) },
    noInventedFactsPrompt,
    { original, output, ...(context !== undefined && { context }) },
    opts,
  );
}

function describeFact(fact: InventedFact): string {
  const text = JSON.stringify(fact.text);
  return fact.severity === "hard"
    ? `${text}: ${fact.why}`
    : `${text}: ${fact.why} (soft: may restate ${JSON.stringify(fact.restates)})`;
}
