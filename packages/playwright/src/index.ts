import { test, type Locator } from "@playwright/test";
import {
  assertNotNegated,
  formatVerdict,
  toBeImprovementOf as coreToBeImprovementOf,
  toBeWithinLengthOf as coreToBeWithinLengthOf,
  toKeepLanguageOf as coreToKeepLanguageOf,
  toMatchLocale as coreToMatchLocale,
  toMatchTone as coreToMatchTone,
  toNotInventFactsFrom as coreToNotInventFactsFrom,
  toPreserveMeaningOf as coreToPreserveMeaningOf,
  toSatisfyRubric as coreToSatisfyRubric,
  TrustjudgeUsageError,
  withMatcherDefaults,
  type FactOptions,
  type JudgeOptions,
  type LengthOptions,
  type ImprovementOptions,
  type LocaleOptions,
  type MatcherDefaults,
  type MeaningOptions,
  type RubricOptions,
  type Verdict,
} from "@trustjudge/core";

export type {
  CalibrationCheckOptions,
  FactOptions,
  HedgeWordsOptions,
  JudgeOptions,
  LengthOptions,
  ImprovementOptions,
  LocaleOptions,
  MatcherDefaults,
  MeaningOptions,
  RubricOptions,
  Verdict,
} from "@trustjudge/core";

/**
 * The parts of Playwright's matcher context we use. Declared here (rather than
 * imported) so we work across every @playwright/test version from 1.40 up.
 */
interface MatcherContext {
  isNot: boolean;
}

interface MatcherResult {
  pass: boolean;
  message: () => string;
  name: string;
}

/**
 * Build the trustjudge matchers, with defaults (usually the judge provider)
 * that apply to every call. Per-call options override the defaults.
 *
 * Every matcher accepts the AI output as a string or as a Locator. A Locator
 * is read once, so wait for the AI to finish before asserting.
 *
 * @example
 * import { expect as baseExpect } from "@playwright/test";
 * import { createTrustjudgeMatchers } from "@trustjudge/playwright";
 *
 * export const expect = baseExpect.extend(
 *   createTrustjudgeMatchers({ provider: myJudgeProvider }),
 * );
 *
 * await expect(page.getByRole("textbox")).toPreserveMeaningOf(original);
 */
export function createTrustjudgeMatchers(defaults: MatcherDefaults = {}) {
  return {
    toSatisfyRubric(
      this: MatcherContext,
      received: unknown,
      rubric: string,
      options?: RubricOptions,
    ): Promise<MatcherResult> {
      return check(this, "toSatisfyRubric", received, (output) =>
        coreToSatisfyRubric(output, rubric, { ...defaults, ...options }),
      );
    },

    toPreserveMeaningOf(
      this: MatcherContext,
      received: unknown,
      original: string,
      options?: MeaningOptions,
    ): Promise<MatcherResult> {
      return check(this, "toPreserveMeaningOf", received, (output) =>
        coreToPreserveMeaningOf(
          output,
          original,
          withMatcherDefaults(defaults, options),
        ),
      );
    },

    toNotInventFactsFrom(
      this: MatcherContext,
      received: unknown,
      original: string,
      options?: FactOptions,
    ): Promise<MatcherResult> {
      return check(this, "toNotInventFactsFrom", received, (output) =>
        coreToNotInventFactsFrom(
          output,
          original,
          withMatcherDefaults(defaults, options),
        ),
      );
    },

    toKeepLanguageOf(
      this: MatcherContext,
      received: unknown,
      original: string,
      options?: JudgeOptions,
    ): Promise<MatcherResult> {
      return check(this, "toKeepLanguageOf", received, (output) =>
        coreToKeepLanguageOf(output, original, { ...defaults, ...options }),
      );
    },

    toBeImprovementOf(
      this: MatcherContext,
      received: unknown,
      original: string,
      rubric: string,
      options?: ImprovementOptions,
    ): Promise<MatcherResult> {
      return check(this, "toBeImprovementOf", received, (output) =>
        coreToBeImprovementOf(output, original, rubric, {
          ...defaults,
          ...options,
        }),
      );
    },

    toMatchLocale(
      this: MatcherContext,
      received: unknown,
      locale: string,
      options?: LocaleOptions,
    ): Promise<MatcherResult> {
      return check(this, "toMatchLocale", received, (output) =>
        coreToMatchLocale(output, locale, { ...defaults, ...options }),
      );
    },

    toMatchTone(
      this: MatcherContext,
      received: unknown,
      tone: string,
      options?: JudgeOptions,
    ): Promise<MatcherResult> {
      return check(this, "toMatchTone", received, (output) =>
        coreToMatchTone(output, tone, { ...defaults, ...options }),
      );
    },

    toBeWithinLengthOf(
      this: MatcherContext,
      received: unknown,
      original: string,
      options: LengthOptions,
    ): Promise<MatcherResult> {
      return check(this, "toBeWithinLengthOf", received, (output) =>
        coreToBeWithinLengthOf(output, original, options),
      );
    },
  };
}

