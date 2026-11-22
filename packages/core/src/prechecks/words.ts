import type { PrecheckResult } from "./result";

/** A letter in any writing system: Latin, Cyrillic, Han, Arabic and so on. */
const LETTER = /\p{L}/u;

/**
 * A rewrite of worded text that has no letters at all (only emoji, digits,
 * symbols or spaces) has lost every word. It fails here, for free and every
 * time, instead of being left to the judge, which passed a lone 🙏 against a
 * "does not promise a refund" rubric because it promised nothing.
 *
 * An original without letters is left alone: "49.99 + 10" may fairly become
 * "49.99 + 10.00".
 *
 * Only for matchers about what the text says. A rewrite of an invoice that
 * keeps every number but drops the words invents nothing, so
 * toNotInventFactsFrom does not use this check.
 */
export function checkHasWords(
  output: string,
  original: string,
): PrecheckResult {
  if (LETTER.test(output) || !LETTER.test(original)) {
    return { ok: true };
  }
  return {
    ok: false,
    reason:
      "output has no words: not one letter, only digits, symbols or emoji (the original has words)",
  };
}
