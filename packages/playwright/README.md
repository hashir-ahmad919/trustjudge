# @trustjudge/playwright

Playwright `expect()` matchers for testing AI-written text, from [trustjudge](https://github.com/hashir-ahmad919/trustjudge). Built for the "Enhance", "Improve" or "Rewrite with AI" button: check that the rewrite is faithful to what the user wrote, not just that it reads well. Works for web, mobile web and Electron, and accepts Locators as well as strings.

## Install

```sh
npm install --save-dev @trustjudge/core@beta @trustjudge/playwright@beta
```

Install with `@beta` while trustjudge is in beta: a plain install can give you an older beta. Requires Node 22 or later and `@playwright/test` 1.40 or later.

## Example

```ts
import { expect as baseExpect, test } from "@playwright/test";
import { AnthropicProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/playwright";

const expect = baseExpect.extend(
  createTrustjudgeMatchers({ provider: new AnthropicProvider() }), // needs ANTHROPIC_API_KEY
);

test("Enhance keeps the message faithful", async ({ page }) => {
  const field = page.getByRole("textbox", { name: "Message" });
  const original = await field.inputValue();

  await page.getByRole("button", { name: "Enhance" }).click();
  await baseExpect(field).not.toHaveValue(original); // wait for the AI first

  await expect(field).toBeWithinLengthOf(original, { maxRatio: 3 });
  await expect(field).toNotInventFactsFrom(original);
  await expect(field).toPreserveMeaningOf(original);
});
```

Free checks run before any judge call. A judge that errors or gives an unreadable answer fails the test (or skips it, if you choose), and never passes it. Whenever the judge is called, the full transcript is attached to the Playwright report.

## Status

Beta. `toNotInventFactsFrom` is calibrated as TRUSTED on claude-haiku-5-5. The other judged matchers are smoke-tested live with claude-haiku-5-5 but not calibrated.

## Privacy

The original text, the AI output and your rubric are sent to the judge provider you configure. Use test fixtures, not real user data, and a local model through Ollama for sensitive projects.

## Documentation

Every matcher, calibration and the judge providers are documented in the [main README](https://github.com/hashir-ahmad919/trustjudge#readme).