/** The steps every matcher shares: refuse .not, read the text, run core, report. */
async function check(
  context: MatcherContext,
  matcher: string,
  received: unknown,
  run: (output: string) => Verdict | Promise<Verdict>,
): Promise<MatcherResult> {
  assertNotNegated(context.isNot, matcher);
  const output = await readText(received, matcher);
  const verdict = await run(output);
  await attachTranscript(verdict);
  annotateWarnings(verdict);
  return toMatcherResult(verdict);
}

/**
 * A warning (stale calibration, judge samples that disagreed) does not fail
 * the test, so put it on the report where a passing test can still show it.
 */
function annotateWarnings(verdict: Verdict): void {
  for (const warning of verdict.warnings ?? []) {
    test
      .info()
      .annotations.push({ type: "trustjudge:warning", description: warning });
  }
}

/** Get the AI output text from whatever the test passed to expect(). */
function readText(received: unknown, matcher: string): Promise<string> {
  if (typeof received === "string") {
    return Promise.resolve(received);
  }
  if (isLocator(received)) {
    return readLocatorText(received);
  }
  return Promise.reject(
    new TrustjudgeUsageError(
      `${matcher}: expected the AI output as a string or a Playwright Locator, got ${received === null ? "null" : typeof received}`,
    ),
  );
}

function isLocator(value: unknown): value is Locator {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Locator).evaluate === "function" &&
    typeof (value as Locator).inputValue === "function"
  );
}

/**
 * Inputs and textareas (where an "Enhance" button usually writes) keep their
 * text in `value`. Everything else, including contenteditable rich-text
 * editors, is read as rendered text. Works the same in Electron.
 */
function readLocatorText(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement
    ) {
      return element.value;
    }
    return element instanceof HTMLElement
      ? element.innerText
      : (element.textContent ?? "");
  });
}

/**
 * Design rule 3: attach the full judge transcript (prompt, raw reply, parsed
 * score, inputs) to the Playwright report whenever the judge was called,
 * pass or fail, so any verdict can be audited later.
 */
async function attachTranscript(verdict: Verdict): Promise<void> {
  if (!verdict.judge) {
    return;
  }
  await test.info().attach(`trustjudge-${verdict.matcher}.json`, {
    body: JSON.stringify(verdict, null, 2),
    contentType: "application/json",
  });
}

function toMatcherResult(verdict: Verdict): MatcherResult {
  const result = {
    name: verdict.matcher,
    message: () => formatVerdict(verdict),
  };

  switch (verdict.outcome) {
    case "pass":
      return { ...result, pass: true };
    case "fail":
      return { ...result, pass: false };
    case "skip": {
      // onInconclusive: "skip". Annotate, then stop the test as skipped (never green).
      const info = test.info();
      info.annotations.push({
        type: "trustjudge:inconclusive",
        description: `${verdict.matcher}: ${verdict.reason}`,
      });
      info.skip(
        true,
        `trustjudge ${verdict.matcher} was inconclusive: ${verdict.reason}`,
      );
      // info.skip() throws, so this line is never reached. It is here so that,
      // if Playwright ever changed that behaviour, the result would be a failure.
      return { ...result, pass: false };
    }
  }
}
