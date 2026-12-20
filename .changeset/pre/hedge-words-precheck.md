---
"@trustjudge/core": minor
"@trustjudge/playwright": minor
"@trustjudge/vitest": minor
---

Hedge-word precheck for `toNotInventFactsFrom` and `toPreserveMeaningOf`. Hedge words such as "usually", "may" or "up to" are counted in the original and in the output. By default a hedge the rewrite adds or drops is listed in the verdict as a soft hit, and the judge still decides: "We cover water damage." rewritten as "We usually cover water damage." shows `"usually": hedge word added`, and "up to 14 days" rewritten as "14 days" shows `"up to": hedge word removed`. The judge prompts are unchanged, so no calibration goes stale.

With `hedgeWords: { strict: true }`, any added or removed hedge fails the test at the precheck, without a judge call.

The new `hedgeWords: { add, remove, strict }` option works per call or in the defaults passed to `createTrustjudgeMatchers`, for example `{ add: ["normally"], remove: ["may"] }`. Unlike other options, a per-call `hedgeWords` is merged with the defaults: `add` and `remove` lists combine, and `strict` comes from the call if it sets it, otherwise from the defaults. The default list is exported as `DEFAULT_HEDGE_WORDS`. Number approximators such as "about" are not on it, as the fact precheck covers them. New types: `HedgeWordsOptions`, `MeaningOptions` (the options of `toPreserveMeaningOf`) and `MatcherDefaults` (the adapter defaults). New helpers for adapter authors: `withMatcherDefaults` and `mergeHedgeWords`.
