import { TrustjudgeUsageError } from "./errors";
import type { JudgeOptions } from "./options";
import type { HedgeWordsOptions } from "./prechecks/hedges";

// Policy shared by every framework adapter. Still framework-free: adapters
// pass in plain values from their own matcher context.

/**
 * `.not` is refused on purpose. Test frameworks flip pass and fail under
 * `.not`, which would turn a precheck failure (e.g. empty output) or an
 * inconclusive judge into a pass. Phrase the rubric positively instead.
 */
export function assertNotNegated(isNot: boolean, matcher: string): void {
  if (isNot) {
    throw new TrustjudgeUsageError(
      `${matcher} does not support .not, because negating an AI judgement can hide failures. ` +
        `Write the rubric positively instead, e.g. toSatisfyRubric("does not mention competitors").`,
    );
  }
}

/**
 * Defaults an adapter applies to every matcher call. Per-call options
 * override them, except `hedgeWords`, which is merged (withMatcherDefaults).
 * A matcher ignores the ones it does not use.
 */
export interface MatcherDefaults extends JudgeOptions {
  /** For toNotInventFactsFrom and toPreserveMeaningOf: change the hedge word list, or turn on strict mode. */
  hedgeWords?: HedgeWordsOptions;
}

/**
 * One matcher call's options: the defaults, overridden by the per-call
 * options, except `hedgeWords`, which is merged (see mergeHedgeWords). A
 * per-call `{ add: ["normally"] }` must not quietly turn off a strict default.
 */
export function withMatcherDefaults<Options extends object>(
  defaults: MatcherDefaults,
  options: Options | undefined,
): MatcherDefaults & Options {
  const merged = { ...defaults, ...options } as MatcherDefaults & Options;
  const hedgeWords = mergeHedgeWords(
    defaults.hedgeWords,
    (options as MatcherDefaults | undefined)?.hedgeWords,
  );
  if (hedgeWords !== undefined) {
    merged.hedgeWords = hedgeWords;
  }
  return merged;
}

/**
 * Merge default and per-call `hedgeWords`: `strict` comes from the per-call
 * value if set, otherwise from the default; `add` and `remove` lists combine
 * (default first). A value that is not valid (such as `add: "normally"`) is
 * passed through as it is, so the matcher reports it as a usage error
 * instead of the merge changing it.
 */
export function mergeHedgeWords(
  defaults: HedgeWordsOptions | undefined,
  perCall: HedgeWordsOptions | undefined,
): HedgeWordsOptions | undefined {
  if (defaults === undefined) {
    return perCall;
  }
  if (perCall === undefined) {
    return defaults;
  }
  if (!isPlainObject(defaults)) {
    return defaults;
  }
  if (!isPlainObject(perCall)) {
    return perCall;
  }
  const add = combine(defaults.add, perCall.add);
  const remove = combine(defaults.remove, perCall.remove);
  const strict = perCall.strict ?? defaults.strict;
  return {
    ...(add !== undefined && { add }),
    ...(remove !== undefined && { remove }),
    ...(strict !== undefined && { strict }),
  };
}

function isPlainObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Default list then per-call list; an invalid value wins so it is reported. */
function combine(
  defaults: string[] | undefined,
  perCall: string[] | undefined,
): string[] | undefined {
  if (defaults === undefined) {
    return perCall;
  }
  if (perCall === undefined) {
    return defaults;
  }
  if (!Array.isArray(defaults)) {
    return defaults;
  }
  if (!Array.isArray(perCall)) {
    return perCall;
  }
  return [...defaults, ...perCall];
}
