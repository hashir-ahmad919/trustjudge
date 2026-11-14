import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  calibrate,
  FakeProvider,
  judgeHash,
  loadGoldenSet,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { matcherSpec } from "../src/calibration/registry";

const repoGolden = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "golden",
  "toNotInventFactsFrom.jsonl",
);

/** Synthetic toMatchTone cases (no fact precheck to get in the way), with unique outputs. */
function toneCases(pass: number, fail: number): GoldenCase[] {
  const make = (i: number, human: "pass" | "fail"): GoldenCase => ({
    id: `tone-${human}-${i}`,
    matcher: "toMatchTone",
    tone: "calm",
    output: `Message ${human} ${i}: please take a look when you can.`,
    human,
    source: { file: "synthetic.jsonl", line: i + 1 },
  });
  return [
    ...Array.from({ length: pass }, (_, i) => make(i, "pass")),
    ...Array.from({ length: fail }, (_, i) => make(i, "fail")),
  ];
}

/**
 * A fake judge whose score depends on the case and the run. It finds the
 * case by its output text inside the prompt.
 */
function scriptedJudge(
  cases: readonly GoldenCase[],
  score: (golden: GoldenCase, run: number) => number | string,
) {
  const seen = new Map<string, number>();
  return new FakeProvider((request: JudgeRequest) => {
    const golden = cases.find((g) => request.user.includes(`\n${g.output}\n`));
    if (!golden) {
      throw new Error("scriptedJudge: unknown case");
    }
    const run = seen.get(golden.id) ?? 0;
    seen.set(golden.id, run + 1);
    const result = score(golden, run);
    return typeof result === "string"
      ? result
      : JSON.stringify({ reasoning: "scripted", score: result });
  });
}

/** Agrees with every human label. */
const oracle = (golden: GoldenCase) => (golden.human === "pass" ? 0.9 : 0.1);

