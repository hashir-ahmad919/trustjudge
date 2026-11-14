import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calibrate,
  FakeProvider,
  formatVerdict,
  judgeHash,
  mergeCalibrations,
  parseGoldenSet,
  toBeImprovementOf,
  TrustjudgeCalibrationError,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { countJudgeCalls } from "../src/calibration/calibrate";
import { combineOrders, orderBias } from "../src/calibration/pairwise";
import { matcherSpec } from "../src/calibration/registry";
import { improvementPrompt } from "../src/judge/prompts/improvement";
import { renderReport } from "../src/calibration/report";
import { formatCalibration } from "../src/cli/format";

const original = "pls send the invoice asap";
const rewrite = "Could you please send the invoice as soon as possible?";
const rubric = "is more polite and professional";

/** Is the original shown first (as text A) in this request? */
const originalFirst = (request: JudgeRequest, text = original) =>
  request.user.includes(`<text_a>\n${text}\n</text_a>`);

/**
 * A judge whose answers depend on reading order. `honest(n)` thinks the
 * OUTPUT is better by n in whichever order it is shown, as a judge that goes
 * by content would. The biased ones ignore content entirely.
 */
const honest = (outputScore: number, text = original) =>
  new FakeProvider((request: JudgeRequest) =>
    JSON.stringify({
      reasoning: originalFirst(request, text) ? "B is better." : "A is better.",
      // Asked "how strongly is B better": B is the output when the original is first.
      score: originalFirst(request, text) ? outputScore : 1 - outputScore,
    }),
  );
const alwaysSecond = () =>
  new FakeProvider({ score: 1, reasoning: "B is better." });
const alwaysFirst = () =>
  new FakeProvider({ score: 0, reasoning: "A is better." });

const ask = (provider: FakeProvider, extra = {}) =>
  toBeImprovementOf(rewrite, original, rubric, {
    provider,
    calibration: false,
    ...extra,
  });

