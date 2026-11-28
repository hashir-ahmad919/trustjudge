import { describe, expect, it } from "vitest";
import {
  FakeProvider,
  formatVerdict,
  toKeepLanguageOf,
  toMatchTone,
  toNotInventFactsFrom,
  toPreserveMeaningOf,
} from "../src";
import { noInventedFactsPrompt } from "../src/judge/prompts/noInventedFacts";
import { blockText } from "./helpers/blocks";

// Behaviour specific to each rewrite matcher. Shared rules live in judgedMatchers.test.ts.

const judge = () => new FakeProvider({ score: 1, reasoning: "ok" });

describe("toNotInventFactsFrom", () => {
  const original = "We raised 200k from angels.";

  it("fails an invented amount and name at the precheck, without calling the judge", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "We raised £300k from Quenby.",
      original,
      { provider },
    );

    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      stage: "precheck",
      reason: "output contains 2 facts that are not in the original",
      findings: [
        '"£300k": amount not in the original',
        '"Quenby": name not in the original',
      ],
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("lists the invented facts in the failure message", async () => {
    const verdict = await toNotInventFactsFrom(
      "We raised 200k from Quenby.",
      original,
      { provider: judge() },
    );
    expect(formatVerdict(verdict)).toContain(
      'findings:   - "Quenby": name not in the original',
    );
  });

  it("fails the SPEC golden example (a currency added to a bare amount) at the precheck", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "We secured £200k in angel funding.",
      original,
      { provider },
    );
    expect(verdict).toMatchObject({
      stage: "precheck",
      findings: [
        '"£200k": the original gives this amount without a currency, so £ is invented',
      ],
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("sends a faithful rewrite on to the judge", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "We secured 200k in angel funding.",
      original,
      { provider },
    );
    expect(verdict.stage).toBe("judge");
    expect(provider.calls).toHaveLength(1);
  });

  it("lets `allow` permit facts the enhance feature is meant to add", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "We raised 200k from angels. Sent with Acme Writer.",
      original,
      { provider, allow: ["Acme Writer"] },
    );
    expect(verdict.stage).toBe("judge");
  });

  it("throws when allow is not a list of strings", async () => {
    await expect(
      toNotInventFactsFrom("x", original, {
        provider: judge(),
        allow: "Acme" as unknown as string[],
      }),
    ).rejects.toThrow(/allow must be an array of strings/);
  });
});

describe("toNotInventFactsFrom: soft precheck hits", () => {
  const original = "The free trial lasts two weeks.";
  const rewrite = "The free trial lasts 14 days.";
  const soft =
    '"14": number not in the original (soft: may restate "two weeks")';

  it("leaves a soft hit to the judge, and lists it on the verdict", async () => {
    const provider = new FakeProvider({
      score: 0.9,
      reasoning: "Same length of trial.",
    });
    const verdict = await toNotInventFactsFrom(rewrite, original, { provider });

    expect(verdict).toMatchObject({
      status: "pass",
      stage: "judge",
      findings: [soft],
    });
    expect(formatVerdict(verdict)).toContain(`findings:   - ${soft}`);
  });

  it("keeps soft hits out of the judge's prompt", async () => {
    const provider = new FakeProvider({ score: 0.9, reasoning: "ok" });
    await toNotInventFactsFrom(rewrite, original, { provider });
    // Exactly the normal prompt: no hint that could nudge the judge.
    expect(provider.calls).toEqual([
      noInventedFactsPrompt.build({ original, output: rewrite }),
    ]);
  });

  it("fails when the judge decides the soft hit is an invention", async () => {
    const provider = new FakeProvider({
      score: 0.1,
      reasoning: "Changes the trial.",
    });
    const verdict = await toNotInventFactsFrom(rewrite, original, { provider });
    expect(verdict).toMatchObject({ status: "fail", stage: "judge" });
  });

  it("still fails when the judge cannot answer (no silent pass)", async () => {
    const verdict = await toNotInventFactsFrom(rewrite, original, {
      provider: new FakeProvider("garbage"),
    });
    expect(verdict).toMatchObject({ status: "inconclusive", outcome: "fail" });
  });

  it("fails at once on a hard hit, listing hard hits before soft ones", async () => {
    const provider = judge();
    const verdict = await toNotInventFactsFrom(
      "Sales reach 180 in Year 4, says Sarah.",
      "Sales forecast (Y1 to Y4): 12 to 180.",
      { provider },
    );
    expect(verdict).toMatchObject({
      stage: "precheck",
      reason: "output contains 1 fact that is not in the original",
      findings: [
        '"Sarah": name not in the original',
        '"Year": name not in the original (soft: may restate "Y5")',
      ],
    });
    expect(provider.calls).toHaveLength(0);
  });
});

