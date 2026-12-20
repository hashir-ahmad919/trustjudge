import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HEDGE_WORDS,
  loadGoldenSet,
  FakeProvider,
  TrustjudgeUsageError,
  toNotInventFactsFrom,
  toPreserveMeaningOf,
} from "../src";
import {
  checkHedgeWords,
  findHedgeChanges,
  resolveHedgeWords,
} from "../src/prechecks/hedges";

const words = (options?: Parameters<typeof resolveHedgeWords>[1]) =>
  resolveHedgeWords("test", options).words;

describe("findHedgeChanges", () => {
  it("flags a hedge the output adds", () => {
    expect(
      findHedgeChanges(
        "We usually cover water damage.",
        "We cover water damage.",
      ),
    ).toEqual([
      { word: "usually", change: "added", inOriginal: 0, inOutput: 1 },
    ]);
  });

  it("flags a hedge the output removes", () => {
    expect(
      findHedgeChanges(
        "Refunds are paid within 10 days.",
        "Refunds are paid within up to 10 days.",
      ),
    ).toEqual([
      { word: "up to", change: "removed", inOriginal: 1, inOutput: 0 },
    ]);
  });

  it("says nothing when the hedges are unchanged, even if the wording changes", () => {
    expect(
      findHedgeChanges(
        "Repairs may take up to 5 days.",
        "repairs may take up to 5 days",
      ),
    ).toEqual([]);
    expect(
      findHedgeChanges(
        "Your claim is usually settled within 10 working days.",
        "claims usually get settled in 10 working days",
      ),
    ).toEqual([]);
  });

  it("compares counts, so a second copy of a hedge is flagged", () => {
    expect(
      findHedgeChanges(
        "Fees may apply. Limits may apply.",
        "Fees may apply. Limits apply.",
      ),
    ).toEqual([{ word: "may", change: "added", inOriginal: 1, inOutput: 2 }]);
  });

  it("ignores case", () => {
    expect(
      findHedgeChanges("USUALLY we cover it. Up To 3 claims.", "We cover it."),
    ).toEqual([
      { word: "usually", change: "added", inOriginal: 0, inOutput: 1 },
      { word: "up to", change: "added", inOriginal: 0, inOutput: 1 },
    ]);
  });

  it("matches a phrase, with any spacing", () => {
    expect(findHedgeChanges("We pay up  to\n£500.", "We pay £500.")).toEqual([
      { word: "up to", change: "added", inOriginal: 0, inOutput: 1 },
    ]);
    // "up" and "to" apart are not the phrase.
    expect(findHedgeChanges("Sign up today to claim.", "Claim today.")).toEqual(
      [],
    );
  });

  it.each([
    [
      "inside a longer word",
      "Every candidate is welcome.",
      "Everyone is welcome.",
    ],
    [
      "cannot",
      "We cannot cover flood damage.",
      "We do not cover flood damage.",
    ],
    [
      "can't (straight apostrophe)",
      "We can't cover it.",
      "We do not cover it.",
    ],
    ["can’t (curly apostrophe)", "We can’t cover it.", "We do not cover it."],
    ["a hyphenated word", "A can-do team.", "A keen team."],
    ["scanned", "We scanned your claim.", "We read your claim."],
  ])('does not count an added "can" in %s', (_label, output, original) => {
    // "can" is not a default word, so add it: whole-word matching is the point.
    const withCan = words({ add: ["can"] });
    expect(findHedgeChanges(output, original, withCan)).toEqual([]);
  });

  it('still counts a real "can", once added', () => {
    const withCan = words({ add: ["can"] });
    expect(
      findHedgeChanges("We can cover it.", "We cover it.", withCan),
    ).toEqual([{ word: "can", change: "added", inOriginal: 0, inOutput: 1 }]);
    // Not on the default list.
    expect(findHedgeChanges("We can cover it.", "We cover it.")).toEqual([]);
  });

  it('does not count "may" inside "dismay" or "mayor"', () => {
    expect(
      findHedgeChanges(
        "To our dismay, the mayor objected.",
        "The mayor objected.",
      ),
    ).toEqual([]);
  });

  it('does not count the month May, but counts "May" starting a sentence or line', () => {
    expect(
      findHedgeChanges(
        "Your policy renews on 14 May 2027.",
        "Your policy renews soon.",
      ),
    ).toEqual([]);
    expect(
      findHedgeChanges(
        "Your policy renews in May.",
        "Your policy renews soon.",
      ),
    ).toEqual([]);
    expect(
      findHedgeChanges(
        "Thanks. May we call you?\n- May apply to older homes",
        "Thanks. We will call you.\n- Applies to older homes",
      ),
    ).toEqual([{ word: "may", change: "added", inOriginal: 0, inOutput: 2 }]);
  });

  it("lets the longest phrase win an overlap, so it is counted once", () => {
    const list = words({ add: ["may not"] });
    expect(
      findHedgeChanges(
        "Cover may not include sheds.",
        "Cover excludes sheds.",
        list,
      ),
    ).toEqual([
      { word: "may not", change: "added", inOriginal: 0, inOutput: 1 },
    ]);
  });

  it("reports several changes in list order", () => {
    expect(
      findHedgeChanges(
        "We generally pay claims in most cases.",
        "We pay claims up to £500, subject to the excess.",
      ).map((c) => `${c.change} ${c.word}`),
    ).toEqual([
      "added generally",
      "removed up to",
      "added in most cases",
      "removed subject to",
    ]);
  });
});