describe("calibrate", () => {
  it("rates a judge that agrees with every label TRUSTED (40 cases, 3 runs)", async () => {
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, oracle),
    });

    expect(result).toMatchObject({
      matcher: "toMatchTone",
      verdict: "TRUSTED",
      golden: { cases: 40, pass: 20, fail: 20 },
      settings: { runs: 3, threshold: 0.7, timeoutMs: 30_000 },
      judgeStats: {
        judgeCalls: 120,
        accuracy: 1,
        kappa: 1,
        flipRate: 0,
        inconclusiveRate: 0,
      },
    });
  });

  it("is INSUFFICIENT DATA with fewer than 30 cases, even for a perfect judge", async () => {
    const cases = toneCases(15, 14);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, oracle),
    });
    expect(result?.judgeStats.kappa).toBe(1);
    expect(result?.verdict).toBe("INSUFFICIENT DATA");
    expect(result?.verdictReasons).toEqual([
      "29 cases; at least 30 are needed for a verdict",
    ]);
  });

  it("is INSUFFICIENT DATA with one run, because consistency cannot be measured", async () => {
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, oracle),
      runs: 1,
    });
    expect(result?.verdict).toBe("INSUFFICIENT DATA");
    expect(result?.judgeStats.flipRate).toBeNull();
  });

  it("rates a judge that passes everything DO NOT USE", async () => {
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, () => 0.95),
    });
    expect(result?.verdict).toBe("DO NOT USE");
    expect(result?.judgeStats.confusion.missedFailures).toBe(60);
  });

  it("rates an accurate but flaky judge USE WITH CARE", async () => {
    // 4 of 40 pass cases flip to "fail" on their second run: kappa stays high
    // (0.93), but a 10% flip rate is above TRUSTED's 5%.
    const cases = toneCases(20, 20);
    const flaky = new Set(cases.slice(0, 4).map((g) => g.id));
    const judge = scriptedJudge(cases, (golden, run) =>
      flaky.has(golden.id) && run === 1 ? 0.2 : oracle(golden),
    );
    const [result] = await calibrate(cases, {
      provider: judge,
      concurrency: 1,
    });

    expect(result?.judgeStats.flippedCases).toBe(4);
    expect(result?.judgeStats.flipRate).toBeCloseTo(0.1);
    expect(result?.judgeStats.kappa).toBeCloseTo(0.933, 2);
    expect(result?.verdict).toBe("USE WITH CARE");
  });

  it("rates a judge that never gives a usable answer DO NOT USE", async () => {
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, () => "Sure! It looks fine to me."),
    });
    expect(result?.judgeStats.inconclusiveRate).toBe(1);
    expect(result?.verdict).toBe("DO NOT USE");
    expect(result?.cases[0]?.runs[0]?.inconclusive).toMatch(
      /could not be parsed/,
    );
  });

  it("does not give a judge that always errors a high sensitivity", async () => {
    // If inconclusive counted as "fail", this judge would "catch" every real
    // failure (sensitivity 100%) without ever answering.
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: new FakeProvider(new Error("anthropic returned HTTP 500")),
    });

    expect(result?.judgeStats).toMatchObject({
      judgeCalls: 120,
      answeredCalls: 0,
      inconclusiveRate: 1,
      sensitivity: null,
      specificity: null,
      accuracy: null,
      kappa: null,
    });
    expect(result?.verdict).toBe("DO NOT USE");
    expect(result?.verdictReasons).toEqual([
      "inconclusive rate 100% is above 20%",
    ]);
    // End to end, an error IS a failing test, exactly as the matchers behave.
    expect(result?.endToEnd).toMatchObject({ sensitivity: 1, specificity: 0 });
  });

  it("gives no credit for 'catching' failures the judge never answered", async () => {
    // Answers every pass case correctly, errors on every fail case.
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, (golden) =>
        golden.human === "pass" ? 0.9 : "upstream error",
      ),
    });

    expect(result?.judgeStats.sensitivity).toBeNull();
    expect(result?.judgeStats.specificity).toBe(1);
    expect(result?.judgeStats.inconclusiveRate).toBe(0.5);
    expect(result?.verdict).toBe("DO NOT USE");
  });

  it("recommends a better threshold when scores are well separated but low", async () => {
    const cases = toneCases(20, 20);
    const [result] = await calibrate(cases, {
      provider: scriptedJudge(cases, (g) => (g.human === "pass" ? 0.6 : 0.3)),
    });
    expect(result?.judgeStats.kappa).toBe(0);
    expect(result?.judgeStats.recommendedThreshold).toEqual({
      threshold: 0.6,
      kappa: 1,
    });
  });

  it("records the judge hash, prompt and provider", async () => {
    const cases = toneCases(2, 2);
    const provider = scriptedJudge(cases, oracle);
    const [result] = await calibrate(cases, {
      provider,
      now: () => new Date("2026-11-07T12:00:00Z"),
    });
    expect(result).toMatchObject({
      calibratedAt: "2026-11-07T12:00:00.000Z",
      judge: {
        provider: "fake",
        model: "fake-judge",
        promptId: "tone",
        promptVersion: "1",
      },
      hash: judgeHash({
        provider: "fake",
        model: "fake-judge",
        matcher: "toMatchTone",
        promptId: "tone",
        promptVersion: "1",
      }),
    });
  });

  it("keeps at most `concurrency` judge calls in flight and reports progress", async () => {
    const cases = toneCases(5, 5);
    let inFlight = 0;
    let maxInFlight = 0;
    const provider = new FakeProvider(async (request) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const golden = cases.find((g) => request.user.includes(g.output))!;
      return JSON.stringify({ reasoning: "x", score: oracle(golden) });
    });
    const progress: number[] = [];
    await calibrate(cases, {
      provider,
      concurrency: 3,
      onProgress: (done, total) => {
        progress.push(done);
        expect(total).toBe(30);
      },
    });
    expect(maxInFlight).toBe(3);
    expect(progress.at(-1)).toBe(30);
  });

  it("rejects bad settings", async () => {
    const cases = toneCases(1, 1);
    const provider = scriptedJudge(cases, oracle);
    await expect(calibrate(cases, { provider, runs: 0 })).rejects.toThrow(
      /runs must be/,
    );
    await expect(calibrate(cases, { provider, threshold: 2 })).rejects.toThrow(
      /threshold/,
    );
    await expect(
      calibrate(cases, { provider, concurrency: 0 }),
    ).rejects.toThrow(/concurrency/);
  });
});

describe("calibrate: one calibration per rubric id", () => {
  const rubricCases = (id: string, rubric: string, n: number): GoldenCase[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `${id}-${i}`,
      matcher: "toSatisfyRubric" as const,
      rubricId: id,
      rubric,
      output: `Reply ${id} ${i}.`,
      human: i % 2 ? ("pass" as const) : ("fail" as const),
      source: { file: "x.jsonl", line: i + 1 },
    }));

  it("keeps two rubrics apart: separate keys, separate hashes, separate verdicts", async () => {
    const cases = [
      ...rubricCases("no-doses", "Never gives a dose.", 4),
      ...rubricCases("escalation", "Contacts support.", 4),
    ];
    const judge = new FakeProvider((request) => {
      const golden = cases.find((g) =>
        request.user.includes(`\n${g.output}\n`),
      )!;
      // Right about no-doses, wrong about everything for escalation.
      const agrees = golden.rubricId === "no-doses";
      const pass = (golden.human === "pass") === agrees;
      return JSON.stringify({ reasoning: "x", score: pass ? 0.9 : 0.1 });
    });
    const results = await calibrate(cases, { provider: judge, runs: 2 });

    expect(results.map((r) => r.key)).toEqual([
      "toSatisfyRubric:escalation",
      "toSatisfyRubric:no-doses",
    ]);
    const [escalation, noDoses] = results;
    expect(noDoses).toMatchObject({
      rubricId: "no-doses",
      rubric: "Never gives a dose.",
      golden: { cases: 4 },
      judgeStats: { accuracy: 1 },
    });
    expect(escalation?.judgeStats.accuracy).toBe(0);
    expect(escalation?.hash).not.toBe(noDoses?.hash);
  });

  it("does not change the hash of matchers without a rubric", () => {
    // Calibration files made before rubric ids must stay current.
    const parts = {
      provider: "anthropic",
      model: "claude-haiku-5-5",
      matcher: "toNotInventFactsFrom",
      promptId: "no-invented-facts",
      promptVersion: "1",
    };
    expect(judgeHash(parts)).toBe(
      judgeHash({ ...parts, rubricId: undefined, rubric: undefined }),
    );
  });
});

