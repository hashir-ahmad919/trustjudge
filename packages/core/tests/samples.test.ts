import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import {
  FakeProvider,
  formatVerdict,
  toSatisfyRubric,
  TrustjudgeUsageError,
} from "../src";
import { JUDGED_MATCHERS, REWRITE } from "./helpers/judgedMatchers";

let warnSpy: MockInstance<typeof console.warn>;
beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A judge that replies with these, in order: a number is a score, a string is a raw (bad) reply. */
function judgeSaying(...replies: Array<number | string>) {
  return new FakeProvider(
    replies.map((reply) =>
      typeof reply === "number"
        ? { score: reply, reasoning: `scored ${reply}` }
        : reply,
    ),
  );
}

const ask = (provider: FakeProvider, samples: number, extra = {}) =>
  toSatisfyRubric("Dear customer, thank you.", "is polite", {
    provider,
    samples,
    calibration: false,
    ...extra,
  });

describe("samples: majority voting", () => {
  it("asks the judge `samples` times and passes on a unanimous pass, without warning", async () => {
    const provider = judgeSaying(0.9, 0.8, 0.85);
    const verdict = await ask(provider, 3);

    expect(provider.calls).toHaveLength(3);
    expect(verdict).toMatchObject({
      status: "pass",
      outcome: "pass",
      score: 0.85,
      reason:
        "3 of 3 judge samples say pass (median score 0.85, threshold 0.70)",
    });
    expect(verdict.judge?.samples?.map((s) => s.vote)).toEqual([
      "pass",
      "pass",
      "pass",
    ]);
    expect(verdict.warnings).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("goes with the majority and reports the disagreement as a flakiness warning", async () => {
    const verdict = await ask(judgeSaying(0.9, 0.4, 0.8), 3);

    expect(verdict).toMatchObject({ status: "pass", score: 0.8 });
    const warning =
      "toSatisfyRubric: judge samples disagreed (pass, fail, pass), so the judge may be unreliable on this input";
    expect(verdict.warnings).toEqual([warning]);
    expect(warnSpy).toHaveBeenCalledWith(warning);
    expect(formatVerdict(verdict)).toContain(
      "samples:    pass 0.90, fail 0.40, pass 0.80",
    );
    expect(formatVerdict(verdict)).toContain(`warning:    ${warning}`);
  });

  it("fails on a majority fail", async () => {
    const verdict = await ask(judgeSaying(0.9, 0.3, 0.2), 3);
    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      score: 0.3,
    });
    expect(verdict.reason).toBe(
      "2 of 3 judge samples say fail (median score 0.30, threshold 0.70)",
    );
  });

  it("shows the reasoning of the sample closest to the median of the winning side", async () => {
    const verdict = await ask(judgeSaying(0.95, 0.75, 0.1, 0.8, 0.9), 5);
    expect(verdict.score).toBe(0.8);
    expect(verdict.judge?.reasoning).toBe("scored 0.8");
  });

  it("passes when most of ALL samples pass, even if one was inconclusive", async () => {
    const verdict = await ask(judgeSaying(0.9, "not json", 0.8), 3);
    expect(verdict.status).toBe("pass");
    expect(verdict.warnings?.[0]).toContain("(pass, inconclusive, pass)");
  });

  it("never passes on a minority: one pass and two inconclusive is inconclusive", async () => {
    const verdict = await ask(judgeSaying(0.9, "not json", "not json"), 3);
    expect(verdict).toMatchObject({
      status: "inconclusive",
      outcome: "fail",
      reason: "judge samples gave no majority (1 pass, 0 fail, 2 inconclusive)",
    });
    expect(verdict.score).toBeUndefined();
  });

  it("treats a tie as inconclusive", async () => {
    const verdict = await ask(judgeSaying(0.9, 0.2), 2);
    expect(verdict).toMatchObject({ status: "inconclusive", outcome: "fail" });
  });

  it("says so when every sample was inconclusive", async () => {
    const verdict = await ask(judgeSaying("nope", "nope", "nope"), 3);
    expect(verdict.reason).toMatch(
      /^all 3 judge samples were inconclusive: judge reply could not be parsed/,
    );
  });

  it("respects onInconclusive: 'skip' for a split vote", async () => {
    const verdict = await ask(judgeSaying(0.9, 0.2), 2, {
      onInconclusive: "skip",
    });
    expect(verdict.outcome).toBe("skip");
  });

  it("defaults to a single call", async () => {
    const provider = judgeSaying(0.9);
    const verdict = await toSatisfyRubric("Dear customer.", "is polite", {
      provider,
      calibration: false,
    });
    expect(provider.calls).toHaveLength(1);
    expect(verdict.judge?.samples).toBeUndefined();
  });

  it.each([0, 1.5, -1])("rejects samples: %s", async (samples) => {
    await expect(ask(judgeSaying(0.9), samples)).rejects.toThrow(
      TrustjudgeUsageError,
    );
  });

  it.each(JUDGED_MATCHERS.map((m) => [m.matcher, m] as const))(
    "%s never passes with samples when the judge cannot answer",
    async (_name, { run }) => {
      const verdict = await run(REWRITE, {
        provider: new FakeProvider(new Error("ECONNRESET")),
        samples: 3,
        calibration: false,
      });
      expect(verdict.status).toBe("inconclusive");
      expect(verdict.outcome).toBe("fail");
    },
  );
});