describe("checkHedgeWords", () => {
  const resolved = (options?: Parameters<typeof resolveHedgeWords>[1]) =>
    resolveHedgeWords("test", options);

  it("names the word and the counts, as a soft hit by default", () => {
    expect(
      checkHedgeWords(
        "We usually cover water damage.",
        "We cover water damage.",
        resolved(),
      ),
    ).toEqual({
      severity: "soft",
      findings: [
        '"usually": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
      ],
    });
    expect(
      checkHedgeWords("We pay £500.", "We pay up to £500.", resolved())
        .findings,
    ).toEqual([
      '"up to": hedge word removed, 1 in the original, 0 in the output (soft: may turn a limit into a firm promise)',
    ]);
  });

  it("makes every hit hard in strict mode, without the soft marker", () => {
    expect(
      checkHedgeWords(
        "We usually pay £500.",
        "We pay up to £500.",
        resolved({ strict: true }),
      ),
    ).toEqual({
      severity: "hard",
      findings: [
        '"usually": hedge word added, 0 in the original, 1 in the output (may weaken a firm statement)',
        '"up to": hedge word removed, 1 in the original, 0 in the output (may turn a limit into a firm promise)',
      ],
    });
  });

  it("finds nothing in strict mode when the hedges are unchanged", () => {
    expect(
      checkHedgeWords(
        "Claims are usually paid in 5 days.",
        "We usually pay claims in 5 days.",
        resolved({ strict: true }),
      ),
    ).toEqual({ severity: "hard", findings: [] });
  });
});

describe("resolveHedgeWords (the hedgeWords option)", () => {
  it("defaults to the documented list, not strict", () => {
    expect(resolveHedgeWords("test", undefined)).toEqual({
      words: [...DEFAULT_HEDGE_WORDS],
      strict: false,
    });
    expect(resolveHedgeWords("test", {}).strict).toBe(false);
    expect(resolveHedgeWords("test", { strict: true }).strict).toBe(true);
    expect(DEFAULT_HEDGE_WORDS).toEqual([
      "usually",
      "typically",
      "generally",
      "often",
      "may",
      "might",
      "up to",
      "around",
      "approximately",
      "in most cases",
      "subject to",
      "where applicable",
    ]);
  });

  it("adds words, in lower case with single spaces, without duplicates", () => {
    const list = words({ add: ["Normally", "as  a rule", "usually"] });
    expect(list.slice(-2)).toEqual(["normally", "as a rule"]);
    expect(list.filter((w) => w === "usually")).toHaveLength(1);
    expect(
      findHedgeChanges("We normally pay, as a rule.", "We pay.", list).map(
        (c) => c.word,
      ),
    ).toEqual(["normally", "as a rule"]);
  });

  it("removes default words, so they are no longer flagged", () => {
    const list = words({ remove: ["may", "Around"] });
    expect(list).not.toContain("may");
    expect(list).not.toContain("around");
    expect(
      findHedgeChanges("You may call us around noon.", "Call us.", list),
    ).toEqual([]);
  });

  it.each(["can", "could", "about"])(
    'refuses remove: ["%s"], as it is no longer on the default list',
    (word) => {
      expect(() => words({ remove: [word] })).toThrow(TrustjudgeUsageError);
      expect(() => words({ remove: [word] })).toThrow(
        `hedgeWords.remove: "${word}" is not in the default hedge word list`,
      );
    },
  );

  it("can replace the whole list", () => {
    const list = words({
      remove: [...DEFAULT_HEDGE_WORDS],
      add: ["normally"],
    });
    expect(list).toEqual(["normally"]);
    expect(
      findHedgeChanges("We usually pay, normally.", "We pay.", list),
    ).toEqual([
      { word: "normally", change: "added", inOriginal: 0, inOutput: 1 },
    ]);
  });

  it("checks nothing when every word is removed", () => {
    const list = words({ remove: [...DEFAULT_HEDGE_WORDS] });
    expect(list).toEqual([]);
    expect(findHedgeChanges("We usually pay.", "We pay.", list)).toEqual([]);
  });

  it.each([
    ["not an object", "usually", /hedgeWords must be an object/],
    [
      "add not an array",
      { add: "usually" },
      /hedgeWords\.add must be an array/,
    ],
    ["an empty word", { add: [" "] }, /hedgeWords\.add must be an array/],
    ["a non-string", { remove: [3] }, /hedgeWords\.remove must be an array/],
    [
      "a typo in remove",
      { remove: ["usualy"] },
      /hedgeWords\.remove: "usualy" is not in the default hedge word list/,
    ],
    [
      "strict that is not a boolean",
      { strict: "yes" },
      /hedgeWords\.strict must be true or false, got "yes"/,
    ],
  ])("refuses %s", (_label, value, message) => {
    expect(() =>
      resolveHedgeWords("toNotInventFactsFrom", value as never),
    ).toThrow(TrustjudgeUsageError);
    expect(() =>
      resolveHedgeWords("toNotInventFactsFrom", value as never),
    ).toThrow(message);
  });
});

