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
import type {} from "vitest";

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

/** The matchers as they appear on `expect(text)`. All are async: always `await` them. */
export interface TrustjudgeMatchers {
  toSatisfyRubric(rubric: string, options?: RubricOptions): Promise<void>;
  toPreserveMeaningOf(
    original: string,
    options?: MeaningOptions,
  ): Promise<void>;
  toNotInventFactsFrom(original: string, options?: FactOptions): Promise<void>;
  toKeepLanguageOf(original: string, options?: JudgeOptions): Promise<void>;
  toBeImprovementOf(
    original: string,
    rubric: string,
    options?: ImprovementOptions,
  ): Promise<void>;
  toMatchLocale(locale: string, options?: LocaleOptions): Promise<void>;
  toMatchTone(tone: string, options?: JudgeOptions): Promise<void>;
  toBeWithinLengthOf(original: string, options: LengthOptions): Promise<void>;
}

// Teach Vitest's types about the matchers, so `expect(text).toMatchTone(...)`
// type-checks once you have called expect.extend(). Written for Vitest 5,
// whose Matchers interface takes exactly these type parameters. TypeScript
// only merges interfaces whose type parameters match, so R and T must be
// declared even though we do not use them.
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */
declare module "vitest" {
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    T = unknown,
  > extends TrustjudgeMatchers {}
}
/* eslint-enable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */

/**
 * The parts of the matcher context we use. Vitest passes the running test as
 * `task`; Jest does not, so everything Vitest-specific is optional.
 */
interface MatcherContext {
  isNot: boolean;
  task?: { context?: VitestTestContext };
}

interface VitestTestContext {
  skip(note?: string): never;
  annotate(
    message: string,
    type?: string,
    attachment?: { body?: string; contentType?: string },
  ): Promise<unknown>;
}

interface MatcherResult {
  pass: boolean;
  message: () => string;
}

/**
 * Build the trustjudge matchers for `expect.extend`, with defaults (usually
 * the judge provider) that apply to every call. Per-call options override them.
 *
 * @example
 * // vitest.setup.ts
 * import { expect } from "vitest";
 * import { createTrustjudgeMatchers } from "@trustjudge/vitest";
 *
 * expect.extend(createTrustjudgeMatchers({ provider: myJudgeProvider }));
 *
 * // enhance.test.ts
 * const rewrite = await callEnhanceEndpoint(original);
 * await expect(rewrite).toPreserveMeaningOf(original);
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
  if (typeof received !== "string") {
    throw new TrustjudgeUsageError(
      `${matcher}: expected the AI output as a string, got ${received === null ? "null" : typeof received}. ` +
        "For an HTTP response, pass the text field, e.g. expect(body.rewrite).",
    );
  }
  const verdict = await run(received);
  const testContext = context.task?.context;
  await annotateTranscript(testContext, verdict);
  // Warnings (stale calibration, judge samples that disagreed) do not fail the
  // test, so put them where a passing test can still show them.
  for (const warning of verdict.warnings ?? []) {
    await testContext?.annotate(warning, "trustjudge:warning");
  }
  return toMatcherResult(verdict, testContext);
}

/**
 * Design rule 3: attach the full judge transcript to the test as a Vitest
 * annotation whenever the judge was called. Reporters (JSON, HTML, the UI)
 * show it. Not available in Jest, where this is a no-op.
 */
async function annotateTranscript(
  testContext: VitestTestContext | undefined,
  verdict: Verdict,
): Promise<void> {
  if (!testContext || !verdict.judge) {
    return;
  }
  const score =
    verdict.score === undefined ? "" : `, score ${verdict.score.toFixed(2)}`;
  await testContext.annotate(
    `trustjudge ${verdict.matcher}: ${verdict.status}${score}`,
    "trustjudge:transcript",
    { body: JSON.stringify(verdict, null, 2), contentType: "application/json" },
  );
}

async function toMatcherResult(
  verdict: Verdict,
  testContext: VitestTestContext | undefined,
): Promise<MatcherResult> {
  switch (verdict.outcome) {
    case "pass":
      return { pass: true, message: () => formatVerdict(verdict) };
    case "fail":
      return { pass: false, message: () => formatVerdict(verdict) };
    case "skip":
      if (testContext) {
        // onInconclusive: "skip". Annotate, then stop the test as skipped (never green).
        await testContext.annotate(
          `${verdict.matcher}: ${verdict.reason}`,
          "trustjudge:inconclusive",
        );
        testContext.skip(
          `trustjudge ${verdict.matcher} was inconclusive: ${verdict.reason}`,
        );
      }
      // No way to skip from inside a matcher here (e.g. Jest). Report a
      // failure, never a pass.
      return {
        pass: false,
        message: () =>
          `${formatVerdict(verdict)}\n\nThis test runner cannot skip a test from inside a matcher, so onInconclusive: 'skip' is reported as a failure.`,
      };
  }
}
