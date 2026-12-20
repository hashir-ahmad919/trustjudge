import { TrustjudgeUsageError } from "../errors";

/**
 * Deterministic hedge-word diff.
 *
 * Counts hedge words and phrases ("usually", "up to", "subject to") in the
 * original and in the output, per word. A rewrite that adds one can weaken a
 * firm statement: "We cover water damage." becomes "We usually cover water
 * damage." A rewrite that drops one can overstate a promise: "up to 10 days"
 * becomes "10 days".
 *
 * By default every hit is soft: it goes on the verdict as a finding and the
 * judge still decides, because a hedge change is often a fair edit ("You may
 * cancel at any time" grants a right, it hedges nothing). Soft hits are not
 * put into the judge's prompt, so they cannot nudge it. With
 * `hedgeWords: { strict: true }` every hit is hard instead: the test fails
 * without a judge call, like any other hard precheck hit.
 *
 * Number approximators such as "about" are not on the list: they are covered
 * by the fact precheck, which checks the number itself ("1,200" for "1,180"
 * fails unless a word such as "about" sits right before it).
 *
 * Matching is case-insensitive and on whole words: "may" does not match
 * "dismay" or "mayor", and an added "can" would not match "candidate",
 * "cannot", "can-do" or "can't". Phrases allow any spacing ("up  to"). Where
 * phrases overlap, the longest one wins, so an added "may not" counts once,
 * not also as "may". A capitalised "May" in the middle of a sentence is taken
 * to be the month and is not counted.
 *
 * Known limits: a word is counted wherever it appears, so a "may" that grants
 * a right counts as a hedge. Remove noisy words for your project with
 * `hedgeWords: { remove: [...] }`.
 */

/** The hedge words and phrases checked by default. */
export const DEFAULT_HEDGE_WORDS: readonly string[] = [
  "usually",
  "typically",
  "generally",
  "often",
  "may",
  "might",
  "up to",
  "around",
  "approximately",
  "in most cases",
  "subject to",
  "where applicable",
];

/** Change the hedge word list, e.g. `{ add: ["normally"], remove: ["may"] }`. */
export interface HedgeWordsOptions {
  /** Extra words or phrases to treat as hedges, e.g. "normally" or "as a rule". */
  add?: string[];
  /** Words or phrases from the default list to stop checking, e.g. "may". */
  remove?: string[];
  /**
   * Fail the test, without calling the judge, when the output adds or drops
   * any hedge word. Defaults to false: the change is a soft hit and the judge
   * decides.
   */
  strict?: boolean;
}

/** The hedge words to check, and whether a change is a hard hit. */
export interface ResolvedHedgeWords {
  words: string[];
  strict: boolean;
}

export interface HedgeChange {
  /** The hedge word or phrase, in lower case, e.g. "up to". */
  word: string;
  /** added: more in the output than in the original. removed: fewer. */
  change: "added" | "removed";
  inOriginal: number;
  inOutput: number;
}

/** Lower case, trimmed, single spaces: the form words are compared in. */
function normalise(word: string): string {
  return word.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The hedge words to check: the defaults, minus `remove`, plus `add`, and
 * whether strict mode is on. Throws TrustjudgeUsageError on a bad option,
 * including a `remove` entry that is not in the default list (most likely a
 * typo, which would otherwise leave the word checked without anyone noticing).
 */
export function resolveHedgeWords(
  matcher: string,
  options: HedgeWordsOptions | undefined,
): ResolvedHedgeWords {
  if (options === undefined) {
    return { words: [...DEFAULT_HEDGE_WORDS], strict: false };
  }
  if (typeof options !== "object" || options === null) {
    throw new TrustjudgeUsageError(
      `${matcher}: hedgeWords must be an object like { add: [...], remove: [...] }`,
    );
  }
  if (options.strict !== undefined && typeof options.strict !== "boolean") {
    throw new TrustjudgeUsageError(
      `${matcher}: hedgeWords.strict must be true or false, got ${JSON.stringify(options.strict)}`,
    );
  }
  const add = wordList(matcher, "add", options.add);
  const remove = wordList(matcher, "remove", options.remove);
  for (const word of remove) {
    if (!DEFAULT_HEDGE_WORDS.includes(word)) {
      throw new TrustjudgeUsageError(
        `${matcher}: hedgeWords.remove: ${JSON.stringify(word)} is not in the default hedge word list (${DEFAULT_HEDGE_WORDS.join(", ")})`,
      );
    }
  }
  const words = DEFAULT_HEDGE_WORDS.filter((word) => !remove.includes(word));
  for (const word of add) {
    if (!words.includes(word)) {
      words.push(word);
    }
  }
  return { words, strict: options.strict ?? false };
}

function wordList(
  matcher: string,
  name: "add" | "remove",
  value: unknown,
): string[] {
  if (value === undefined) {
    return [];
  }
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string" && /\p{L}/u.test(item))
  ) {
    throw new TrustjudgeUsageError(
      `${matcher}: hedgeWords.${name} must be an array of words or phrases (each with at least one letter)`,
    );
  }
  return value.map((item: string) => normalise(item));
}

