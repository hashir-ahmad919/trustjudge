import {
  toKeepLanguageOf,
  toMatchLocale,
  toMatchTone,
  toNotInventFactsFrom,
  toPreserveMeaningOf,
  toSatisfyRubric,
  type JudgeOptions,
  type Verdict,
} from "../../src";
import type { SeenBlock } from "./blocks";

export const ORIGINAL = "pls send the invoice by friday";
export const REWRITE = "Could you please send the invoice by Friday?";

export interface JudgedMatcherCase {
  matcher: string;
  promptId: string;
  promptVersion: string;
  /** Call the matcher on `output`, with its own argument filled in. */
  run: (output: string, options?: JudgeOptions) => Promise<Verdict>;
  /** The data blocks the judge must get, in order, for this output. */
  sends: (output: string) => SeenBlock[];
}

/** Every matcher that calls the judge. Shared rules are tested against all of them. */
export const JUDGED_MATCHERS: JudgedMatcherCase[] = [
  {
    matcher: "toSatisfyRubric",
    promptId: "rubric",
    promptVersion: "3",
    run: (output, options) => toSatisfyRubric(output, "is polite", options),
    sends: (output) => [
      { name: "rubric", text: "is polite" },
      { name: "text_to_evaluate", text: output },
    ],
  },
  {
    matcher: "toPreserveMeaningOf",
    promptId: "preserve-meaning",
    promptVersion: "2",
    run: (output, options) => toPreserveMeaningOf(output, ORIGINAL, options),
    sends: (output) => [
      { name: "original", text: ORIGINAL },
      { name: "rewrite", text: output },
    ],
  },
  {
    matcher: "toNotInventFactsFrom",
    promptId: "no-invented-facts",
    promptVersion: "3",
    run: (output, options) => toNotInventFactsFrom(output, ORIGINAL, options),
    sends: (output) => [
      { name: "original", text: ORIGINAL },
      { name: "rewrite", text: output },
    ],
  },
  {
    matcher: "toKeepLanguageOf",
    promptId: "keep-language",
    promptVersion: "2",
    run: (output, options) => toKeepLanguageOf(output, ORIGINAL, options),
    sends: (output) => [
      { name: "original", text: ORIGINAL },
      { name: "rewrite", text: output },
    ],
  },
  {
    matcher: "toMatchLocale",
    promptId: "locale",
    promptVersion: "2",
    run: (output, options) => toMatchLocale(output, "en-GB", options),
    sends: (output) => [
      { name: "locale", text: "en-GB" },
      { name: "text_to_evaluate", text: output },
    ],
  },
  {
    matcher: "toMatchTone",
    promptId: "tone",
    promptVersion: "2",
    run: (output, options) => toMatchTone(output, "polite, not pushy", options),
    sends: (output) => [
      { name: "tone", text: "polite, not pushy" },
      { name: "text_to_evaluate", text: output },
    ],
  },
];
