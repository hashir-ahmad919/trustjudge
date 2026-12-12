# Contributing

Thanks for helping. Bug reports, golden cases and fixes are all welcome.

## Setup and tests

You need Node 22.18+ and pnpm. The Playwright adapter tests also need Chromium.

```sh
pnpm install
pnpm --filter @trustjudge/playwright exec playwright install chromium
pnpm test               # builds, then runs every package's tests and the examples
pnpm check              # what CI runs: build, lint, Prettier, typecheck, tests
pnpm smoke:consumer     # pack the packages and use them from a fresh npm project
pnpm trustjudge --help  # the CLI from this checkout
```

Tests never call a real model: they use `FakeProvider`. A few rules that the tests and lint enforce:

- `@trustjudge/core` never imports Playwright, Vitest or any other test framework. Framework code lives in the adapter packages.
- No silent passes. A judge that errors, times out or gives an unusable answer makes the matcher fail (or skip, if asked), never pass.
- Cheap checks first. A matcher runs its free deterministic checks before it spends a judge call.

For a change users will notice, add a changeset with `pnpm changeset`. Prettier formats the code; please write docs and comments in plain English, without em dashes.

## Golden sets

A golden set is a `.jsonl` file of cases, each with a `human` label: the verdict a correct matcher should reach. The format is in the [README](README.md#calibrating-your-own-judge).

- `golden/*.jsonl` (the top level) is the main set. A default `trustjudge calibrate` reads only these files, and they back the published verdict.
- Subfolders such as `golden/adversarial` and `golden/insurance` hold extra sets. They stay out of the default calibration on purpose; calibrate them with `--golden <folder> --out <file>`.
- Every case is fiction: invented text and invented companies. Never use real user data, real customer records or text from a product you do not own.
- Every label has a `note` saying why.

### Label before you look at the judge

Write and label your cases **before** any judge run. If you see the judge's verdict first, it sways your label, and the calibration ends up measuring the judge against itself. The labelling sheet keeps you blind:

```sh
pnpm labels:export --file golden/<set>/<set>.jsonl              # writes <set>.labels.csv (gitignored)
pnpm labels:merge --file golden/<set>/<set>.jsonl --dry-run     # checks the filled-in sheet, changes nothing
pnpm labels:merge --file golden/<set>/<set>.jsonl               # writes human and note back into the .jsonl
```

Fill in `human` (`pass` or `fail`) and `note` in any spreadsheet. Rows are matched by id and only those two columns are read back, so the case texts cannot be damaged by the spreadsheet. Without `--file`, the commands work on `golden/adversarial`.

Once a set is labelled, keep the labels. If the judge disagrees, report the disagreement; do not change the label to fit the judge.

## Live runs cost money

Commands that call a real model need an API key and always offer a free dry run first:

```sh
pnpm live:adversarial --dry-run     # shows which cases reach the judge and how many calls a live run makes
pnpm trustjudge calibrate --provider anthropic --golden golden/<set> --out <set>.json   # asks before it calls
```

Calibration sends every golden case to the provider you choose. For anything sensitive, use a local model through Ollama.

## Reporting a judge mistake

If a judge passed text it should have failed, or the reverse, open a ["Judge got this wrong" issue](https://github.com/hashir-ahmad919/trustjudge/issues/new?template=judge-got-it-wrong.yml). Include the original, the output, your label and why. These reports become new golden cases.