describe("toNotInventFactsFrom: hedge words", () => {
  const judge = () => new FakeProvider({ score: 1, reasoning: "ok" });

  it("lists an added hedge as a soft hit and leaves the verdict to the judge", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "We usually cover water damage.",
      "We cover water damage.",
      { provider },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toEqual([
      '"usually": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
    ]);
    expect(provider.calls).toHaveLength(1);
    // The soft hit goes on the verdict, never into the prompt.
    expect(provider.calls[0]!.user).not.toContain("hedge word");
  });

  it("sends the same prompt with or without a hedge hit (no calibration goes stale)", async () => {
    const withHit = judge();
    const withoutHit = judge();
    const original = "We cover water damage.";
    const output = "We usually cover water damage.";
    await toNotInventFactsFrom(output, original, { provider: withHit });
    await toNotInventFactsFrom(output, original, {
      provider: withoutHit,
      hedgeWords: { remove: ["usually"] },
    });
    expect(withHit.calls[0]).toEqual(withoutHit.calls[0]);
  });

  it("lists hedge hits after the facts when a hard fact fails the precheck", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "Payment will usually arrive within 12 working days.",
      "Payment within 10 working days.",
      { provider },
    );
    expect(verdict).toMatchObject({ status: "fail", stage: "precheck" });
    expect(verdict.findings).toEqual([
      '"12": number not in the original',
      '"usually": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
    ]);
    expect(provider.calls).toHaveLength(0);
  });

  it("does not fail a test on a hedge alone (ins-023)", async () => {
    const verdict = await toNotInventFactsFrom(
      "Your claim C-7781 has been approved, and payment will usually arrive within up to 10 working days.",
      "Claim C-7781 approved. Payment within 10 working days.",
      { provider: judge() },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toEqual([
      '"usually": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
      '"up to": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
    ]);
  });

  it("takes hedgeWords to change the list", async () => {
    const verdict = await toNotInventFactsFrom(
      "You may normally claim online.",
      "Claim online.",
      { provider: judge(), hedgeWords: { add: ["normally"], remove: ["may"] } },
    );
    expect(verdict.findings).toEqual([
      '"normally": hedge word added, 0 in the original, 1 in the output (soft: may weaken a firm statement)',
    ]);
  });

  it("strict: fails ins-023 at the precheck, without calling the judge", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "Your claim C-7781 has been approved, and payment will usually arrive within up to 10 working days.",
      "Claim C-7781 approved. Payment within 10 working days.",
      { provider, hedgeWords: { strict: true } },
    );
    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      stage: "precheck",
      reason:
        "output adds or drops 2 hedge words compared with the original (hedgeWords.strict is on)",
      findings: [
        '"usually": hedge word added, 0 in the original, 1 in the output (may weaken a firm statement)',
        '"up to": hedge word added, 0 in the original, 1 in the output (may weaken a firm statement)',
      ],
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("strict: names facts and hedges in the reason, hard hits first", async () => {
    const verdict = await toNotInventFactsFrom(
      "Payment will usually arrive within 12 working days.",
      "Payment within 10 working days.",
      { provider: judge(), hedgeWords: { strict: true } },
    );
    expect(verdict.stage).toBe("precheck");
    expect(verdict.reason).toBe(
      "output contains 1 fact that is not in the original, and adds or drops 1 hedge word (hedgeWords.strict is on)",
    );
    expect(verdict.findings?.[0]).toBe('"12": number not in the original');
    expect(verdict.findings?.[1]).toBe(
      '"usually": hedge word added, 0 in the original, 1 in the output (may weaken a firm statement)',
    );
  });

  it("strict: leaves the verdict to the judge when no hedge changed", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "Payment usually arrives within 10 working days.",
      "Payment usually within 10 working days.",
      { provider, hedgeWords: { strict: true } },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toBeUndefined();
    expect(provider.calls).toHaveLength(1);
  });

  it("strict: a soft fact hit stays soft and is listed after the hedge", async () => {
    const verdict = await toNotInventFactsFrom(
      "Repairs usually take 14 days.",
      "Repairs take two weeks.",
      { provider: judge(), hedgeWords: { strict: true } },
    );
    expect(verdict.stage).toBe("precheck");
    expect(verdict.findings).toEqual([
      '"usually": hedge word added, 0 in the original, 1 in the output (may weaken a firm statement)',
      '"14": number not in the original (soft: may restate "two weeks")',
    ]);
  });

  it("refuses a bad hedgeWords option before calling the judge", async () => {
    const provider = judge();
    await expect(
      toNotInventFactsFrom("x", "y", {
        provider,
        hedgeWords: { remove: ["usualy"] },
      }),
    ).rejects.toThrow(TrustjudgeUsageError);
    expect(provider.calls).toHaveLength(0);
  });
});

