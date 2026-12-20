# trustjudge

The command-line tool for [trustjudge](https://github.com/hashir-ahmad919/trustjudge). It checks an LLM judge against your human-labelled golden cases (`calibrate`) and turns the results into a self-contained HTML page (`report`).

This package only starts the CLI that ships in [`@trustjudge/core`](https://www.npmjs.com/package/@trustjudge/core), so `npx trustjudge` works without naming the scoped package.

## Usage

```sh
# Runs the judge on every golden case in golden/, 3 times each
npx trustjudge@beta calibrate --provider anthropic --runs 3

# A cheap smoke run first: 5 cases, 1 call each
npx trustjudge@beta calibrate --provider anthropic --limit 5 --runs 1

# trustjudge.calibration.json -> trustjudge.report.html (no judge calls)
npx trustjudge@beta report

# Every option
npx trustjudge@beta --help
```

Before any judge call, `calibrate` shows the plan (model and number of calls) and asks you to confirm. Calibration sends every golden case to the judge provider, so keep golden sets to fixtures, never real user data. Requires Node 22 or later.

## The matchers

The matchers themselves are not in this package. Install the one for your test framework:

- [`@trustjudge/playwright`](https://www.npmjs.com/package/@trustjudge/playwright) for web and Electron tests
- [`@trustjudge/vitest`](https://www.npmjs.com/package/@trustjudge/vitest) for API and backend tests (Jest-compatible)
- [`@trustjudge/core`](https://www.npmjs.com/package/@trustjudge/core) for any other framework

Golden sets, calibration and the report are documented in the [main README](https://github.com/hashir-ahmad919/trustjudge#readme).

## License

MIT
