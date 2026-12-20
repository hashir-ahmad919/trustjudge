# @trustjudge/core

## 0.1.0-beta.1

### Minor Changes

- a4b6354: Hedge-word precheck for `toNotInventFactsFrom` and `toPreserveMeaningOf`. Hedge words such as "usually", "may" or "up to" are counted in the original and in the output. By default a hedge the rewrite adds or drops is listed in the verdict as a soft hit, and the judge still decides: "We cover water damage." rewritten as "We usually cover water damage." shows `"usually": hedge word added`, and "up to 14 days" rewritten as "14 days" shows `"up to": hedge word removed`. The judge prompts are unchanged, so no calibration goes stale.

  With `hedgeWords: { strict: true }`, any added or removed hedge fails the test at the precheck, without a judge call.

  The new `hedgeWords: { add, remove, strict }` option works per call or in the defaults passed to `createTrustjudgeMatchers`, for example `{ add: ["normally"], remove: ["may"] }`. Unlike other options, a per-call `hedgeWords` is merged with the defaults: `add` and `remove` lists combine, and `strict` comes from the call if it sets it, otherwise from the defaults. The default list is exported as `DEFAULT_HEDGE_WORDS`. Number approximators such as "about" are not on it, as the fact precheck covers them. New types: `HedgeWordsOptions`, `MeaningOptions` (the options of `toPreserveMeaningOf`) and `MatcherDefaults` (the adapter defaults). New helpers for adapter authors: `withMatcherDefaults` and `mergeHedgeWords`.

### Patch Changes

- bb18d66: Neutral examples in two doc comments: `toSatisfyRubric`'s `original` option and the locale checks. No change to behaviour or to any judge prompt.
- 14ab671: `toNotInventFactsFrom`: a year counted from "last year" or "next year" is now a soft precheck hit when the original or `context` gives the year to count from. "We launched last year." rewritten as "We launched in 2025." with `context: "This text was written in November 2026."` used to fail at the precheck; now the judge decides, and it sees the context. Without a year to count from, it still fails at the precheck.

## 0.1.0-beta.0

### Minor Changes

- 49ed26b: First public beta.

  - Rewrite matchers for AI "enhance" buttons: `toNotInventFactsFrom`, `toPreserveMeaningOf`, `toKeepLanguageOf`, `toMatchTone`, `toMatchLocale`, `toBeImprovementOf` and `toBeWithinLengthOf`, plus `toSatisfyRubric`.
  - Free deterministic prechecks run before any judge call. A judge that errors, times out or gives an unreadable answer is inconclusive, which fails the test (or skips it with `onInconclusive: "skip"`) and never passes it.
  - Judge prompts put each text in a data block whose tags carry a per-request marker the text does not contain, so an AI output cannot close its block and plant a second rubric, original or context. Tested against 43 hand-labelled adversarial cases.
  - Judge providers for Anthropic, OpenAI (experimental) and Ollama (experimental). `AnthropicProvider` takes an optional `effort`, which is part of the judge hash.
  - Judge calibration with `trustjudge calibrate` and an HTML report. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but uncalibrated.
  - Requires Node 22 or later (22.12 or later for `@trustjudge/vitest`).