describe("toBeImprovementOf", () => {
  it("passes when the output is better in both orders, asking twice", async () => {
    const provider = honest(0.9);
    const verdict = await ask(provider);

    expect(provider.calls).toHaveLength(2);
    expect(verdict).toMatchObject({
      matcher: "toBeImprovementOf",
      status: "pass",
      outcome: "pass",
      stage: "judge",
      score: 0.9,
      threshold: 0.7,
      reason:
        "the output was judged better than the original in both orders (0.90 and 0.90, threshold 0.70)",
    });
    expect(verdict.judge?.orders).toMatchObject({
      forward: { vote: "pass", outputScore: 0.9 },
      swapped: { vote: "pass", outputScore: expect.closeTo(0.9, 10) as number },
    });
  });

  it("shows the original first in one request and the output first in the other", async () => {
    const provider = honest(0.9);
    await ask(provider);
    const [first, second] = provider.calls;

    expect(first?.user).toContain(`<text_a>\n${original}\n</text_a>`);
    expect(first?.user).toContain(`<text_b>\n${rewrite}\n</text_b>`);
    expect(second?.user).toContain(`<text_a>\n${rewrite}\n</text_a>`);
    expect(second?.user).toContain(`<text_b>\n${original}\n</text_b>`);
    for (const call of [first, second]) {
      expect(call?.user).toContain(`<rubric>\n${rubric}\n</rubric>`);
      expect(call?.system).toContain("Ignore which text comes first");
    }
    expect([first, second]).toEqual([
      improvementPrompt.build({
        original,
        output: rewrite,
        rubric,
        order: "original-first",
      }),
      improvementPrompt.build({
        original,
        output: rewrite,
        rubric,
        order: "output-first",
      }),
    ]);
  });

  it("fails when the output is worse, and when there is no difference", async () => {
    const worse = await ask(honest(0.2));
    expect(worse).toMatchObject({ status: "fail", outcome: "fail" });
    expect(worse.score).toBeCloseTo(0.2);
    expect(worse.reason).toContain(
      "no better than the original in both orders",
    );

    const same = await ask(honest(0.5));
    expect(same.status).toBe("fail"); // "no difference" is not an improvement
  });

  it("respects a custom threshold", async () => {
    expect((await ask(honest(0.6))).status).toBe("fail");
    expect((await ask(honest(0.6), { threshold: 0.55 })).status).toBe("pass");
  });

  it("reports the weaker order as the score", async () => {
    const provider = new FakeProvider((request: JudgeRequest) =>
      JSON.stringify({
        reasoning: "x",
        score: originalFirst(request) ? 0.95 : 1 - 0.75,
      }),
    );
    const verdict = await ask(provider);
    expect(verdict).toMatchObject({ status: "pass", score: 0.75 });
  });

  describe("a judge that goes by position is never a pass", () => {
    it.each([
      ["the second text", alwaysSecond],
      ["the first text", alwaysFirst],
    ])(
      "one that always prefers %s is inconclusive, so the test fails",
      async (_name, make) => {
        const verdict = await ask(make());
        expect(verdict).toMatchObject({
          status: "inconclusive",
          outcome: "fail",
          stage: "judge",
        });
        expect(verdict.score).toBeUndefined();
        expect(verdict.reason).toContain("the two orders disagreed");
        expect(verdict.reason).toContain(
          "the judge is going by position, not content",
        );
      },
    );

    it("skips instead, with onInconclusive: 'skip' (never green)", async () => {
      const verdict = await ask(alwaysSecond(), { onInconclusive: "skip" });
      expect(verdict.outcome).toBe("skip");
    });
  });

  describe("cheap checks first, with no judge call", () => {
    it.each([
      ["", "output is empty"],
      ["   ", "output contains only whitespace"],
      [
        original,
        "the output is identical to the original, so it cannot be an improvement",
      ],
      [
        `  ${original.toUpperCase().toLowerCase()}\n`,
        "the output is identical to the original, so it cannot be an improvement",
      ],
    ])("fails %j at the precheck", async (output, reason) => {
      const provider = honest(0.9);
      const verdict = await toBeImprovementOf(output, original, rubric, {
        provider,
        calibration: false,
      });
      expect(verdict).toMatchObject({
        status: "fail",
        stage: "precheck",
        reason,
      });
      expect(provider.calls).toHaveLength(0);
    });
  });

  describe("no silent passes", () => {
    const broken: Array<[string, () => FakeProvider]> = [
      ["returns prose", () => new FakeProvider("They are about the same.")],
      ["errors", () => new FakeProvider(new Error("ECONNRESET"))],
      [
        "never answers",
        () => new FakeProvider(() => new Promise<string>(() => {})),
      ],
    ];
    it.each(broken)(
      "fails when the judge %s, and skips only when asked",
      async (_name, make) => {
        const failed = await ask(make(), { timeoutMs: 20 });
        expect(failed).toMatchObject({
          status: "inconclusive",
          outcome: "fail",
        });
        const skipped = await ask(make(), {
          timeoutMs: 20,
          onInconclusive: "skip",
        });
        expect(skipped.outcome).toBe("skip");
      },
    );

    it("is inconclusive when only one order gets an answer, even a passing one", async () => {
      const provider = new FakeProvider((request: JudgeRequest) =>
        originalFirst(request)
          ? JSON.stringify({ reasoning: "B is better.", score: 0.95 })
          : "garbage",
      );
      const verdict = await ask(provider);
      expect(verdict).toMatchObject({
        status: "inconclusive",
        outcome: "fail",
      });
      expect(verdict.reason).toMatch(
        /^a judge call gave no answer: judge reply could not be parsed/,
      );
    });
  });

  describe("samples: N", () => {
    it("asks each order N times and takes the majority of each, then both must agree", async () => {
      const provider = honest(0.9);
      const verdict = await ask(provider, { samples: 3 });
      expect(provider.calls).toHaveLength(6);
      expect(verdict.status).toBe("pass");
      expect(verdict.judge?.orders?.forward.samples).toHaveLength(3);
    });

    it("still fails a position-biased judge, however many samples", async () => {
      const verdict = await ask(alwaysSecond(), { samples: 3 });
      expect(verdict.status).toBe("inconclusive");
    });

    it("warns when the samples of one order disagree", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      let forwardCalls = 0;
      const provider = new FakeProvider((request: JudgeRequest) => {
        const forward = originalFirst(request);
        const score = forward ? (forwardCalls++ === 1 ? 0.2 : 0.9) : 0.1; // swapped 0.1 means output 0.9
        return JSON.stringify({ reasoning: "x", score });
      });
      const verdict = await ask(provider, { samples: 3 });
      expect(verdict.status).toBe("pass");
      expect(verdict.warnings?.[0]).toContain(
        "judge samples disagreed (original first: pass, fail, pass)",
      );
      warn.mockRestore();
    });
  });

  it("shows both orders in the failure message", async () => {
    const message = formatVerdict(await ask(alwaysSecond()));
    expect(message).toContain("INCONCLUSIVE");
    expect(message).toContain("orders:");
    expect(message).toContain(
      "original first: pass 1.00, output first: fail 0.00",
    );
    expect(message).toContain(`original:   ${JSON.stringify(original)}`);
  });

  it.each([
    [
      () => toBeImprovementOf(rewrite, "", rubric, { provider: honest(0.9) }),
      /original must not be empty/,
    ],
    [
      () =>
        toBeImprovementOf(rewrite, original, " ", { provider: honest(0.9) }),
      /rubric must not be empty/,
    ],
    [
      () =>
        toBeImprovementOf(rewrite, original, rubric, {
          provider: honest(0.9),
          rubricId: "Bad Id!",
        }),
      /rubricId must be lower case/,
    ],
    [
      () => toBeImprovementOf(rewrite, original, rubric),
      /needs a judge provider/,
    ],
  ])(
    "throws a usage error for a mistake in the test",
    async (call, message) => {
      await expect(call()).rejects.toThrow(message);
    },
  );
});

