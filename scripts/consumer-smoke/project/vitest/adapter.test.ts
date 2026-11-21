import { FakeProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/vitest";
import { expect, it } from "vitest";

const original = "pls send the invoice by friday";
const faithful = "Could you please send the invoice by Friday?";
const invented = "Could you please send the £500 invoice by Friday?";

const judge = new FakeProvider({ score: 0.9, reasoning: "Same request." });
expect.extend(createTrustjudgeMatchers({ provider: judge }));

it("a faithful rewrite passes", async () => {
  await expect(faithful).toPreserveMeaningOf(original);
  await expect(faithful).toNotInventFactsFrom(original);
});

it("an invented amount fails without calling the judge", async () => {
  const callsBefore = judge.calls.length;

  await expect(expect(invented).toNotInventFactsFrom(original)).rejects.toThrow(
    "trustjudge toNotInventFactsFrom: FAIL",
  );
  expect(judge.calls.length).toBe(callsBefore);
});

it("an unreadable judge reply fails the test", async () => {
  await expect(
    expect(faithful).toPreserveMeaningOf(original, {
      provider: new FakeProvider("I'd rate this highly!"),
    }),
  ).rejects.toThrow("INCONCLUSIVE");
});
