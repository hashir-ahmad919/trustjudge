import { expect as baseExpect, test } from "@playwright/test";
import { FakeProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/playwright";

// Plain strings only, so Playwright never launches a browser.

const original = "pls send the invoice by friday";
const faithful = "Could you please send the invoice by Friday?";
const invented = "Could you please send the £500 invoice by Friday?";

async function failureOf(assertion: Promise<unknown>): Promise<Error> {
  try {
    await assertion;
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected the assertion to fail, but it passed");
}

test("a faithful rewrite passes and the transcript is attached", async ({}, testInfo) => {
  const judge = new FakeProvider({ score: 0.9, reasoning: "Same request." });
  const expect = baseExpect.extend(
    createTrustjudgeMatchers({ provider: judge }),
  );

  await expect(faithful).toPreserveMeaningOf(original);
  await expect(faithful).toNotInventFactsFrom(original);

  baseExpect(testInfo.attachments.map((a) => a.name)).toContain(
    "trustjudge-toPreserveMeaningOf.json",
  );
});

test("an invented amount fails without calling the judge", async () => {
  const judge = new FakeProvider({ score: 1, reasoning: "unused" });
  const expect = baseExpect.extend(
    createTrustjudgeMatchers({ provider: judge }),
  );

  const error = await failureOf(
    expect(invented).toNotInventFactsFrom(original),
  );

  baseExpect(error.message).toContain("trustjudge toNotInventFactsFrom: FAIL");
  baseExpect(judge.calls).toHaveLength(0);
});

test("an unreadable judge reply fails the test", async () => {
  const judge = new FakeProvider("I'd rate this highly!");
  const expect = baseExpect.extend(
    createTrustjudgeMatchers({ provider: judge }),
  );

  const error = await failureOf(expect(faithful).toPreserveMeaningOf(original));

  baseExpect(error.message).toContain("INCONCLUSIVE");
});
