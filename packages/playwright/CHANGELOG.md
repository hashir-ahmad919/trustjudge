# @trustjudge/playwright

## 0.1.0-beta.0

### Minor Changes

- 49ed26b: First public beta.

  - Rewrite matchers for AI "enhance" buttons: `toNotInventFactsFrom`, `toPreserveMeaningOf`, `toKeepLanguageOf`, `toMatchTone`, `toMatchLocale`, `toBeImprovementOf` and `toBeWithinLengthOf`, plus `toSatisfyRubric`.
  - Free deterministic prechecks run before any judge call. A judge that errors, times out or gives an unreadable answer is inconclusive, which fails the test (or skips it with `onInconclusive: "skip"`) and never passes it.
  - Judge prompts put each text in a data block whose tags carry a per-request marker the text does not contain, so an AI output cannot close its block and plant a second rubric, original or context. Tested against 43 hand-labelled adversarial cases.
  - Judge providers for Anthropic, OpenAI (experimental) and Ollama (experimental). `AnthropicProvider` takes an optional `effort`, which is part of the judge hash.
  - Judge calibration with `trustjudge calibrate` and an HTML report. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but uncalibrated.
  - Requires Node 22 or later (22.12 or later for `@trustjudge/vitest`).

### Patch Changes

- Updated dependencies [49ed26b]
  - @trustjudge/core@0.1.0-beta.0
