import { describe, expect, it } from "vitest";
import {
  FakeProvider,
  resolveOutcome,
  toSatisfyRubric,
  TrustjudgeUsageError,
  type JudgeProvider,
  type OnInconclusive,
} from "../src";
import { JUDGED_MATCHERS, REWRITE } from "./helpers/judgedMatchers";

// Design rule 1: no silent passes. These tests pin that rule down for every
// judged matcher.

const brokenJudges: Array<[string, () => JudgeProvider]> = [
  [
    "returns prose instead of JSON",
    () => new FakeProvider("Looks good to me!"),
  ],
  [
    "returns an out-of-range score",
    () => new FakeProvider('{"reasoning":"x","score":7}'),
  ],
  ["throws an error", () => new FakeProvider(new Error("ECONNRESET"))],
  [
    "never answers (timeout)",
    () =>
      new FakeProvider(
        () =>
          new Promise<string>(() => {
            // never resolves
          }),
      ),
  ],
];

// Every (matcher, broken judge) pair.
const cases = JUDGED_MATCHERS.flatMap((matcherCase) =>
  brokenJudges.map(
    ([label, makeProvider]) =>
      [matcherCase.matcher, label, matcherCase.run, makeProvider] as const,
  ),
);

describe("inconclusive judges never pass", () => {
  it.each(cases)(
    "%s FAILS by default when the judge %s",
    async (_matcher, _label, run, makeProvider) => {
      const verdict = await run(REWRITE, {
        provider: makeProvider(),
        timeoutMs: 20,
      });
      expect(verdict.status).toBe("inconclusive");
      expect(verdict.outcome).toBe("fail");
    },
  );

  it.each(cases)(
    "%s SKIPS (never passes) with onInconclusive: 'skip' when the judge %s",
    async (_matcher, _label, run, makeProvider) => {
      const verdict = await run(REWRITE, {
        provider: makeProvider(),
        timeoutMs: 20,
        onInconclusive: "skip",
      });
      expect(verdict.status).toBe("inconclusive");
      expect(verdict.outcome).toBe("skip");
    },
  );

  it("resolveOutcome has no setting that maps inconclusive to pass", () => {
    const settings: OnInconclusive[] = ["fail", "skip"];
    for (const setting of settings) {
      expect(resolveOutcome("inconclusive", setting)).not.toBe("pass");
    }
  });

  it.each(["pass", "ignore", true, undefined])(
    "rejects onInconclusive: %s at runtime",
    (value) => {
      expect(() =>
        resolveOutcome("inconclusive", value as OnInconclusive),
      ).toThrow(TrustjudgeUsageError);
    },
  );

  it("rejects onInconclusive: 'pass' passed through matcher options by plain JS users", async () => {
    await expect(
      toSatisfyRubric("text", "rubric", {
        provider: new FakeProvider({ score: 1, reasoning: "ok" }),
        onInconclusive: "pass" as OnInconclusive,
      }),
    ).rejects.toThrow(
      /no setting that turns an inconclusive judge into a pass/,
    );
  });
});