// Letters, digits and hyphens belong to a word, so "candidate" and "can-do"
// do not contain "can".
const WORD_BEFORE = String.raw`(?<![\p{L}\p{N}_-])`;
// The same after, and "can't" (straight or curly apostrophe) is not "can".
const WORD_AFTER = String.raw`(?![\p{L}\p{N}_-])(?!['’]t(?![\p{L}\p{N}]))`;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One regex for all words, longest first, so a longer phrase wins an overlap. */
function hedgePattern(words: readonly string[]): RegExp {
  const alternatives = [...words]
    .sort((a, b) => b.length - a.length)
    .map((word) =>
      word
        .split(" ")
        .map(escapeRegExp)
        .join(String.raw`\s+`),
    );
  return new RegExp(
    `${WORD_BEFORE}(?:${alternatives.join("|")})${WORD_AFTER}`,
    "giu",
  );
}

/** "May" in mid-sentence is the month ("renews in May"), not the hedge. */
function isMonthMay(text: string, index: number, match: string): boolean {
  if (match !== "May") {
    return false;
  }
  const before = text.slice(0, index);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  // First word of the text, a line or a list item ("- May apply"): the hedge.
  if (/^[\s*•-]*$/u.test(line)) {
    return false;
  }
  // First word after a full stop, colon and so on: the hedge.
  return !/[.!?:]["'’”)\]]*\s+$/u.test(before);
}

/** How often each hedge word appears in `text`. */
function countHedges(text: string, pattern: RegExp): Map<string, number> {
  const counts = new Map<string, number>();
  for (const match of text.matchAll(pattern)) {
    if (isMonthMay(text, match.index, match[0])) {
      continue;
    }
    const word = normalise(match[0]);
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

/**
 * Hedge words the output adds or drops, compared with the original, in the
 * order of `words`. Compares the original only: `allow` and `context` text is
 * not expected to appear in the output, so its hedges do not count.
 */
export function findHedgeChanges(
  output: string,
  original: string,
  words: readonly string[] = DEFAULT_HEDGE_WORDS,
): HedgeChange[] {
  const list = [...new Set(words.map(normalise))].filter((w) => w !== "");
  if (list.length === 0) {
    return [];
  }
  const pattern = hedgePattern(list);
  const inOriginal = countHedges(original, pattern);
  const inOutput = countHedges(output, pattern);
  return list.flatMap((word): HedgeChange[] => {
    const before = inOriginal.get(word) ?? 0;
    const after = inOutput.get(word) ?? 0;
    if (before === after) {
      return [];
    }
    return [
      {
        word,
        change: after > before ? "added" : "removed",
        inOriginal: before,
        inOutput: after,
      },
    ];
  });
}

/**
 * A finding line in the same shape as the fact precheck's hits, so failure
 * messages and the calibration report show it the same way: a soft hit says
 * "soft:", a hard one does not.
 */
export function describeHedgeChange(
  change: HedgeChange,
  severity: "hard" | "soft",
): string {
  const counts = `${change.inOriginal} in the original, ${change.inOutput} in the output`;
  const why =
    change.change === "added"
      ? "may weaken a firm statement"
      : "may turn a limit into a firm promise";
  return `${JSON.stringify(change.word)}: hedge word ${change.change}, ${counts} (${severity === "soft" ? "soft: " : ""}${why})`;
}

export interface HedgeCheck {
  /** hard: fail without the judge (strict mode). soft: the judge decides. */
  severity: "hard" | "soft";
  /** One line per hedge word added or removed; empty when nothing changed. */
  findings: string[];
}

/** The precheck in one call: resolved options in, finding lines out. */
export function checkHedgeWords(
  output: string,
  original: string,
  resolved: ResolvedHedgeWords,
): HedgeCheck {
  const severity = resolved.strict ? "hard" : "soft";
  return {
    severity,
    findings: findHedgeChanges(output, original, resolved.words).map((change) =>
      describeHedgeChange(change, severity),
    ),
  };
}

/** "adds or drops 2 hedge words": for a strict-mode failure reason. */
export function hedgeChangeSummary(count: number): string {
  return `adds or drops ${count} hedge word${count === 1 ? "" : "s"}`;
}

/** Appended to a failure reason that strict mode caused. */
export const STRICT_HEDGE_NOTE = "(hedgeWords.strict is on)";
