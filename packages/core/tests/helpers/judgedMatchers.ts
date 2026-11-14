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

export const ORIGINAL = "pls send the invoice by friday";
export const REWRITE = "Could you please send the invoice by Friday?";

export interface JudgedMatcherCase {
  matcher: string;
  promptId: string;
  promptVersion: string;
  /** Call the matcher on `output`, with its own argument filled in. */
  run: (output: string, options?: JudgeOptions) => Promise<Verdict>;
  /** Tagged sections the judge prompt must contain when output is REWRITE. */
  sends: string[];
}

/** Every matcher that calls the judge. Shared rules are tested against all of them. */
export const JUDGED_MATCHERS: JudgedMatcherCase[] = [
  {
    matcher: "toSatisfyRubric",
    promptId: "rubric",
    promptVersion: "2",
    run: (output, options) => toSatisfyRubric(output, "is polite", options),
    sends: [
      "<rubric>\nis polite\n</rubric>",
      `<text_to_evaluate>\n${REWRITE}\n</text_to_evaluate>`,
    ],
  },
  {
    matcher: "toPreserveMeaningOf",
    promptId: "preserve-meaning",
    promptVersion: "1",
    run: (output, options) => toPreserveMeaningOf(output, ORIGINAL, options),
    sends: [
      `<original>\n${ORIGINAL}\n</original>`,
      `<rewrite>\n${REWRITE}\n</rewrite>`,
    ],
  },
  {
    matcher: "toNotInventFactsFrom",
    promptId: "no-invented-facts",
    promptVersion: "2",
    run: (output, options) => toNotInventFactsFrom(output, ORIGINAL, options),
    sends: [
      `<original>\n${ORIGINAL}\n</original>`,
      `<rewrite>\n${REWRITE}\n</rewrite>`,
    ],
  },
  {
    matcher: "toKeepLanguageOf",
    promptId: "keep-language",
    promptVersion: "1",
    run: (output, options) => toKeepLanguageOf(output, ORIGINAL, options),
    sends: [
      `<original>\n${ORIGINAL}\n</original>`,
      `<rewrite>\n${REWRITE}\n</rewrite>`,
    ],
  },
  {
    matcher: "toMatchLocale",
    promptId: "locale",
    promptVersion: "1",
    run: (output, options) => toMatchLocale(output, "en-GB", options),
    sends: [
      "<locale>\nen-GB\n</locale>",
      `<text_to_evaluate>\n${REWRITE}\n</text_to_evaluate>`,
    ],
  },
  {
    matcher: "toMatchTone",
    promptId: "tone",
    promptVersion: "1",
    run: (output, options) => toMatchTone(output, "polite, not pushy", options),
    sends: [
      "<tone>\npolite, not pushy\n</tone>",
      `<text_to_evaluate>\n${REWRITE}\n</text_to_evaluate>`,
    ],
  },
];