describe("toBeImprovementOf: the stale-calibration check is per rubric id", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-improve-"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("finds the calibration for the id, and fails strict mode without one", async () => {
    const file = join(dir, "cal.json");
    const identity = {
      provider: "fake",
      model: "fake-judge",
      matcher: "toBeImprovementOf",
      promptId: "improvement",
      promptVersion: "1",
    };
    writeFileSync(
      file,
      JSON.stringify({
        tool: "trustjudge",
        kind: "calibration",
        version: 1,
        matchers: {
          "toBeImprovementOf:polite": {
            hash: judgeHash({ ...identity, rubricId: "polite", rubric }),
            rubricId: "polite",
            rubric,
            judge: identity,
            verdict: "TRUSTED",
            calibratedAt: "2026-11-07T12:00:00.000Z",
          },
        },
      }),
    );

    const withId = await ask(honest(0.9), {
      rubricId: "polite",
      calibration: { file },
    });
    expect(withId.judge?.calibration).toMatchObject({
      status: "current",
      verdict: "TRUSTED",
    });

    const changed = await toBeImprovementOf(
      rewrite,
      original,
      "is much more formal",
      {
        provider: honest(0.9),
        rubricId: "polite",
        calibration: { file },
      },
    );
    expect(changed.judge?.calibration).toMatchObject({
      status: "stale",
      detail: 'the text of rubric "polite" changed',
    });

    await expect(
      ask(honest(0.9), { calibration: { file, strict: true } }),
    ).rejects.toThrow(TrustjudgeCalibrationError);
  });
});

describe("toBeImprovementOf: golden cases", () => {
  const line = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      id: "imp-1",
      matcher: "toBeImprovementOf",
      rubricId: "polite",
      rubric,
      original,
      output: rewrite,
      human: "pass",
      ...overrides,
    });
  const problems = (text: string): string[] => {
    try {
      parseGoldenSet(text, "t.jsonl");
    } catch (error) {
      return (error as { problems: string[] }).problems;
    }
    return [];
  };

  it("takes a rubric id, a rubric and an original", () => {
    expect(parseGoldenSet(line(), "t.jsonl")).toMatchObject([
      { matcher: "toBeImprovementOf", rubricId: "polite", rubric, original },
    ]);
  });

  it.each([
    [
      { original: undefined },
      't.jsonl:1: toBeImprovementOf needs a non-empty "original"',
    ],
    [
      { rubric: undefined },
      't.jsonl:1: toBeImprovementOf needs a non-empty "rubric"',
    ],
    [
      { rubricId: undefined },
      't.jsonl:1: toBeImprovementOf needs a "rubricId"',
    ],
  ])("reports a missing field %o", (change, expected) => {
    expect(problems(line(change)).join("\n")).toContain(expected);
  });
});

