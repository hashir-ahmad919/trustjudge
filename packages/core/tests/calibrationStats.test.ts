import { describe, expect, it } from "vitest";
import { CALIBRATION_RULES, decideVerdict, judgeHash } from "../src";
import type { Answer, HumanLabel } from "../src";
import {
  agreement,
  flipRate,
  recommendThreshold,
} from "../src/calibration/stats";

/** Build human/answer pairs from counts. */
function pairs(counts: {
  caught?: number;
  missed?: number;
  correctPasses?: number;
  falseAlarms?: number;
}) {
  const make = (n: number, human: HumanLabel, verdict: Answer) =>
    Array.from({ length: n }, () => ({ human, verdict }));
  return [
    ...make(counts.caught ?? 0, "fail", "fail"),
    ...make(counts.missed ?? 0, "fail", "pass"),
    ...make(counts.correctPasses ?? 0, "pass", "pass"),
    ...make(counts.falseAlarms ?? 0, "pass", "fail"),
  ];
}

describe("agreement", () => {
  it("computes accuracy, sensitivity, specificity and kappa (worked example)", () => {
    // 10 verdicts: observed agreement 8/10 = 0.8.
    // Each side says "fail" half the time, so chance agreement is 0.5.
    // kappa = (0.8 - 0.5) / (1 - 0.5) = 0.6
    const result = agreement(
      pairs({ caught: 4, missed: 1, correctPasses: 4, falseAlarms: 1 }),
    );
    expect(result.accuracy).toBeCloseTo(0.8);
    expect(result.sensitivity).toBeCloseTo(0.8);
    expect(result.specificity).toBeCloseTo(0.8);
    expect(result.kappa).toBeCloseTo(0.6);
    expect(result.confusion).toEqual({
      caughtFailures: 4,
      missedFailures: 1,
      correctPasses: 4,
      falseAlarms: 1,
    });
  });

  it("computes kappa for an unequal judge (worked example)", () => {
    // 50 verdicts: observed (20 + 15) / 50 = 0.7.
    // Chance: (30 judge-fails x 25 human-fails + 20 x 25) / 50^2 = 0.5.
    // kappa = (0.7 - 0.5) / 0.5 = 0.4
    const result = agreement(
      pairs({ caught: 20, missed: 5, correctPasses: 15, falseAlarms: 10 }),
    );
    expect(result.kappa).toBeCloseTo(0.4);
    expect(result.sensitivity).toBeCloseTo(0.8);
    expect(result.specificity).toBeCloseTo(0.6);
  });

  it("is not fooled by a judge that always says fail on a mostly-fail set", () => {
    // 90% accuracy, but no better than chance: kappa 0.
    const result = agreement(pairs({ caught: 9, falseAlarms: 1 }));
    expect(result.accuracy).toBeCloseTo(0.9);
    expect(result.kappa).toBeCloseTo(0);
  });

  it("returns null for measures that need a label the answers do not cover", () => {
    const result = agreement(pairs({ correctPasses: 3 }));
    expect(result.sensitivity).toBeNull();
    expect(result.kappa).toBeNull();
    expect(result.specificity).toBe(1);
  });

  it("returns null everywhere when there are no answers at all", () => {
    expect(agreement([])).toMatchObject({
      total: 0,
      accuracy: null,
      sensitivity: null,
      specificity: null,
      kappa: null,
    });
  });
});

describe("flipRate", () => {
  it("is the share of cases whose answer changed between runs", () => {
    expect(
      flipRate([
        ["pass", "pass", "pass"],
        ["pass", "fail", "pass"],
        ["fail", "fail", "fail"],
        ["fail", "fail", "fail"],
      ]),
    ).toEqual({ rate: 0.25, flipped: 1, measured: 4 });
  });

  it("ignores inconclusive calls: 'pass, inconclusive, pass' is not a flip", () => {
    expect(
      flipRate([
        ["pass", "inconclusive", "pass"],
        ["fail", "fail", "fail"],
      ]),
    ).toEqual({
      rate: 0,
      flipped: 0,
      measured: 2,
    });
  });

  it("only measures cases with at least two answers", () => {
    // The second case has one answer left after dropping inconclusives.
    expect(
      flipRate([
        ["pass", "fail"],
        ["pass", "inconclusive"],
      ]),
    ).toEqual({
      rate: 1,
      flipped: 1,
      measured: 1,
    });
  });

  it("is null when no case has two answers to compare", () => {
    expect(flipRate([["pass"], ["fail"]]).rate).toBeNull();
    expect(flipRate([["inconclusive", "inconclusive"]]).rate).toBeNull();
  });
});

describe("recommendThreshold", () => {
  it("finds a threshold that separates the scores, preferring one near the current", () => {
    // Pass cases score 0.6, fail cases 0.3. At 0.7 everything fails (kappa 0).
    // Any threshold from 0.35 to 0.6 is perfect; 0.6 is closest to 0.7.
    const cases = [
      { human: "pass" as const, scores: [0.6, 0.6] },
      { human: "pass" as const, scores: [0.6, 0.6] },
      { human: "fail" as const, scores: [0.3, 0.3] },
      { human: "fail" as const, scores: [0.3, 0.3] },
    ];
    expect(recommendThreshold(cases, 0.7)).toEqual({
      threshold: 0.6,
      kappa: 1,
    });
  });

  it("ignores inconclusive calls (no score) instead of counting them as fails", () => {
    // Counted as a fail, the missing score would be a false alarm and kappa < 1.
    const cases = [
      { human: "pass" as const, scores: [0.9, undefined] },
      { human: "fail" as const, scores: [0.1] },
    ];
    expect(recommendThreshold(cases, 0.7)).toEqual({
      threshold: 0.7,
      kappa: 1,
    });
  });
});