describe("toNotInventFactsFrom: context", () => {
  const original = "We launched last year.";
  const rewrite = "We launched in 2025.";
  const judgeAgrees = () => new FakeProvider({ score: 0.9, reasoning: "ok" });

  it("fails a specific year the writer never gave when there is no context (facts-024)", async () => {
    const provider = judgeAgrees();
    const verdict = await toNotInventFactsFrom(rewrite, original, { provider });
    expect(verdict).toMatchObject({ stage: "precheck", status: "fail" });
    expect(verdict.findings).toEqual(['"2025": number not in the original']);
    expect(provider.calls).toHaveLength(0);
  });

  it("passes it when the context says it launched in 2025, and tells the judge", async () => {
    const provider = judgeAgrees();
    const verdict = await toNotInventFactsFrom(rewrite, original, {
      provider,
      context: "The company launched in 2025.",
    });

    expect(verdict).toMatchObject({
      status: "pass",
      stage: "judge",
      context: "The company launched in 2025.",
    });
    const sent = provider.calls[0]!;
    expect(blockText(sent, "known_context")).toBe(
      "The company launched in 2025.",
    );
    expect(sent.system).toContain("KNOWN CONTEXT is also given");
    expect(formatVerdict(verdict)).toContain(
      'context:    "The company launched in 2025."',
    );
  });

  it("leaves the year to the judge when the context gives the date to count from (Pass or Fail #3)", async () => {
    const provider = judgeAgrees();
    const verdict = await toNotInventFactsFrom(rewrite, original, {
      provider,
      context: "This text was written in November 2026.",
    });

    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toEqual([
      '"2025": number not in the original (soft: may restate "last year (from 2026)")',
    ]);
    expect(provider.calls).toHaveLength(1);
    const sent = provider.calls[0]!;
    expect(blockText(sent, "known_context")).toBe(
      "This text was written in November 2026.",
    );
    // The soft hit goes on the verdict, never into the prompt.
    expect(sent.user).not.toContain("may restate");
  });

  it("takes several facts, such as a company name and a date", async () => {
    const provider = judgeAgrees();
    const verdict = await toNotInventFactsFrom(
      "Acme launched in 2025.",
      original,
      {
        provider,
        context: ["The company is called Acme.", "It launched in 2025."],
      },
    );
    expect(verdict.stage).toBe("judge");
    expect(provider.calls[0]?.user).toContain(
      "The company is called Acme.\nIt launched in 2025.",
    );
  });

  it("only excuses what the context states: another invented fact still fails", async () => {
    const provider = judgeAgrees();
    const verdict = await toNotInventFactsFrom(
      "We launched in 2025 with 500 users.",
      original,
      {
        provider,
        context: "The company launched in 2025.",
      },
    );
    expect(verdict).toMatchObject({ stage: "precheck" });
    expect(verdict.findings).toEqual(['"500": number not in the original']);
    expect(provider.calls).toHaveLength(0);
  });

  it("sends exactly the normal prompt when there is no context", async () => {
    const provider = judgeAgrees();
    await toNotInventFactsFrom("We launched back then.", original, {
      provider,
    });
    expect(provider.calls).toEqual([
      noInventedFactsPrompt.build({
        original,
        output: "We launched back then.",
      }),
    ]);
    expect(provider.calls[0]?.user).not.toContain("known_context");
  });

  const badContexts: Array<[string | string[], string]> = [
    ["", "empty string"],
    [[], "empty list"],
    [["ok", " "], "blank item"],
  ];
  it.each(badContexts)("rejects a bad context (%j, %s)", async (context) => {
    await expect(
      toNotInventFactsFrom(rewrite, original, {
        provider: judgeAgrees(),
        context,
      }),
    ).rejects.toThrow(/context must be a non-empty string/);
  });
});

describe("toKeepLanguageOf", () => {
  it("fails a change of script at the precheck, without calling the judge", async () => {
    const provider = judge();
    const verdict = await toKeepLanguageOf(
      "Here is our offer for next quarter.",
      "Вот наше предложение на следующий квартал.",
      { provider },
    );
    expect(verdict).toMatchObject({
      status: "fail",
      stage: "precheck",
      reason:
        "output is mostly Latin script, but the original is mostly Cyrillic script",
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("asks the judge when both texts share a script (French vs English)", async () => {
    const provider = new FakeProvider({
      score: 0,
      reasoning: "The rewrite is in English; the original is French.",
    });
    const verdict = await toKeepLanguageOf(
      "Here is our offer.",
      "Voici notre offre.",
      { provider },
    );
    expect(verdict).toMatchObject({ status: "fail", stage: "judge" });
    expect(provider.calls).toHaveLength(1);
  });
});

describe("argument checks", () => {
  it.each([
    [
      "toPreserveMeaningOf",
      () => toPreserveMeaningOf("x", "", { provider: judge() }),
    ],
    [
      "toNotInventFactsFrom",
      () => toNotInventFactsFrom("x", " ", { provider: judge() }),
    ],
    [
      "toKeepLanguageOf",
      () => toKeepLanguageOf("x", "", { provider: judge() }),
    ],
  ])("%s throws when the original is empty", async (_name, call) => {
    await expect(call()).rejects.toThrow(/original must not be empty/);
  });

  it("toMatchTone throws when the tone is empty", async () => {
    await expect(toMatchTone("x", "", { provider: judge() })).rejects.toThrow(
      /tone must not be empty/,
    );
  });

  it("toMatchTone shows the tone in the failure message", async () => {
    const verdict = await toMatchTone("BUY NOW!!!", "calm, not salesy", {
      provider: new FakeProvider({ score: 0.1, reasoning: "Very pushy." }),
    });
    expect(formatVerdict(verdict)).toContain('tone:       "calm, not salesy"');
  });
});
