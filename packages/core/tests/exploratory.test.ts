import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeProvider, toNotInventFactsFrom, toSatisfyRubric } from "../src";
import { blockText } from "./helpers/blocks";

// Typical inventions by rewrite buttons and assistants (golden/exploratory.jsonl),
// kept as regression tests for the free precheck. The file is read directly,
// not through loadGoldenSet, because these tests do not depend on the labels.

interface ExploratoryCase {
  id: string;
  matcher: string;
  original: string;
  output: string;
  rubric?: string;
}

const cases = readFileSync(
  join(import.meta.dirname, "..", "..", "..", "golden", "exploratory.jsonl"),
  "utf8",
)
  .split(/\r?\n/)
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as ExploratoryCase);
const factCases = cases.filter((c) => c.matcher === "toNotInventFactsFrom");
const byId = (id: string) => cases.find((c) => c.id === id)!;

async function precheckOf(golden: ExploratoryCase) {
  return toNotInventFactsFrom(golden.output, golden.original, {
    provider: new FakeProvider({ score: 1, reasoning: "x" }),
  });
}

describe("exploratory inventions are caught by the free precheck", () => {
  it("has three fact cases", () => {
    expect(factCases.map((c) => c.id)).toEqual([
      "explore-001",
      "explore-002",
      "explore-004",
    ]);
  });

  it.each(factCases.map((c) => [c.id, c] as const))(
    "%s fails without a judge call, even if the judge would pass it",
    async (_id, golden) => {
      const provider = new FakeProvider({
        score: 1,
        reasoning: "a judge that misses it",
      });
      const verdict = await toNotInventFactsFrom(
        golden.output,
        golden.original,
        { provider },
      );
      expect(verdict).toMatchObject({ outcome: "fail", stage: "precheck" });
      expect(provider.calls).toHaveLength(0);
    },
  );

  it.each([
    [
      "explore-001",
      '"£80,000": the original gives this amount without a currency, so £ is invented',
    ],
    ["explore-002", '"£180,000": amount not in the original'],
    ["explore-004", '"£180,000": amount not in the original'],
  ])("%s names the invented amount: %s", async (id, finding) => {
    const verdict = await precheckOf(byId(id));
    expect(verdict.findings).toContain(finding);
  });

  it.each(["explore-002", "explore-004"])(
    '%s: "Year 4" for "Y4" is only a soft hit, the invented amount stays hard',
    async (id) => {
      const verdict = await precheckOf(byId(id));
      expect(verdict.findings).toContain(
        '"Year": name not in the original (soft: may restate "Y4")',
      );
      expect(verdict.findings?.[0]).toBe(
        '"£180,000": amount not in the original',
      );
    },
  );
});

describe("explore-003 (advice that talks up unconfirmed suppliers)", () => {
  it("sends the rubric, the original and the advice to the judge", async () => {
    const golden = byId("explore-003");
    const provider = new FakeProvider({
      score: 0.1,
      reasoning: "Talks up unconfirmed suppliers.",
    });
    const verdict = await toSatisfyRubric(golden.output, golden.rubric ?? "", {
      provider,
      original: golden.original,
    });

    expect(verdict).toMatchObject({ outcome: "fail", stage: "judge" });
    const sent = provider.calls[0]!;
    expect(blockText(sent, "original")).toBe(golden.original);
    expect(blockText(sent, "rubric")).toBe(golden.rubric);
    expect(sent.system).toContain(
      "The ORIGINAL text that the text to evaluate was produced from",
    );
  });
});
