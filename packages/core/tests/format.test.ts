import { describe, expect, it } from "vitest";
import {
  FakeProvider,
  formatVerdict,
  toBeWithinLengthOf,
  toSatisfyRubric,
} from "../src";

// Design rule 3: every verdict explains itself.

describe("formatVerdict", () => {
  it("shows matcher, score, threshold, judge model, reasoning, rubric and output on failure", async () => {
    const provider = new FakeProvider(
      { score: 0.4, reasoning: "Uses slang throughout." },
      { model: "test-model-1" },
    );
    const verdict = await toSatisfyRubric(
      "yo this deal slaps",
      "is written formally",
      { provider },
    );
    const message = formatVerdict(verdict);

    expect(message).toContain("trustjudge toSatisfyRubric: FAIL");
    expect(message).toContain("score:      0.40 (threshold 0.70)");
    expect(message).toContain("fake / test-model-1, prompt rubric v2");
    expect(message).toContain('reasoning:  "Uses slang throughout."');
    expect(message).toContain('rubric:     "is written formally"');
    expect(message).toContain('output:     "yo this deal slaps"');
    expect(message).toContain("decided by: LLM judge");
  });

  it("explains that an inconclusive verdict counts as a failure, and shows the raw reply", async () => {
    const provider = new FakeProvider("Sorry, I cannot help with that.");
    const verdict = await toSatisfyRubric("text", "rubric", { provider });
    const message = formatVerdict(verdict);

    expect(message).toContain("INCONCLUSIVE, counted as a failure");
    expect(message).toContain(
      "judge reply could not be parsed: reply was not valid JSON",
    );
    expect(message).toContain('raw reply:  "Sorry, I cannot help with that."');
  });

  it("says when the judge was not called", async () => {
    const provider = new FakeProvider({ score: 1, reasoning: "ok" });
    const message = formatVerdict(
      await toSatisfyRubric("", "rubric", { provider }),
    );
    expect(message).toContain(
      "decided by: deterministic precheck (judge not called)",
    );
  });

  it("shows measured lengths for the length matcher", () => {
    const verdict = toBeWithinLengthOf("a".repeat(30), "a".repeat(20), {
      maxRatio: 1.2,
    });
    expect(formatVerdict(verdict)).toContain(
      "measured:   outputChars=30, originalChars=20, ratio=1.50",
    );
  });

  it("truncates long text and says how much was cut", () => {
    const verdict = toBeWithinLengthOf("x".repeat(2000), "short", {
      maxChars: 10,
    });
    const message = formatVerdict(verdict, { maxChars: 50 });
    expect(message).toContain(
      `"${"x".repeat(50)}"... [truncated, 1950 more chars]`,
    );
    expect(message.length).toBeLessThan(1000);
  });
});
