# @trustjudge/vitest

`expect()` matchers for testing AI-written text in Vitest, from [trustjudge](https://github.com/hashir-ahmad919/trustjudge). Use it to test an "Enhance" or "Rewrite with AI" endpoint directly: check that the rewrite is faithful to what the user wrote, not just that it reads well.

## Install

```sh
npm install --save-dev @trustjudge/core@beta @trustjudge/vitest@beta
```

Install with `@beta` while trustjudge is in beta: a plain install can give you an older beta. Requires Node 22.12 or later (Vitest 5 needs it). Types are included for Vitest 5 and later.

## Example

```ts
// vitest.setup.ts (add it to setupFiles in vitest.config.ts)
import { expect } from "vitest";
import { AnthropicProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/vitest";

expect.extend(
  createTrustjudgeMatchers({ provider: new AnthropicProvider() }), // needs ANTHROPIC_API_KEY
);
```

```ts
// enhance.test.ts
const original = "pls send the invoice by friday";
const rewrite = await callEnhanceEndpoint(original);

await expect(rewrite).toNotInventFactsFrom(original);
await expect(rewrite).toPreserveMeaningOf(original);
```

Free checks run before any judge call. A judge that errors or gives an unreadable answer fails the test, and never passes it. The judge transcript is attached as a Vitest annotation. The matchers use the standard `expect.extend` API, so they should also work in Jest, but Jest is not tested yet.

## Status

Beta. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but not calibrated.

## Privacy

The original text, the AI output and your rubric are sent to the judge provider you configure. Use test fixtures, not real user data, and a local model through Ollama for sensitive projects.

## Documentation

Every matcher, calibration and the judge providers are documented in the [main README](https://github.com/hashir-ahmad919/trustjudge#readme).
