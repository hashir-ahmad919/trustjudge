import { keepLanguagePrompt } from "../judge/prompts/keepLanguage";
import { noInventedFactsPrompt } from "../judge/prompts/noInventedFacts";
import { preserveMeaningPrompt } from "../judge/prompts/preserveMeaning";
import { improvementPrompt } from "../judge/prompts/improvement";
import { localePrompt } from "../judge/prompts/locale";
import { rubricPrompt } from "../judge/prompts/rubric";
import { tonePrompt } from "../judge/prompts/tone";
import type { JudgeRequest } from "../judge/provider";
import { toKeepLanguageOf } from "../matchers/toKeepLanguageOf";
import { toMatchTone } from "../matchers/toMatchTone";
import { toNotInventFactsFrom } from "../matchers/toNotInventFactsFrom";
import { toPreserveMeaningOf } from "../matchers/toPreserveMeaningOf";
import { toBeImprovementOf } from "../matchers/toBeImprovementOf";
import { toMatchLocale } from "../matchers/toMatchLocale";
import { toSatisfyRubric } from "../matchers/toSatisfyRubric";
import type { JudgeOptions } from "../options";
import type { Verdict } from "../verdict";
import {
  CALIBRATED_MATCHERS,
  type CalibratedMatcher,
  type GoldenCase,
} from "./golden";

/** What calibration needs to know about one matcher. */
export interface MatcherSpec {
  prompt: { id: string; version: string };
  /** The exact judge request the matcher sends for this case (for a pairwise matcher, the first order). */
  request(golden: GoldenCase): JudgeRequest;
  /**
   * Pairwise matchers only: the two requests, one per reading order. The
   * matcher asks both, and calibration must too.
   */
  requests?(golden: GoldenCase): {
    forward: JudgeRequest;
    swapped: JudgeRequest;
  };
  /** Run the real matcher on this case (prechecks included). */
  run(golden: GoldenCase, options: JudgeOptions): Promise<Verdict>;
}

/**
 * Calibration calls the judge directly, so it must send exactly what the
 * matcher sends. A unit test checks the two stay in step.
 */
export function matcherSpec(matcher: CalibratedMatcher): MatcherSpec {
  switch (matcher) {
    case "toPreserveMeaningOf":
      return {
        prompt: preserveMeaningPrompt,
        request: (g) =>
          preserveMeaningPrompt.build({
            original: argumentOf(g),
            output: g.output,
          }),
        run: (g, options) =>
          toPreserveMeaningOf(g.output, argumentOf(g), options),
      };
    case "toNotInventFactsFrom":
      return {
        prompt: noInventedFactsPrompt,
        request: (g) =>
          noInventedFactsPrompt.build({
            original: argumentOf(g),
            output: g.output,
            ...(g.context !== undefined && { context: g.context }),
          }),
        run: (g, options) =>
          toNotInventFactsFrom(g.output, argumentOf(g), {
            ...options,
            ...(g.context !== undefined && { context: g.context }),
          }),
      };
    case "toKeepLanguageOf":
      return {
        prompt: keepLanguagePrompt,
        request: (g) =>
          keepLanguagePrompt.build({
            original: argumentOf(g),
            output: g.output,
          }),
        run: (g, options) => toKeepLanguageOf(g.output, argumentOf(g), options),
      };
    case "toMatchTone":
      return {
        prompt: tonePrompt,
        request: (g) =>
          tonePrompt.build({ tone: argumentOf(g), output: g.output }),
        run: (g, options) => toMatchTone(g.output, argumentOf(g), options),
      };
    case "toBeImprovementOf":
      return {
        prompt: improvementPrompt,
        request: (g) => pair(g).forward,
        requests: (g) => pair(g),
        run: (g, options) =>
          toBeImprovementOf(g.output, g.original ?? "", argumentOf(g), {
            ...options,
            ...(g.rubricId !== undefined && { rubricId: g.rubricId }),
          }),
      };
    case "toMatchLocale":
      return {
        prompt: localePrompt,
        request: (g) =>
          localePrompt.build({ locale: argumentOf(g), output: g.output }),
        run: (g, options) => toMatchLocale(g.output, argumentOf(g), options),
      };
    case "toSatisfyRubric":
      // The original is optional context for a rubric.
      return {
        prompt: rubricPrompt,
        request: (g) =>
          rubricPrompt.build({
            rubric: argumentOf(g),
            output: g.output,
            ...(g.original !== undefined && { original: g.original }),
          }),
        run: (g, options) =>
          toSatisfyRubric(g.output, argumentOf(g), {
            ...options,
            ...(g.original !== undefined && { original: g.original }),
            ...(g.rubricId !== undefined && { rubricId: g.rubricId }),
          }),
      };
  }
}

/** Both reading orders of a pairwise case. */
function pair(g: GoldenCase) {
  const input = {
    original: g.original ?? "",
    output: g.output,
    rubric: argumentOf(g),
  };
  return {
    forward: improvementPrompt.build({ ...input, order: "original-first" }),
    swapped: improvementPrompt.build({ ...input, order: "output-first" }),
  };
}

/** The matcher's own argument (original, tone or rubric). The golden loader guarantees it is set. */
function argumentOf(golden: GoldenCase): string {
  return golden[CALIBRATED_MATCHERS[golden.matcher]] ?? "";
}
