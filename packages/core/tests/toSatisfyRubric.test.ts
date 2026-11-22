import { describe, expect, it } from "vitest";
import { FakeProvider, toSatisfyRubric, TrustjudgeUsageError } from "../src";
import { readBlocks } from "./helpers/blocks";

describe("toSatisfyRubric", () => {
  it("passes when the judge score meets the threshold", async () => {
    const provider = new FakeProvider({
      score: 0.9,
      reasoning: "Formal and clear.",
    });
    const verdict = await toSatisfyRubric(
      "Dear customer, thank you.",
      "is formal",
      {
        provider,
      },
    );

    expect(verdict).toMatchObject({
      matcher: "toSatisfyRubric",
      status: "pass",
      outcome: "pass",
      stage: "judge",
      score: 0.9,
      threshold: 0.7,
    });
    expect(verdict.judge).toMatchObject({
      provider: "fake",
      model: "fake-judge",
      promptId: "rubric",
      promptVersion: "3",
      reasoning: "Formal and clear.",
    });
  });

  it("passes when the score is exactly the threshold", async () => {
    const provider = new FakeProvider({ score: 0.7, reasoning: "Borderline." });
    const verdict = await toSatisfyRubric("text", "rubric", { provider });
    expect(verdict.outcome).toBe("pass");
  });

  it("fails when the judge score is below the threshold", async () => {
    const provider = new FakeProvider({ score: 0.3, reasoning: "Too casual." });
    const verdict = await toSatisfyRubric("hey whats up", "is formal", {
      provider,
    });
    expect(verdict).toMatchObject({
      status: "fail",
      outcome: "fail",
      stage: "judge",
    });
    expect(verdict.reason).toBe("judge score 0.30 is below threshold 0.70");
  });

  it("respects a custom threshold", async () => {
    const provider = new FakeProvider({ score: 0.8, reasoning: "Good." });
    const verdict = await toSatisfyRubric("text", "rubric", {
      provider,
      threshold: 0.95,
    });
    expect(verdict.outcome).toBe("fail");
  });

  it("sends the rubric and output to the judge, wrapped in tags", async () => {
    const provider = new FakeProvider({ score: 1, reasoning: "ok" });
    await toSatisfyRubric("The rewritten pitch.", "mentions the price", {
      provider,
    });

    expect(provider.calls).toHaveLength(1);
    const sent = provider.calls[0]!;
    expect(readBlocks(sent).blocks).toEqual([
      { name: "rubric", text: "mentions the price" },
      { name: "text_to_evaluate", text: "The rewritten pitch." },
    ]);
    expect(sent.system).toContain("Reply with ONLY a JSON object");
  });

  describe("cheap checks first", () => {
    it.each([
      ["empty", ""],
      ["whitespace only", "  \n\t "],
    ])(
      "fails %s output at the precheck without calling the judge",
      async (_label, output) => {
        const provider = new FakeProvider({
          score: 1,
          reasoning: "would have passed",
        });
        const verdict = await toSatisfyRubric(output, "is formal", {
          provider,
        });

        expect(verdict).toMatchObject({
          status: "fail",
          outcome: "fail",
          stage: "precheck",
        });
        expect(verdict.judge).toBeUndefined();
        expect(provider.calls).toHaveLength(0);
      },
    );
  });

  describe("usage errors throw instead of producing a verdict", () => {
    const provider = new FakeProvider({ score: 1, reasoning: "ok" });

    it("throws when no provider is given", async () => {
      await expect(toSatisfyRubric("text", "rubric")).rejects.toThrow(
        TrustjudgeUsageError,
      );
      await expect(toSatisfyRubric("text", "rubric")).rejects.toThrow(
        /needs a judge provider/,
      );
    });

    it("throws on an empty rubric", async () => {
      await expect(toSatisfyRubric("text", "  ", { provider })).rejects.toThrow(
        /rubric must not be empty/,
      );
    });

    it("throws when output is not a string", async () => {
      await expect(
        toSatisfyRubric(42 as unknown as string, "rubric", { provider }),
      ).rejects.toThrow(/output must be a string, got number/);
    });

    it.each([-0.1, 1.5, Number.NaN])(
      "throws on threshold %s",
      async (threshold) => {
        await expect(
          toSatisfyRubric("text", "rubric", { provider, threshold }),
        ).rejects.toThrow(/threshold must be a number from 0 to 1/);
      },
    );

    it("throws on a non-positive timeout", async () => {
      await expect(
        toSatisfyRubric("text", "rubric", { provider, timeoutMs: 0 }),
      ).rejects.toThrow(/timeoutMs must be a positive number/);
    });

    it("still throws a usage error for empty output with no provider", async () => {
      // Config problems must surface even when a precheck would have failed anyway.
      await expect(toSatisfyRubric("", "rubric")).rejects.toThrow(
        /needs a judge provider/,
      );
    });
  });
});
