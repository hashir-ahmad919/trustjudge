# Project brief for Claude Code

Working name: `trustjudge` (placeholder; check npm availability before publishing).

## What this is

An open-source TypeScript library of Playwright `expect()` matchers for testing AI-generated text, built around two things existing libraries do not do:

1. **Rewrite matchers** for the "AI enhance / improve / rewrite" button pattern found in SaaS forms. The input is the user's original text, the output is the AI's rewrite. We check the rewrite is faithful, not just "good".
2. **Judge calibration.** Every LLM judge is treated as a measuring instrument that must be checked against human labels and against itself before its verdicts are trusted.

Positioning line: *the Playwright library for testing AI enhance buttons, with a judge you can actually trust.*

## Who I am and how to work with me

- I am a QA engineer (Playwright, test IDs, CI). I am newer to backend and library authoring, so explain design decisions briefly as you go, like a good lead would to an intern.
- Work in small steps. After each step: run the unit tests, show me what changed, and wait for a go-ahead before starting the next milestone.
- Never use em dashes in code comments, docs or README text.
- Prefer boring, well-known tools over clever ones.

## Non-negotiable design rules

1. **No silent passes.** If the judge errors, times out or returns unparseable output, the default outcome is FAIL with a clear "inconclusive" reason. Users may opt into `onInconclusive: 'skip'` (test is annotated, never green). There is no option that turns inconclusive into a pass.
2. **Cheap checks first.** Each matcher runs deterministic pre-checks before calling an LLM (empty output, length bounds, numbers or dates that appear in the output but not the input, etc.). If a deterministic check fails, do not spend tokens on the judge.
3. **Every verdict explains itself.** Failures show: matcher, score, threshold, judge model, judge reasoning, and the input/output (truncated sensibly). Attach the full judge transcript to the Playwright report via `testInfo.attach`.
4. **Judge is pluggable.** Provider interface with adapters for Anthropic, OpenAI and Ollama (local, free). Tests in this repo use a `FakeProvider`, never a real API.
5. **Reproducibility.** Judge prompts are versioned. A hash of (judge model + prompt version + matcher) is recorded with every calibration so we can detect stale calibration.
6. **Privacy.** Docs must warn that matcher inputs are sent to the judge provider. Recommend test fixtures, not real user data, and Ollama for sensitive projects.

## Architecture rule: core plus thin adapters

The library must work for web, desktop and native mobile apps, so the "brain" is kept separate from the "hands":

- **`@trustjudge/core`** holds everything valuable: matcher logic, deterministic prechecks, judge providers, prompts, calibration, CLI. It takes plain strings in and returns verdicts out.
- **Adapters** only fetch text from a platform (a Playwright Locator, an Appium element, an API response) and wire matchers into that framework's `expect`.

Hard rule: **`core` must never import Playwright, WebdriverIO, Vitest or any test framework.** Add a lint rule or a unit test that enforces this. If a feature seems to need a framework inside core, stop and ask me.

## Tech stack

- TypeScript, strict mode
- Monorepo with `pnpm` workspaces
- Peer dependencies live on the adapter packages only (e.g. `@playwright/test` >= 1.40 on the Playwright adapter)
- Build: `tsup`; unit tests: `vitest`; lint: `eslint` + `prettier`
- Releases: `changesets` (each package versioned independently)
- Node 22+ for the published packages (22.12+ for `@trustjudge/vitest`, as Vitest 5 needs); the repo itself needs 22.18+

## Repo layout (target)

```
packages/
  core/
    src/
      matchers/      one file per matcher, framework-free (string in, verdict out)
      prechecks/     deterministic checks shared by matchers
      judge/         provider interface, adapters, prompt templates (versioned)
      calibration/   golden set loader, stats, report generation
      cli/           `trustjudge calibrate`, `trustjudge report`
    tests/           vitest unit tests with FakeProvider
  playwright/        web + Electron: expect.extend, Locator support, report attachments
  vitest/            plain expect() matchers for API / backend tests (Jest-compatible)
  wdio/              LATER: WebdriverIO + Appium for native iOS/Android
examples/
  web-enhance-demo/  tiny web app with an "Enhance" button + Playwright specs
  api-tests/         calling an enhance endpoint directly with the vitest adapter
golden/              example golden set (JSONL)
```

See `SPEC.md` for the matcher list, calibration design and milestones.
