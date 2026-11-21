---
"@trustjudge/core": minor
"@trustjudge/playwright": minor
"@trustjudge/vitest": minor
---

First public beta.

- Rewrite matchers for AI "enhance" buttons: `toNotInventFactsFrom`, `toPreserveMeaningOf`, `toKeepLanguageOf`, `toMatchTone`, `toMatchLocale`, `toBeImprovementOf` and `toBeWithinLengthOf`, plus `toSatisfyRubric`.
- Free deterministic prechecks run before any judge call. A judge that errors, times out or gives an unreadable answer is inconclusive, which fails the test (or skips it with `onInconclusive: "skip"`) and never passes it.
- Judge providers for Anthropic, OpenAI (experimental) and Ollama (experimental). `AnthropicProvider` takes an optional `effort`, which is part of the judge hash.
- Judge calibration with `trustjudge calibrate` and an HTML report. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but uncalibrated.
- Requires Node 22 or later (22.12 or later for `@trustjudge/vitest`).
