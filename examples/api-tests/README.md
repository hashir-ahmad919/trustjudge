# Example: testing an enhance endpoint at the API level

This example calls an "AI enhance" HTTP endpoint directly and checks the rewrite with `@trustjudge/vitest`.

Why the API level? Every client (web, iOS, Android, desktop) calls the same endpoint, so judging AI quality here covers all of them, quickly and cheaply. Your UI tests can then stub the endpoint and stay deterministic.

## Files

- `src/server.ts`: a tiny `POST /enhance` server, standing in for your backend.
- `src/enhance.ts`: canned rewrites, standing in for the LLM call.
- `tests/setup.ts`: registers the matchers with a judge provider.
- `tests/enhance.test.ts`: the tests.

## Run it

From the repo root:

```sh
pnpm build
pnpm --filter example-api-tests test
```

## About the judge

The example uses a `FakeProvider` that always agrees, so it runs offline and for free. That means the judged checks (`toPreserveMeaningOf`, `toMatchTone`, ...) only show the wiring here. The deterministic prechecks are real, which is why the last test can catch an invented statistic without any judge.

Matcher inputs are sent to the judge provider you configure. Use test fixtures, not real user data, and prefer a local Ollama model for anything sensitive.
