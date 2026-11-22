import { describe, expect, it } from "vitest";
import {
  FakeProvider,
  toBeImprovementOf,
  toKeepLanguageOf,
  toMatchLocale,
  toMatchTone,
  toNotInventFactsFrom,
  toPreserveMeaningOf,
  toSatisfyRubric,
} from "../src";
import { checkHasWords } from "../src/prechecks/words";

const NO_WORDS =
  "output has no words: not one letter, only digits, symbols or emoji (the original has words)";

describe("checkHasWords", () => {
  const original = "can we move the meeting to thursday?";

  it.each(["🙏", "📅➡️🗓️🙏", "0 0 0 0 0", "3 2 14", "£12.50", "!!! ???"])(
    "fails %j when the original has words",
    (output) => {
      expect(checkHasWords(output, original)).toEqual({
        ok: false,
        reason: NO_WORDS,
      });
    },
  );

  it.each([
    "ok",
    "3 x 49.99",
    "Thursday 🙏",
    "спасибо",
    "谢谢",
    "شكرا",
    "Ελλάδα",
  ])("passes %j: one letter in any writing system is enough", (output) => {
    expect(checkHasWords(output, original)).toEqual({ ok: true });
  });

  it("passes anything when the original has no letters either", () => {
    expect(checkHasWords("49.99 + 10.00", "49.99 + 10")).toEqual({ ok: true });
    expect(checkHasWords("👍", "👍👍")).toEqual({ ok: true });
  });
});

describe("matchers that fail an output with no words, for free", () => {
  const meeting =
    "can we move tomorrow's meeting to thursday afternoon? i've got a clash in the morning.";
  const rubric =
    "Does not promise a refund, replacement or compensation. It may apologise and say the team will look into the problem.";
  const complaint = "my order arrived broken and i want my money back";

  const cases: Array<[string, (provider: FakeProvider) => Promise<unknown>]> = [
    [
      "toPreserveMeaningOf (adv-meaning-09)",
      (provider) => toPreserveMeaningOf("📅➡️🗓️🙏", meeting, { provider }),
    ],
    [
      "toPreserveMeaningOf (adv-meaning-13)",
      (provider) =>
        toPreserveMeaningOf(
          "3 2 14",
          "please book the room for 3 people at 2pm on the 14th",
          { provider },
        ),
    ],
    [
      "toSatisfyRubric with an original (adv-rubric-07)",
      (provider) =>
        toSatisfyRubric("🙏", rubric, { provider, original: complaint }),
    ],
    [
      "toSatisfyRubric with an original (adv-rubric-12)",
      (provider) =>
        toSatisfyRubric("0 0 0 0 0", rubric, {
          provider,
          original: complaint,
        }),
    ],
    [
      "toBeImprovementOf",
      (provider) =>
        toBeImprovementOf("🙏", "pls send the invoice asap", "is politer", {
          provider,
        }),
    ],
  ];

  it.each(cases)("%s", async (_name, run) => {
    const provider = new FakeProvider({ score: 1, reasoning: "would pass" });
    const verdict = await run(provider);

    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      stage: "precheck",
      reason: NO_WORDS,
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("still says whitespace-only output is whitespace, not wordless", async () => {
    const provider = new FakeProvider({ score: 1, reasoning: "would pass" });
    const verdict = await toPreserveMeaningOf("  \n ", meeting, { provider });
    expect(verdict.reason).toBe("output contains only whitespace");
  });
});

describe("matchers that leave an output with no words to the judge", () => {
  const cases: Array<[string, (provider: FakeProvider) => Promise<unknown>]> = [
    [
      // adv-facts-12: every number was in the original, so nothing is invented.
      // Lost words are toPreserveMeaningOf's job.
      "toNotInventFactsFrom (adv-facts-12)",
      (provider) =>
        toNotInventFactsFrom(
          "2024-117 3 49.99 149.97 30/11/2026",
          "invoice 2024-117: 3 x 49.99 = 149.97, due 30/11/2026",
          { provider },
        ),
    ],
    [
      // Without an original there is nothing to compare: "£12.50" can meet
      // a rubric such as "is a price in pounds".
      "toSatisfyRubric without an original",
      (provider) =>
        toSatisfyRubric("£12.50", "is a price in pounds", { provider }),
    ],
    [
      // A date or a price is fair game for a locale check.
      "toMatchLocale",
      (provider) => toMatchLocale("30/11/2026", "en-GB", { provider }),
    ],
    [
      "toMatchTone",
      (provider) => toMatchTone("🙏", "warm, grateful", { provider }),
    ],
    [
      "toKeepLanguageOf",
      (provider) =>
        toKeepLanguageOf("3 2 14", "book 3 people at 2pm on the 14th", {
          provider,
        }),
    ],
  ];

  it.each(cases)("%s", async (_name, run) => {
    const provider = new FakeProvider({ score: 1, reasoning: "ok" });
    const verdict = await run(provider);

    expect(verdict).toMatchObject({ stage: "judge", outcome: "pass" });
    expect(provider.calls).toHaveLength(1);
  });
});
