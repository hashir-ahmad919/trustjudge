import { describe, expect, it } from "vitest";
import { FakeProvider, TrustjudgeUsageError } from "../src";
import { readBlocks } from "./helpers/blocks";
import { JUDGED_MATCHERS, REWRITE } from "./helpers/judgedMatchers";

// Rules every judged matcher must follow. A new matcher only needs adding to
// JUDGED_MATCHERS to be held to all of them.

describe.each(JUDGED_MATCHERS)(
  "$matcher",
  ({ matcher, promptId, promptVersion, run, sends }) => {
    it("passes when the judge score meets the threshold, and records the prompt", async () => {
      const provider = new FakeProvider({
        score: 0.9,
        reasoning: "Looks right.",
      });
      const verdict = await run(REWRITE, { provider });

      expect(verdict).toMatchObject({
        matcher,
        status: "pass",
        outcome: "pass",
        stage: "judge",
        score: 0.9,
        threshold: 0.7,
      });
      expect(verdict.judge).toMatchObject({
        model: "fake-judge",
        promptId,
        promptVersion,
        reasoning: "Looks right.",
      });
    });

    it("fails when the judge score is below the threshold", async () => {
      const provider = new FakeProvider({
        score: 0.2,
        reasoning: "Not right.",
      });
      const verdict = await run(REWRITE, { provider });
      expect(verdict).toMatchObject({
        status: "fail",
        outcome: "fail",
        stage: "judge",
      });
    });

    it("sends its inputs to the judge in marked blocks", async () => {
      const provider = new FakeProvider({ score: 1, reasoning: "ok" });
      await run(REWRITE, { provider });

      expect(provider.calls).toHaveLength(1);
      expect(readBlocks(provider.calls[0]!).blocks).toEqual(sends(REWRITE));
      expect(provider.calls[0]?.system).toContain(
        "Reply with ONLY a JSON object",
      );
    });

    it("fails empty output at the precheck without calling the judge", async () => {
      const provider = new FakeProvider({ score: 1, reasoning: "would pass" });
      const verdict = await run("   ", { provider });

      expect(verdict).toMatchObject({ status: "fail", stage: "precheck" });
      expect(provider.calls).toHaveLength(0);
    });

    it("throws a usage error when no provider is configured", async () => {
      await expect(run(REWRITE)).rejects.toThrow(TrustjudgeUsageError);
    });
  },
);
