import { describe, expect, it } from "vitest";
import {
  calibrate,
  FakeProvider,
  toBeImprovementOf,
  toSatisfyRubric,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { parseJudgeResponse } from "../src/judge/parse";
import { blockText, readBlocks } from "./helpers/blocks";

const reply = (score: number) => JSON.stringify({ reasoning: "r", score });

describe("scores are kept to 2 decimals", () => {
  it.each([
    [0.8333, 0.83],
    [0.706, 0.71],
    [0.704, 0.7],
    [0.999, 1],
    [0.001, 0],
    [0.5, 0.5],
  ])("a reply of %s is stored as %s", (raw, stored) => {
    expect(parseJudgeResponse(reply(raw))).toMatchObject({
      ok: true,
      score: stored,
    });
  });

  it("still rejects a reply outside 0 to 1 before rounding", () => {
    expect(parseJudgeResponse(reply(1.004)).ok).toBe(false);
    expect(parseJudgeResponse(reply(-0.004)).ok).toBe(false);
  });

  it("makes the stored score, the displayed score and the decision the same number", async () => {
    // 0.696 shows as 0.70. It must also PASS a threshold of 0.70, not fail
    // while appearing to equal it.
    const verdict = await toSatisfyRubric("text", "is polite", {
      provider: new FakeProvider(reply(0.696)),
      threshold: 0.7,
      calibration: false,
    });
    expect(verdict).toMatchObject({
      status: "pass",
      score: 0.7,
      reason: "judge score 0.70 meets threshold 0.70",
    });
  });

  it("leaves no floating point noise after flipping a reading order", async () => {
    const original = "pls send it";
    const provider = new FakeProvider((request: JudgeRequest) =>
      JSON.stringify({
        reasoning: "r",
        score: blockText(request, "text_a") === original ? 0.2 : 0.8,
      }),
    );
    const verdict = await toBeImprovementOf(
      "Please send it.",
      original,
      "is more polite",
      {
        provider,
        calibration: false,
      },
    );
    // 1 - 0.8 is 0.19999999999999996 in floating point. It must be stored as 0.2.
    expect(verdict.score).toBe(0.2);
    expect(verdict.judge?.orders?.swapped.outputScore).toBe(0.2);
  });
});

describe("calibration says in plain words when order disagreement is behind a verdict", () => {
  const cases = (n: number): GoldenCase[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `imp-${i}`,
      matcher: "toBeImprovementOf" as const,
      rubricId: "polite",
      rubric: "is more polite",
      original: `pls do thing ${i}`,
      output: `Could you please do thing ${i}?`,
      human: i % 2 ? ("pass" as const) : ("fail" as const),
      source: { file: "x.jsonl", line: i + 1 },
    }));
  const contentJudge = (all: GoldenCase[]) =>
    new FakeProvider((request: JudgeRequest) => {
      const golden = all.find((g) =>
        readBlocks(request).blocks.some((b) => b.text === g.original),
      )!;
      const outputScore = golden.human === "pass" ? 0.9 : 0.1;
      const first = blockText(request, "text_a") === golden.original;
      return reply(
        first ? outputScore : Math.round((1 - outputScore) * 100) / 100,
      );
    });
  const sentence =
    "Order disagreement is behind this: in 64 of 64 paired runs the judge gave a different verdict depending on which text it read first (it favoured the text read first 0 times and the text read second 64 times). It is going by position, not by content.";

  it("explains a position-biased judge's DO NOT USE", async () => {
    const [result] = await calibrate(cases(32), {
      provider: new FakeProvider(reply(1)),
      runs: 2,
    });
    expect(result?.verdict).toBe("DO NOT USE");
    expect(result?.verdictReasons).toContain(sentence);
  });

  it("explains it under INSUFFICIENT DATA too", async () => {
    const [result] = await calibrate(cases(8), {
      provider: new FakeProvider(reply(1)),
      runs: 2,
    });
    expect(result?.verdict).toBe("INSUFFICIENT DATA");
    expect(result?.verdictReasons.at(-1)).toMatch(
      /^Order disagreement is behind this: in 16 of 16/,
    );
  });

  it("says nothing of the kind for a judge that goes by content", async () => {
    const all = cases(32);
    const [result] = await calibrate(all, {
      provider: contentJudge(all),
      runs: 3,
    });
    expect(result?.verdict).toBe("TRUSTED");
    expect(result?.verdictReasons.join(" ")).not.toContain(
      "Order disagreement",
    );
  });

  it("does not add it for a matcher that is not pairwise", async () => {
    const tone: GoldenCase[] = Array.from({ length: 4 }, (_, i) => ({
      id: `t-${i}`,
      matcher: "toMatchTone" as const,
      tone: "calm",
      output: `Message ${i}.`,
      human: "pass" as const,
      source: { file: "x.jsonl", line: i + 1 },
    }));
    const [result] = await calibrate(tone, {
      provider: new FakeProvider(reply(0.9)),
      runs: 2,
    });
    expect(result?.verdictReasons.join(" ")).not.toContain(
      "Order disagreement",
    );
  });
});
