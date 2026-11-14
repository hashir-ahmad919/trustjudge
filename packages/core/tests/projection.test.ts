import { describe, expect, it } from "vitest";
import {
  calibrate,
  FakeProvider,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { renderReport } from "../src/calibration/report";
import { mergeCalibrations } from "../src/calibration/file";
import { decideVote, votesDisagree, type Vote } from "../src/judge/vote";
import {
  projectionSizes,
  projectSamples,
  runGroups,
  type ProjectionCase,
} from "../src/calibration/projection";
import { formatCalibration } from "../src/cli/format";

describe("decideVote (the rule behind samples: N)", () => {
  it.each<[Vote[], Vote]>([
    [["pass", "pass", "pass"], "pass"],
    [["pass", "fail", "pass"], "pass"],
    [["fail", "fail", "pass"], "fail"],
    [["pass", "inconclusive", "pass"], "pass"],
    [["pass", "inconclusive", "inconclusive"], "inconclusive"],
    [["pass", "fail", "inconclusive"], "inconclusive"],
    [["inconclusive", "inconclusive", "inconclusive"], "inconclusive"],
    [["pass", "fail"], "inconclusive"],
    [["pass"], "pass"],
    [["pass", "pass", "fail", "fail", "inconclusive"], "inconclusive"],
    [["pass", "pass", "pass", "fail", "inconclusive"], "pass"],
  ])("%j gives %s", (votes, expected) => {
    expect(decideVote(votes)).toBe(expected);
  });

  it("reports disagreement only when the votes differ", () => {
    expect(votesDisagree(["pass", "pass"])).toBe(false);
    expect(votesDisagree(["pass", "inconclusive"])).toBe(true);
  });
});

describe("runGroups and projectionSizes", () => {
  it("picks every group of n runs", () => {
    expect(runGroups(3, 3)).toEqual([[0, 1, 2]]);
    expect(runGroups(5, 3)).toHaveLength(10);
    expect(runGroups(4, 2)).toEqual([
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ]);
  });

  it("caps the groups so many runs stay cheap", () => {
    expect(runGroups(30, 5).length).toBe(500);
  });

  it("projects 3 by default, and 5 only from 5 runs", () => {
    expect(projectionSizes(1)).toEqual([]);
    expect(projectionSizes(2)).toEqual([]);
    expect(projectionSizes(3)).toEqual([3]);
    expect(projectionSizes(4)).toEqual([3]);
    expect(projectionSizes(5)).toEqual([3, 5]);
    expect(projectionSizes(10)).toEqual([3, 5]);
  });
});

describe("projectSamples", () => {
  const cases: ProjectionCase[] = [
    // A timeout in the middle run, as on facts-014: a single call is lost, the vote is not.
    {
      human: "pass",
      votes: ["pass", "inconclusive", "pass"],
      precheckFailed: false,
    },
    { human: "fail", votes: ["fail", "pass", "fail"], precheckFailed: false },
    {
      human: "fail",
      votes: ["pass", "inconclusive", "inconclusive"],
      precheckFailed: false,
    },
    { human: "pass", votes: ["pass", "pass", "pass"], precheckFailed: false },
  ];

  it("applies the voting rule per case and counts only majority verdicts as answers", () => {
    const p = projectSamples(cases, 3)!;
    expect(p).toMatchObject({
      n: 3,
      cases: 4,
      groups: 4,
      inconclusiveRate: 0.25,
      disagreedCases: 3,
    });
    // A pass, B fail, D pass are answers and all correct; C had no majority.
    expect(p.judge).toMatchObject({ total: 3, accuracy: 1 });
    // End to end the no-majority case counts as a fail, which is right for a human-fail case.
    expect(p.endToEnd.accuracy).toBe(1);
  });

  it("counts a case the precheck fails as a fail end to end, whatever the votes", () => {
    const p = projectSamples(
      [
        {
          human: "fail",
          votes: ["pass", "pass", "pass"],
          precheckFailed: true,
        },
      ],
      3,
    )!;
    expect(p.endToEnd.confusion.caughtFailures).toBe(1);
    expect(p.judge.confusion.missedFailures).toBe(1);
  });

  it("says when the stability of the voted verdict cannot be measured", () => {
    expect(projectSamples(cases, 3)?.stabilityMeasurable).toBe(false);
    const six = cases.map((c) => ({ ...c, votes: [...c.votes, ...c.votes] }));
    expect(projectSamples(six, 3)?.stabilityMeasurable).toBe(true);
  });

  it("uses every group of 3 when there are more runs", () => {
    const five = [
      {
        human: "pass" as const,
        votes: ["pass", "pass", "pass", "pass", "fail"] as Vote[],
        precheckFailed: false,
      },
    ];
    // 10 groups; the 4 containing the failing run still vote pass (2 of 3 at worst).
    const p = projectSamples(five, 3)!;
    expect(p.groups).toBe(10);
    expect(p.judge.accuracy).toBe(1);
    expect(p.disagreedCases).toBe(1);
  });

  it("is undefined with fewer runs than n", () => {
    expect(projectSamples(cases, 5)).toBeUndefined();
  });
});

describe("calibrate: samples projection", () => {
  const make = (n: number): GoldenCase[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `t-${i}`,
      matcher: "toMatchTone" as const,
      tone: "calm",
      output: `Message ${i} here.`,
      human: i % 2 ? ("pass" as const) : ("fail" as const),
      source: { file: "x.jsonl", line: i + 1 },
    }));
  const judgeFor = (
    cases: GoldenCase[],
    misfire: (id: string, run: number) => boolean,
  ) => {
    const seen = new Map<string, number>();
    return new FakeProvider((request: JudgeRequest) => {
      const golden = cases.find((g) =>
        request.user.includes(`\n${g.output}\n`),
      )!;
      const run = seen.get(golden.id) ?? 0;
      seen.set(golden.id, run + 1);
      if (misfire(golden.id, run)) {
        return "not json";
      }
      return JSON.stringify({
        reasoning: "x",
        score: golden.human === "pass" ? 0.9 : 0.1,
      });
    });
  };

  it("projects 3 at 3 runs, adds 5 at 5 runs, and nothing below 3 runs", async () => {
    const cases = make(6);
    const sizes = async (runs: number) =>
      (
        await calibrate(cases, { provider: judgeFor(cases, () => false), runs })
      )[0]?.samplesProjection?.map((p) => p.n);
    expect(await sizes(2)).toBeUndefined();
    expect(await sizes(3)).toEqual([3]);
    expect(await sizes(5)).toEqual([3, 5]);
  });

  it("shows a lost call recovered by voting, and leaves the verdict on single calls", async () => {
    // 32 cases, one call lost in 3 runs (like facts-014): single-call end to end loses a call,
    // the voted verdict does not. The calibration verdict must not change because of it.
    const cases = make(32);
    const [result] = await calibrate(cases, {
      provider: judgeFor(cases, (id, run) => id === "t-5" && run === 1),
      runs: 3,
      concurrency: 1,
    });
    const projection = result?.samplesProjection?.[0];

    expect(result?.judgeStats.inconclusiveRate).toBeCloseTo(1 / 96);
    expect(projection?.inconclusiveRate).toBe(0);
    expect(projection?.endToEnd.accuracy).toBe(1);
    expect(result?.endToEnd.accuracy).toBeLessThan(1);
    expect(projection?.disagreedCases).toBe(1);
    // Verdict rules are unchanged: still decided by single-call stats.
    expect(result?.verdict).toBe("TRUSTED");
  });

  it("is printed in the CLI summary and drawn as separate grey tiles in the report", async () => {
    const cases = make(32);
    const results = await calibrate(cases, {
      provider: judgeFor(cases, () => false),
      runs: 3,
    });

    const text = formatCalibration(results[0]!);
    expect(text).toContain(
      "If you use samples: 3 (same judge calls, no extra cost; the verdict above stays single-call)",
    );
    expect(text).toContain(
      "how stable the voted verdict is needs --runs 6 or more",
    );

    const html = renderReport(mergeCalibrations(undefined, results));
    expect(html).toContain("If you use <code>samples: 3</code>");
    expect(html).toContain(
      "3 samples means 3 times the judge calls in every test",
    );
    const section =
      /If you use <code>samples: 3<\/code>.*?<h3>Cases<\/h3>/s.exec(
        html,
      )?.[0] ?? "";
    expect(section).not.toMatch(/tone-(good|warning|critical)/);
    expect(section).not.toContain("meter-mark");
  });
});
