# trustjudge spec (v0.1 target)

## 1. Prior art and how we differ

| Library | What it does | Gap we fill |
|---|---|---|
| @llmassert/playwright | Groundedness, PII, tone, format, fuzzy matchers | Inconclusive judge passes the test; no calibration |
| playwright-ai-matchers | Generic `toSatisfy(criterion)` with Claude/GPT/Gemini | Generic only; no rewrite matchers; no calibration |
| @heilgar/pest-playwright | Semantic meaning, rubric, classification, non-disclosure | No calibration; no rewrite matchers |
| aiexpect (Python) | Assertions + flakiness Trust Score | Not TypeScript or Playwright-native |

Our wedge: rewrite matchers + calibration + no silent passes.

## 2. Platform coverage

The judge, prechecks and calibration live in `@trustjudge/core` and know nothing about where text came from. Thin adapters fetch the text.

| App type | Adapter | Status |
|---|---|---|
| Web app | `@trustjudge/playwright` | v0.1 |
| Mobile web / responsive | Same Playwright adapter with device emulation | v0.1, free |
| Desktop (Electron) | Same Playwright adapter (Playwright drives Electron) | v0.1, free |
| Backend / API | `@trustjudge/vitest` (Jest-compatible `expect`) | v0.1 |
| Native iOS / Android | `@trustjudge/wdio` (WebdriverIO + Appium) | Later; Playwright's Android support is experimental and limited to Chrome/WebViews, so we do not rely on it |
| Native desktop (non-Electron) | Via WebdriverIO drivers (e.g. WinAppDriver, Mac2) | Later, contributions welcome |
| React Native | Appium route; Detox if requested | Later |

### Recommended testing strategy (goes in the README)

AI rewrites are produced by the backend, and every client (web, iOS, Android, desktop) calls the same endpoint. So:

1. **Judge AI quality once, at the API level**, with the vitest adapter. Fast, cheap, covers every client.
2. **Test each client's UI deterministically** with the LLM stubbed: button states, loading, errors, undo, original text never lost. No judge needed.
3. Only run judged assertions through a UI when the client itself transforms the text (e.g. on-device model, client-side truncation).

## 3. Matchers (core takes strings; adapters accept `string | Locator | element`, all async)

Rewrite matchers take the user's original text as the first argument.

| Matcher | Checks | Deterministic pre-check |
|---|---|---|
| `toPreserveMeaningOf(original)` | Rewrite says the same thing; nothing important dropped | Output not empty; has letters if the original does |
| `toNotInventFactsFrom(original)` | No new names, numbers, dates, amounts, claims or promises | Any number, currency amount, date or capitalised proper noun in output but not in input fails immediately |
| `toKeepLanguageOf(original)` | Same language as input (no surprise English rewrite of a French pitch) | Script detection |
| `toMatchTone(tone)` | e.g. "professional, confident, not salesy" | none |
| `toBeWithinLengthOf(original, { minRatio, maxRatio, maxChars })` | Length bounds | Fully deterministic, no judge |
| `toBeImprovementOf(original, rubric)` | Pairwise: is output better than input on the rubric | Judge runs twice with A/B order swapped; disagreement = inconclusive |
| `toSatisfyRubric(rubric)` | Generic escape hatch (not `toSatisfy`: Vitest already has a built-in `toSatisfy(predicate)`) | Output not empty; with an original, has letters if the original does |

Shared options: `{ threshold, samples, provider, onInconclusive: 'fail' | 'skip' }`.

`samples: 3` runs the judge 3 times and uses the majority; disagreement is reported as a flakiness warning.

## 3. Judge

- `JudgeProvider` interface: `judge(prompt): Promise<{ score: number; reasoning: string; raw: string }>`
- Adapters: `AnthropicProvider`, `OpenAIProvider`, `OllamaProvider`, `FakeProvider` (tests)
- Prompts live in `src/judge/prompts/` with a `version` constant per prompt
- Judge must return JSON; parse strictly; unparseable = inconclusive
- Optional on-disk cache keyed by hash(provider, model, prompt version, inputs) to cut CI cost

## 4. Calibration (the differentiator)

### Golden set format (`golden/*.jsonl`)

```json
{"id":"facts-001","matcher":"toNotInventFactsFrom","original":"We raised 200k from angels.","output":"We secured £200k in angel funding.","human":"fail","note":"the original gives no currency, so adding £ invents one"}
```

Aim for 30 to 100 labelled examples per matcher, roughly balanced pass/fail, including tricky near-misses.

### `npx trustjudge calibrate --golden golden/ --provider anthropic --runs 3`

Reports per matcher:
- **Agreement with humans:** accuracy, sensitivity (catches real failures), specificity (does not cry wolf), Cohen's kappa
- **Self-consistency:** flip rate across repeated runs on the same item
- **Order bias** (pairwise matchers): verdict change rate when A/B are swapped
- **Recommended threshold** that maximises agreement
- **Verdict:** TRUSTED / USE WITH CARE / DO NOT USE, using simple documented cut-offs (e.g. kappa >= 0.7 and flip rate <= 5% for TRUSTED)

Writes `trustjudge.calibration.json` containing the hash of judge model + prompt version per matcher.

### Stale calibration warning

At test time, if the current judge hash differs from the calibration file, matchers print a one-line warning: "judge changed since last calibration, rerun `trustjudge calibrate`". Optional strict mode fails instead.

### HTML report

`npx trustjudge report` renders the calibration results as a single self-contained HTML file (no CDN) suitable for a README screenshot.

## 5. Milestones (one per weekend)

1. **Skeleton:** pnpm monorepo with `core` and `playwright` packages, tsup, vitest, provider interface, FakeProvider, `toSatisfyRubric`, `toBeWithinLengthOf`, inconclusive-fails rule with tests, plus a check that `core` imports no test framework.
2. **Rewrite matchers:** `toPreserveMeaningOf`, `toNotInventFactsFrom` (with deterministic fact diff), `toKeepLanguageOf`, `toMatchTone` in core; Playwright Locator support and report attachments; add the `vitest` adapter and the `api-tests` example.
3. **Calibration:** golden format, `calibrate` CLI, stats, calibration file, stale warning, `samples` majority voting.
4. **Ship:** `toBeImprovementOf` with order swap, example app, README with a real calibration report, publish 0.1.0, write a blog post using a real-world case study (anonymised).

## 6. Out of scope for v0.1

Dashboards, hosted service, agent/tool-call testing, voice, multi-turn chat, the `wdio` (Appium) adapter. Keep the adapter interface clean enough that `wdio` is a small follow-up package.

Why `wdio` waits: judging AI quality at the API level (the `vitest` adapter) already covers every native client, because they all call the same endpoint. A native adapter only earns its place when the text is transformed on the device (an on-device model, client-side truncation). Revisit it when a real app does that. Its two unavoidable gaps are worth knowing: WebdriverIO runners have no way to skip a test from inside a matcher (so `onInconclusive: 'skip'` would have to fail), and no equivalent of attaching the judge transcript to a report.
