import { describe, expect, it } from "vitest";
import {
  FakeProvider,
  mergeHedgeWords,
  toNotInventFactsFrom,
  TrustjudgeUsageError,
  withMatcherDefaults,
} from "../src";

describe("mergeHedgeWords", () => {
  it("uses whichever side is set when the other is not", () => {
    expect(mergeHedgeWords(undefined, undefined)).toBeUndefined();
    expect(mergeHedgeWords({ strict: true }, undefined)).toEqual({
      strict: true,
    });
    expect(mergeHedgeWords(undefined, { add: ["normally"] })).toEqual({
      add: ["normally"],
    });
  });

  it("keeps a strict default when the call only adds words", () => {
    expect(mergeHedgeWords({ strict: true }, { add: ["normally"] })).toEqual({
      add: ["normally"],
      strict: true,
    });
  });

  it("takes strict from the call when the call sets it", () => {
    expect(mergeHedgeWords({ strict: true }, { strict: false })).toEqual({
      strict: false,
    });
    expect(mergeHedgeWords({ strict: false }, { strict: true })).toEqual({
      strict: true,
    });
  });

  it("combines add and remove lists, default first", () => {
    expect(
      mergeHedgeWords(
        { add: ["normally"], remove: ["may"] },
        { add: ["as a rule"], remove: ["around"] },
      ),
    ).toEqual({
      add: ["normally", "as a rule"],
      remove: ["may", "around"],
    });
  });

  it("passes an invalid value through, so the matcher reports it", () => {
    expect(
      mergeHedgeWords({ add: ["normally"] }, { add: "as a rule" as never }),
    ).toEqual({ add: "as a rule" });
    expect(mergeHedgeWords({ strict: true }, "strict" as never)).toBe("strict");
  });
});

describe("withMatcherDefaults", () => {
  const provider = new FakeProvider({ score: 1, reasoning: "ok" });

  it("replaces other options, as before", () => {
    const other = new FakeProvider({ score: 0, reasoning: "no" });
    expect(
      withMatcherDefaults(
        { provider, threshold: 0.8, samples: 3 },
        { provider: other, threshold: 0.9 },
      ),
    ).toEqual({ provider: other, threshold: 0.9, samples: 3 });
  });

  it("merges hedgeWords", () => {
    expect(
      withMatcherDefaults(
        { provider, hedgeWords: { strict: true, add: ["normally"] } },
        { hedgeWords: { add: ["as a rule"] } },
      ),
    ).toEqual({
      provider,
      hedgeWords: { add: ["normally", "as a rule"], strict: true },
    });
  });

  it("leaves hedgeWords out when neither side sets it", () => {
    expect(withMatcherDefaults({ provider }, undefined)).toEqual({ provider });
  });

  it("an invalid merged value is still a usage error in the matcher", async () => {
    const options = withMatcherDefaults(
      { provider, hedgeWords: { add: ["normally"] } },
      { hedgeWords: { add: "as a rule" as never } },
    );
    await expect(toNotInventFactsFrom("x", "y", options)).rejects.toThrow(
      TrustjudgeUsageError,
    );
  });
});
