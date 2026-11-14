import { test, type Page } from "@playwright/test";
import { FakeProvider } from "@trustjudge/core";
import { LONG_INPUT, LONG_REWRITE } from "../enhance.ts";
import { expect } from "./judge";

// LAYER 2: judged assertions through the UI, against the real backend (the
// canned one in server.ts).
//
// The README's strategy is to judge AI quality once, at the API level, and to
// judge through a UI only when the CLIENT itself transforms the text. This
// page does: it shortens a long rewrite to 280 characters. So these specs
// read what the user actually ends up seeing in the textarea.

async function enhanceThroughUi(page: Page, text: string) {
  await page.goto("/");
  const field = page.getByLabel("Message");
  await field.fill(text);
  await page.getByRole("button", { name: "Enhance" }).click();
  // trustjudge reads the Locator once and does not retry, so wait for the AI
  // to finish with a normal Playwright assertion first.
  await expect(field).not.toHaveValue(text);
  return field;
}

test("the rewrite the user sees is faithful", async ({ page }) => {
  const original = "pls send invoice asap";
  const field = await enhanceThroughUi(page, original);

  await expect(field).toBeWithinLengthOf(original, { maxRatio: 4 });
  await expect(field).toNotInventFactsFrom(original);
  await expect(field).toPreserveMeaningOf(original);
  await expect(field).toMatchTone("polite and professional, not grovelling");
});

test("an invented statistic fails with no judge call", async ({ page }) => {
  // This canned rewrite is deliberately bad. In your own suite you would write
  // the positive assertion and let it fail; here we show the failure.
  const original = "Our app is popular.";
  const field = await enhanceThroughUi(page, original);
  const judge = new FakeProvider({ score: 1, reasoning: "would pass" });

  await expect(
    expect(field).toNotInventFactsFrom(original, { provider: judge }),
  ).rejects.toThrow(/"10,000": number not in the original/);
  expect(judge.calls).toHaveLength(0);
});

test("what the client does to a long rewrite stays within the page's limit", async ({
  page,
}) => {
  // The AI's rewrite is longer than the page allows...
  expect([...LONG_REWRITE].length).toBeGreaterThan(280);

  // ...so the user sees the client's shortened version. That is the text a
  // test has to check, and the length check needs no judge.
  const field = await enhanceThroughUi(page, LONG_INPUT);
  await expect(field).toBeWithinLengthOf(LONG_INPUT, { maxChars: 280 });
  await expect(field).toHaveValue(/…$/);
});
