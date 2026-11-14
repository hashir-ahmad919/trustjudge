import { describe, expect, it } from "vitest";
import { toBeWithinLengthOf, TrustjudgeUsageError } from "../src";

const original = "a".repeat(100);

describe("toBeWithinLengthOf", () => {
  it("passes when the output is inside every bound", () => {
    const verdict = toBeWithinLengthOf("b".repeat(120), original, {
      minRatio: 0.5,
      maxRatio: 1.5,
      maxChars: 200,
    });
    expect(verdict).toMatchObject({
      matcher: "toBeWithinLengthOf",
      status: "pass",
      outcome: "pass",
      stage: "deterministic",
      metrics: { outputChars: 120, originalChars: 100, ratio: 1.2 },
    });
    expect(verdict.judge).toBeUndefined();
  });

  it("fails above maxRatio and says how many chars were allowed", () => {
    const verdict = toBeWithinLengthOf("b".repeat(151), original, {
      maxRatio: 1.5,
    });
    expect(verdict.outcome).toBe("fail");
    expect(verdict.reason).toBe(
      "output is 151 chars but maxRatio 1.5 allows at most 150 (original is 100 chars)",
    );
  });

  it("fails below minRatio", () => {
    const verdict = toBeWithinLengthOf("b".repeat(49), original, {
      minRatio: 0.5,
    });
    expect(verdict.outcome).toBe("fail");
    expect(verdict.reason).toMatch(/minRatio 0.5 needs at least 50/);
  });

  it("fails above maxChars", () => {
    const verdict = toBeWithinLengthOf("b".repeat(281), original, {
      maxChars: 280,
    });
    expect(verdict.outcome).toBe("fail");
    expect(verdict.reason).toBe("output is 281 chars but maxChars is 280");
  });

  it("reports every broken bound at once", () => {
    const verdict = toBeWithinLengthOf("b".repeat(300), original, {
      maxRatio: 2,
      maxChars: 250,
    });
    expect(verdict.reason.split("; ")).toHaveLength(2);
  });

  it("treats the bounds as inclusive", () => {
    const verdict = toBeWithinLengthOf("b".repeat(150), original, {
      minRatio: 1.5,
      maxRatio: 1.5,
      maxChars: 150,
    });
    expect(verdict.outcome).toBe("pass");
  });

  it("is not fooled by floating point (100 * 1.15 is 114.999... in JavaScript)", () => {
    const verdict = toBeWithinLengthOf("b".repeat(115), original, {
      maxRatio: 1.15,
    });
    expect(verdict.outcome).toBe("pass");
  });

  it("counts emoji as one character each", () => {
    // "👍" is 2 UTF-16 units but 1 code point.
    const verdict = toBeWithinLengthOf("👍👍👍", "abc", { maxRatio: 1 });
    expect(verdict.metrics).toMatchObject({ outputChars: 3, originalChars: 3 });
    expect(verdict.outcome).toBe("pass");
  });

  it("fails empty output at the precheck, even when only maxChars is set", () => {
    // An AI feature that returns nothing must not look green just because "" is short.
    const verdict = toBeWithinLengthOf("", original, { maxChars: 500 });
    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      stage: "precheck",
    });
    expect(verdict.reason).toBe("output is empty");
  });

  describe("usage errors", () => {
    it("throws when no bound is given", () => {
      expect(() => toBeWithinLengthOf("x", "y", {})).toThrow(
        TrustjudgeUsageError,
      );
    });

    it("throws when minRatio is larger than maxRatio", () => {
      expect(() =>
        toBeWithinLengthOf("x", "y", { minRatio: 2, maxRatio: 1 }),
      ).toThrow(/minRatio \(2\) is larger than maxRatio \(1\)/);
    });

    it("throws on a negative bound", () => {
      expect(() => toBeWithinLengthOf("x", "y", { maxRatio: -1 })).toThrow(
        /maxRatio must be a non-negative number/,
      );
    });

    it("throws on a fractional maxChars", () => {
      expect(() => toBeWithinLengthOf("x", "y", { maxChars: 10.5 })).toThrow(
        /maxChars must be a whole number/,
      );
    });

    it("throws when a ratio is requested but the original is empty", () => {
      expect(() => toBeWithinLengthOf("x", "", { maxRatio: 2 })).toThrow(
        /original text is empty/,
      );
    });

    it("allows maxChars with an empty original", () => {
      expect(toBeWithinLengthOf("x", "", { maxChars: 10 }).outcome).toBe(
        "pass",
      );
    });
  });
});
