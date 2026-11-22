# @trustjudge/core

The framework-free core of [trustjudge](https://github.com/hashir-ahmad919/trustjudge): matchers for AI-written text, free deterministic prechecks, LLM judge providers, judge calibration and the `trustjudge` CLI. Plain strings in, verdicts out.

Most projects install an adapter instead, which brings this package with it: [`@trustjudge/playwright`](https://www.npmjs.com/package/@trustjudge/playwright) for web and Electron tests, or [`@trustjudge/vitest`](https://www.npmjs.com/package/@trustjudge/vitest) for API tests. Use core directly with another test framework, or to calibrate a judge with the CLI.

## Install

```sh
npm install --save-dev @trustjudge/core@beta
```

Install with `@beta` while trustjudge is in beta: a plain install can give you an older beta. Requires Node 22 or later.

## Example

```ts
import {
  AnthropicProvider,
  formatVerdict,
  toNotInventFactsFrom,
} from "@trustjudge/core";

const judge = new AnthropicProvider({ model: "claude-haiku-5-5" }); // needs ANTHROPIC_API_KEY

const verdict = await toNotInventFactsFrom(
  "Could you please send the invoice by Friday?", // the AI's rewrite
  "pls send the invoice by friday", // the user's original
  { provider: judge },
);
if (verdict.outcome !== "pass") {
  throw new Error(formatVerdict(verdict));
}
```

Free checks run first, so an invented amount or date fails without a judge call. If the judge errors, times out or gives an unreadable answer, the verdict is inconclusive and counts as a failure: nothing passes silently.

## Status

Beta. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but not calibrated. The OpenAI and Ollama providers are experimental.

## Privacy

The texts you check are sent to the judge provider you configure. Use test fixtures, not real user data, and a local model through Ollama for sensitive projects.

## Documentation

Matchers, calibration, judge providers and the CLI are documented in the [main README](https://github.com/hashir-ahmad919/trustjudge#readme).