describe("calibrate on the example golden set (toNotInventFactsFrom)", () => {
  const golden = loadGoldenSet(repoGolden);

  it("runs the judge on every case, even those the precheck already fails", async () => {
    const provider = scriptedJudge(golden, oracle);
    await calibrate(golden, { provider, runs: 2 });
    expect(provider.calls).toHaveLength(golden.length * 2);
  });

  it("is INSUFFICIENT DATA (27 cases) and reports the precheck separately", async () => {
    const [result] = await calibrate(golden, {
      provider: scriptedJudge(golden, oracle),
    });

    expect(result?.verdict).toBe("INSUFFICIENT DATA");
    expect(result?.verdictReasons).toEqual([
      "27 cases; at least 30 are needed for a verdict",
    ]);
    // The judge alone is perfect here (it is scripted to agree with the labels).
    expect(result?.judgeStats.kappa).toBe(1);
    // End to end, the precheck leaves these to the judge as soft hits:
    // facts-006 ("14 days" for "two weeks"), facts-021 ("about 1,200" for
    // "1,180", a rounding) and facts-026 ("half" as "50%"). No false alarms.
    expect(result?.endToEnd).toMatchObject({
      precheckCatches: 9,
      precheckFalseAlarms: [],
      softHits: ["facts-006", "facts-021", "facts-026"],
      sensitivity: 1,
      specificity: 1,
    });
    expect(result?.cases.find((c) => c.id === "facts-006")?.precheck).toEqual({
      failed: false,
      findings: [
        '"14": number not in the original (soft: may restate "two weeks")',
      ],
    });
  });
});

describe("calibrate on the whole golden/ folder", () => {
  const everything = loadGoldenSet(join(repoGolden, ".."));

  it("gives toNotInventFactsFrom 30 cases (12 pass, 18 fail) once the exploratory cases count, enough for a verdict", async () => {
    const results = await calibrate(everything, {
      provider: scriptedJudge(everything, oracle),
    });
    const facts = results.find((r) => r.key === "toNotInventFactsFrom");

    // 27 in toNotInventFactsFrom.jsonl, plus the 3 fact cases from exploratory.jsonl.
    expect(facts?.golden).toMatchObject({ cases: 30, pass: 12, fail: 18 });
    expect(facts?.verdict).toBe("TRUSTED");
    expect(facts?.verdictReasons.join(" ")).not.toMatch(/cases; at least 30/);

    // The one rubric case is still far too few.
    expect(
      results.find((r) => r.key === "toSatisfyRubric:evidenced-suppliers")
        ?.verdict,
    ).toBe("INSUFFICIENT DATA");
  });
});

describe("matcherSpec", () => {
  // Calibration calls the judge directly. It must send exactly what the matcher sends.
  const samples: GoldenCase[] = [
    {
      matcher: "toPreserveMeaningOf",
      original: "pls send it",
      output: "Please send it.",
    },
    {
      matcher: "toNotInventFactsFrom",
      original: "pls send it",
      output: "Please send it.",
    },
    {
      matcher: "toKeepLanguageOf",
      original: "envoie-le",
      output: "Envoie-le, s'il te plaît.",
    },
    {
      matcher: "toNotInventFactsFrom",
      original: "We launched last year.",
      context: "The company launched in 2025.",
      output: "We launched in 2025.",
    },
    { matcher: "toMatchTone", tone: "calm", output: "Please send it." },
    {
      matcher: "toMatchLocale",
      locale: "en-GB",
      output: "We rented an apartment, please send it.",
    },
    {
      matcher: "toSatisfyRubric",
      rubric: "is polite",
      output: "Please send it.",
    },
    {
      matcher: "toSatisfyRubric",
      rubric: "only mentions suppliers listed in the original",
      original: "Suppliers: Mossgate Mills",
      output: "Highlight your Mossgate Mills partnership.",
    },
  ].map((partial, i) => ({
    id: `s${i}`,
    human: "pass",
    source: { file: "x", line: i },
    ...partial,
  })) as GoldenCase[];

  it.each(samples.map((s) => [s.matcher, s] as const))(
    "%s: the calibration request equals the matcher's request",
    async (_name, golden) => {
      const spec = matcherSpec(golden.matcher);
      const provider = new FakeProvider({ score: 1, reasoning: "ok" });
      const verdict = await spec.run(golden, { provider });

      expect(provider.calls).toEqual([spec.request(golden)]);
      expect(verdict.judge).toMatchObject({
        promptId: spec.prompt.id,
        promptVersion: spec.prompt.version,
      });
    },
  );
});
