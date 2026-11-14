import { TrustjudgeUsageError } from "./errors";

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