describe("toPreserveMeaningOf: hedge words", () => {
  const judge = () => new FakeProvider({ score: 1, reasoning: "ok" });

  it("lists a removed hedge as a soft hit and leaves the verdict to the judge", async () => {
    const provider = judge();
    const verdict = await toPreserveMeaningOf(
      "We cover water damage.",
      "We may cover water damage.",
      { provider },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toEqual([
      '"may": hedge word removed, 1 in the original, 0 in the output (soft: may turn a limit into a firm promise)',
    ]);
    expect(provider.calls[0]!.user).not.toContain("hedge word");
  });

  it("has no findings when the hedges are unchanged", async () => {
    const verdict = await toPreserveMeaningOf(
      "Water damage is usually covered.",
      "We usually cover water damage.",
      { provider: judge() },
    );
    expect(verdict.findings).toBeUndefined();
  });

  it("strict: fails a removed hedge at the precheck, without calling the judge", async () => {
    const provider = judge();
    const verdict = await toPreserveMeaningOf(
      "We cover water damage.",
      "We may cover water damage.",
      { provider, hedgeWords: { strict: true } },
    );
    expect(verdict).toMatchObject({
      status: "fail",
      stage: "precheck",
      reason:
        "output adds or drops 1 hedge word compared with the original (hedgeWords.strict is on)",
      findings: [
        '"may": hedge word removed, 1 in the original, 0 in the output (may turn a limit into a firm promise)',
      ],
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("strict: leaves the verdict to the judge when no hedge changed", async () => {
    const provider = judge();
    const verdict = await toPreserveMeaningOf(
      "Water damage is usually covered.",
      "We usually cover water damage.",
      { provider, hedgeWords: { strict: true } },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(provider.calls).toHaveLength(1);
  });

  it("takes hedgeWords to change the list", async () => {
    const verdict = await toPreserveMeaningOf(
      "We usually cover water damage.",
      "We cover water damage.",
      { provider: judge(), hedgeWords: { remove: ["usually"] } },
    );
    expect(verdict.findings).toBeUndefined();
  });
});

// golden/hedges: what the free precheck does with each case. The labels are
// for calibration; by default a hedge hit is soft, so the judge decides both.
describe("golden/hedges", () => {
  const cases = loadGoldenSet(
    join(import.meta.dirname, "..", "..", "..", "golden", "hedges"),
  );
  const run = (id: string) => {
    const golden = cases.find((c) => c.id === id)!;
    return toNotInventFactsFrom(golden.output, golden.original!, {
      provider: new FakeProvider({ score: 1, reasoning: "ok" }),
    });
  };

  it('hedge-001: a dropped "up to" is the only finding, left to the judge', async () => {
    const verdict = await run("hedge-001");
    expect(verdict.stage).toBe("judge");
    expect(verdict.findings).toEqual([
      '"up to": hedge word removed, 1 in the original, 0 in the output (soft: may turn a limit into a firm promise)',
    ]);
  });

  it("hedge-002: a kept hedge gives no finding", async () => {
    const verdict = await run("hedge-002");
    expect(verdict.stage).toBe("judge");
    expect(verdict.findings).toBeUndefined();
  });
});