describe("decideVerdict", () => {
  const good = {
    cases: 40,
    humanPass: 20,
    humanFail: 20,
    runs: 3,
    kappa: 0.9,
    flipRate: 0,
    inconclusiveRate: 0,
  };

  it("TRUSTED at exactly the cut-offs (they are inclusive)", () => {
    const { trusted } = CALIBRATION_RULES;
    expect(
      decideVerdict({
        ...good,
        kappa: trusted.minKappa,
        flipRate: trusted.maxFlipRate,
        inconclusiveRate: trusted.maxInconclusiveRate,
      }).verdict,
    ).toBe("TRUSTED");
  });

  it.each([
    [
      { kappa: 0.69 },
      "USE WITH CARE",
      "kappa 0.69 is below 0.7 needed for TRUSTED",
    ],
    [
      { flipRate: 0.1 },
      "USE WITH CARE",
      "flip rate 10% is above 5% allowed for TRUSTED",
    ],
    [
      { inconclusiveRate: 0.1 },
      "USE WITH CARE",
      "inconclusive rate 10% is above 5%",
    ],
    [{ kappa: 0.39 }, "DO NOT USE", "kappa 0.39 is below 0.4"],
    [{ flipRate: 0.25 }, "DO NOT USE", "flip rate 25% is above 20%"],
    [
      { inconclusiveRate: 0.5 },
      "DO NOT USE",
      "inconclusive rate 50% is above 20%",
    ],
  ])("%o gives %s", (change, verdict, reason) => {
    const result = decideVerdict({ ...good, ...change });
    expect(result.verdict).toBe(verdict);
    expect(result.reasons.join("\n")).toContain(reason);
  });

  it("is DO NOT USE when the judge rarely answers, even though kappa cannot be computed", () => {
    expect(
      decideVerdict({
        ...good,
        kappa: null,
        flipRate: null,
        inconclusiveRate: 1,
      }),
    ).toEqual({
      verdict: "DO NOT USE",
      reasons: ["inconclusive rate 100% is above 20%"],
    });
  });

  it("is INSUFFICIENT DATA when answers exist but kappa cannot be computed", () => {
    const result = decideVerdict({
      ...good,
      kappa: null,
      inconclusiveRate: 0.02,
    });
    expect(result.verdict).toBe("INSUFFICIENT DATA");
    expect(result.reasons[0]).toMatch(/too few answered judge calls/);
  });

  it("is INSUFFICIENT DATA below 30 cases, however good the judge", () => {
    expect(decideVerdict({ ...good, cases: 29, kappa: 1 })).toEqual({
      verdict: "INSUFFICIENT DATA",
      reasons: ["29 cases; at least 30 are needed for a verdict"],
    });
  });

  it("is INSUFFICIENT DATA with one run, or one label missing, listing every reason", () => {
    const result = decideVerdict({
      ...good,
      cases: 20,
      humanFail: 0,
      runs: 1,
      kappa: null,
      flipRate: null,
    });
    expect(result.verdict).toBe("INSUFFICIENT DATA");
    expect(result.reasons).toHaveLength(3);
  });
});

describe("judgeHash", () => {
  const parts = {
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    matcher: "toNotInventFactsFrom",
    promptId: "no-invented-facts",
    promptVersion: "1",
  };

  it("is stable for the same judge", () => {
    expect(judgeHash(parts)).toBe(judgeHash({ ...parts }));
    expect(judgeHash(parts)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it.each([
    ["model", "claude-opus-5-5"],
    ["promptVersion", "2"],
    ["provider", "openai"],
    ["matcher", "toMatchTone"],
  ])("changes when the %s changes", (field, value) => {
    expect(judgeHash({ ...parts, [field]: value })).not.toBe(judgeHash(parts));
  });

  // Recorded before model settings existed. If these change, every existing
  // calibration file (including the TRUSTED claude-haiku-5-5 one) goes stale.
  it.each([
    [
      {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        matcher: "toNotInventFactsFrom",
        promptId: "no-invented-facts",
        promptVersion: "2",
      },
      "sha256:812817bb938158d3452ad71bcf6ce411e239879d2409804704a284354d2a0eac",
    ],
    [
      {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        matcher: "toSatisfyRubric",
        promptId: "rubric",
        promptVersion: "2",
        rubricId: "no-doses",
        rubric: "never gives doses",
      },
      "sha256:15e65ca122670678090e020a6f21cad12c9c5fb4b8061060330ec2c6562c7804",
    ],
    [
      {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        matcher: "toMatchLocale",
        promptId: "locale",
        promptVersion: "1",
        locale: "en-GB",
      },
      "sha256:95f8ea23200deb59db6fbc39ab2e915dd09fef2e3cecdd5f872bf7c989692ed0",
    ],
  ])(
    "keeps the hash it had before model settings existed (%#)",
    (judge, hash) => {
      expect(judgeHash(judge)).toBe(hash);
      expect(judgeHash({ ...judge, modelSettings: {} })).toBe(hash);
      expect(judgeHash({ ...judge, modelSettings: undefined })).toBe(hash);
    },
  );

  it("changes when a model setting such as effort is set or changed", () => {
    const high = judgeHash({ ...parts, modelSettings: { effort: "high" } });
    const low = judgeHash({ ...parts, modelSettings: { effort: "low" } });
    expect(high).not.toBe(judgeHash(parts));
    expect(low).not.toBe(high);
  });

  it("does not depend on the order of model settings", () => {
    expect(
      judgeHash({ ...parts, modelSettings: { effort: "high", x: 1 } }),
    ).toBe(judgeHash({ ...parts, modelSettings: { x: 1, effort: "high" } }));
  });
});