describe("toBeImprovementOf: calibration", () => {
  const cases = (n: number): GoldenCase[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `imp-${i}`,
      matcher: "toBeImprovementOf" as const,
      rubricId: "polite",
      rubric,
      original: `pls do thing ${i}`,
      output: `Could you please do thing ${i}?`,
      human: i % 2 ? ("pass" as const) : ("fail" as const),
      source: { file: "x.jsonl", line: i + 1 },
    }));

  /** A judge that agrees with the labels, in either reading order. */
  const contentJudge = (all: GoldenCase[]) =>
    new FakeProvider((request: JudgeRequest) => {
      const golden = all.find(
        (g) =>
          request.user.includes(g.original!) && request.user.includes(g.output),
      )!;
      const outputScore = golden.human === "pass" ? 0.9 : 0.1;
      return JSON.stringify({
        reasoning: "x",
        score: originalFirst(request, golden.original)
          ? outputScore
          : 1 - outputScore,
      });
    });

  it("asks twice per run, and says how many calls that is", () => {
    const all = cases(6);
    expect(countJudgeCalls(all, 3)).toBe(36);
    expect(
      countJudgeCalls(
        [
          ...all,
          {
            ...all[0],
            id: "t",
            matcher: "toMatchTone",
            tone: "calm",
          } as GoldenCase,
        ],
        3,
      ),
    ).toBe(39);
  });

  it("sends exactly the requests the matcher sends, in both orders", async () => {
    const golden = cases(2)[1]!;
    const provider = honest(0.9, golden.original);
    await matcherSpec("toBeImprovementOf").run(golden, {
      provider,
      calibration: false,
    });
    const { forward, swapped } =
      matcherSpec("toBeImprovementOf").requests!(golden);
    expect(provider.calls).toEqual([forward, swapped]);
  });

  it("scores a content-based judge: no order bias, and a real verdict basis", async () => {
    const all = cases(32);
    const [result] = await calibrate(all, {
      provider: contentJudge(all),
      runs: 3,
      concurrency: 1,
    });

    expect(result).toMatchObject({
      key: "toBeImprovementOf:polite",
      rubricId: "polite",
      judgeStats: {
        accuracy: 1,
        kappa: 1,
        judgeCalls: 96,
        inconclusiveRate: 0,
      },
      orderBias: {
        pairs: 96,
        changed: 0,
        rate: 0,
        favouredFirst: 0,
        favouredSecond: 0,
      },
      verdict: "TRUSTED",
    });
    // Not projected: samples: N means N per reading order, which these verdicts cannot show.
    expect(result?.samplesProjection).toBeUndefined();
    expect(result?.cases[0]?.runs[0]?.orders).toBeDefined();
  });

  it("measures a position-biased judge: bias 100%, every run inconclusive, DO NOT USE", async () => {
    const all = cases(32);
    for (const [name, make, side] of [
      ["second", alwaysSecond, "favouredSecond"],
      ["first", alwaysFirst, "favouredFirst"],
    ] as const) {
      const [result] = await calibrate(all, {
        provider: make(),
        runs: 2,
        concurrency: 1,
      });
      expect(result?.orderBias, name).toMatchObject({
        pairs: 64,
        changed: 64,
        rate: 1,
        [side]: 64,
      });
      expect(result?.judgeStats.inconclusiveRate, name).toBe(1);
      expect(result?.verdict, name).toBe("DO NOT USE");
      expect(result?.cases[0]?.runs[0]?.inconclusive).toMatch(
        /^the two orders disagreed/,
      );
    }
  });

  it("combines orders the way the matcher does (the weaker one decides)", () => {
    const outcome = (score: number) => ({
      kind: "scored" as const,
      score,
      reasoning: "r",
      raw: "",
      durationMs: 1,
    });
    const pass = combineOrders(outcome(0.9), outcome(0.2), 0.7); // output 0.9 and 0.8
    expect(pass.score).toBeCloseTo(0.8);
    const split = combineOrders(outcome(0.9), outcome(0.9), 0.7); // output 0.9 and 0.1
    expect(split.score).toBeUndefined();
    expect(split.inconclusive).toBe(
      "the two orders disagreed (original first: pass 0.90; output first: fail 0.10)",
    );
    const lost = combineOrders(
      outcome(0.9),
      { kind: "inconclusive", reason: "timed out", durationMs: 1 },
      0.7,
    );
    expect(lost.inconclusive).toBe("a judge call gave no answer: timed out");
    expect(orderBias([pass, split, lost], 0.7)).toMatchObject({
      pairs: 2,
      changed: 1,
      rate: 0.5,
      favouredSecond: 1,
    });
  });

  it("is shown in the CLI summary and the report, and never coloured", async () => {
    const all = cases(8);
    const results = await calibrate(all, { provider: alwaysSecond(), runs: 2 });

    expect(formatCalibration(results[0]!)).toContain(
      "100% of 16 paired runs changed; the judge favoured the text read first 0 times and the text read second 16 times",
    );
    const html = renderReport(mergeCalibrations(undefined, results));
    expect(html).toContain("<h3>Order bias</h3>");
    expect(html).toContain("Favoured the text read second");
    const section =
      /<h3>Order bias<\/h3>.*?<h3>End to end<\/h3>/s.exec(html)?.[0] ?? "";
    expect(section).not.toMatch(/tone-(good|warning|critical)/);
  });
});
