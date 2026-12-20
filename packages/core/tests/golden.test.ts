import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GoldenSetError, loadGoldenSet, parseGoldenSet } from "../src";

const repoGolden = join(import.meta.dirname, "..", "..", "..", "golden");

/** One golden line, with overrides. Undefined values remove the field. */
function line(overrides: Record<string, unknown> = {}): string {
  const record: Record<string, unknown> = {
    id: "case-1",
    matcher: "toNotInventFactsFrom",
    original: "We raised 200k from angels.",
    output: "We secured 200k in angel funding.",
    human: "pass",
    ...overrides,
  };
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(record).filter(([, v]) => v !== undefined),
    ),
  );
}

/** The problems a golden set text produces. */
function problemsIn(text: string): string[] {
  try {
    parseGoldenSet(text, "test.jsonl");
  } catch (error) {
    if (error instanceof GoldenSetError) {
      return error.problems;
    }
    throw error;
  }
  return [];
}

describe("parseGoldenSet", () => {
  it("parses the example line from SPEC.md", () => {
    const text =
      '{"id":"facts-001","matcher":"toNotInventFactsFrom","original":"We raised 200k from angels.","output":"We secured £200k in angel funding.","human":"fail","note":"the original gives no currency, so adding £ invents one"}';
    expect(parseGoldenSet(text, "spec.jsonl")).toEqual([
      {
        id: "facts-001",
        matcher: "toNotInventFactsFrom",
        original: "We raised 200k from angels.",
        output: "We secured £200k in angel funding.",
        human: "fail",
        note: "the original gives no currency, so adding £ invents one",
        source: { file: "spec.jsonl", line: 1 },
      },
    ]);
  });

  it("skips blank lines, handles Windows line endings, and records line numbers", () => {
    const text = `${line({ id: "a" })}\r\n\r\n${line({ id: "b" })}\r\n`;
    const cases = parseGoldenSet(text, "test.jsonl");
    expect(cases.map((c) => [c.id, c.source.line])).toEqual([
      ["a", 1],
      ["b", 3],
    ]);
  });

  it("uses the argument field each matcher needs", () => {
    const text = [
      line({
        id: "t",
        matcher: "toMatchTone",
        original: undefined,
        tone: "calm",
      }),
      line({
        id: "r",
        matcher: "toSatisfyRubric",
        rubricId: "polite",
        original: undefined,
        rubric: "is polite",
      }),
    ].join("\n");
    expect(parseGoldenSet(text, "test.jsonl")).toMatchObject([
      { id: "t", tone: "calm" },
      { id: "r", rubric: "is polite" },
    ]);
  });

  it("accepts a context for toNotInventFactsFrom, and rejects it elsewhere", () => {
    const withContext = line({ context: "The company launched in 2025." });
    expect(parseGoldenSet(withContext, "test.jsonl")).toMatchObject([
      { context: "The company launched in 2025." },
    ]);
    expect(
      problemsIn(
        line({
          matcher: "toMatchTone",
          original: undefined,
          tone: "calm",
          context: "x",
        }),
      ),
    ).toEqual(['test.jsonl:1: "context" is not used by toMatchTone']);
    expect(problemsIn(line({ context: " " }))).toEqual([
      'test.jsonl:1: "context" must be a non-empty string when given',
    ]);
  });

  it("accepts an original as optional context for toSatisfyRubric", () => {
    const text = line({
      matcher: "toSatisfyRubric",
      rubricId: "supported",
      rubric: "only recommends what the source supports",
      original: "Suppliers: Mossgate Mills (no contract)",
    });
    expect(parseGoldenSet(text, "test.jsonl")).toMatchObject([
      {
        matcher: "toSatisfyRubric",
        rubricId: "supported",
        rubric: "only recommends what the source supports",
        original: "Suppliers: Mossgate Mills (no contract)",
      },
    ]);
  });

  it.each([
    ["broken JSON", "{not json", "test.jsonl:1: not valid JSON"],
    ["a JSON array", "[1, 2]", "test.jsonl:1: each line must be a JSON object"],
    ["a typo'd field", line({ humen: "pass" }), 'unknown field "humen"'],
    [
      "a missing id",
      line({ id: undefined }),
      '"id" must be a non-empty string',
    ],
    ["a non-string output", line({ output: 42 }), '"output" must be a string'],
    [
      "an unsure label",
      line({ human: "maybe" }),
      '"human" must be "pass" or "fail"',
    ],
    [
      "an unknown matcher",
      line({ matcher: "toBeNice" }),
      '"matcher" must be one of',
    ],
    [
      "a deterministic matcher",
      line({ matcher: "toBeWithinLengthOf" }),
      "toBeWithinLengthOf is deterministic, so it does not need calibrating",
    ],
    [
      "a missing original",
      line({ original: undefined }),
      'toNotInventFactsFrom needs a non-empty "original"',
    ],
    [
      "a field the matcher does not use",
      line({ tone: "calm" }),
      '"tone" is not used by toNotInventFactsFrom',
    ],
    [
      "a tone on a rubric case",
      line({
        matcher: "toSatisfyRubric",
        rubricId: "x",
        original: undefined,
        rubric: "x",
        tone: "calm",
      }),
      '"tone" is not used by toSatisfyRubric',
    ],
    [
      "an empty optional original",
      line({
        matcher: "toSatisfyRubric",
        rubricId: "x",
        rubric: "x",
        original: " ",
      }),
      '"original" must be a non-empty string when given',
    ],
    [
      "a rubric case without a rubricId",
      line({ matcher: "toSatisfyRubric", original: undefined, rubric: "x" }),
      'toSatisfyRubric needs a "rubricId"',
    ],
    [
      "a malformed rubricId",
      line({
        matcher: "toSatisfyRubric",
        rubricId: "No Doses!",
        original: undefined,
        rubric: "x",
      }),
      'needs a "rubricId": lower case letters',
    ],
    [
      "a rubricId on a matcher that has no rubric",
      line({ rubricId: "no-doses" }),
      '"rubricId" is only used by toSatisfyRubric',
    ],
    [
      "bad tags",
      line({ tags: "near-miss" }),
      '"tags" must be a list of non-empty strings',
    ],
  ])("reports %s", (_label, text, expected) => {
    expect(problemsIn(text).join("\n")).toContain(expected);
  });

  it("reports every problem at once, each with its line", () => {
    const text = [
      line({ id: "ok" }),
      "{oops",
      line({ id: "x", human: "yes" }),
    ].join("\n");
    expect(problemsIn(text)).toEqual([
      "test.jsonl:2: not valid JSON",
      'test.jsonl:3: "human" must be "pass" or "fail"',
    ]);
  });

  it("requires one rubric text per rubricId, across the whole set", () => {
    const rubricLine = (id: string, rubric: string) =>
      line({
        id,
        matcher: "toSatisfyRubric",
        rubricId: "no-doses",
        original: undefined,
        rubric,
      });
    const text = [
      rubricLine("a", "Never gives a dose."),
      rubricLine("b", "Never gives a dose."),
      rubricLine("c", "Rarely gives a dose."),
    ].join("\n");
    expect(problemsIn(text)).toEqual([
      'test.jsonl:3: rubricId "no-doses" has a different rubric text than at test.jsonl:1. Use one id per rule.',
    ]);
  });

  it("reports duplicate ids", () => {
    const text = [line({ id: "same" }), line({ id: "same" })].join("\n");
    expect(problemsIn(text)).toEqual([
      'test.jsonl:2: duplicate id "same" (first used at test.jsonl:1)',
    ]);
  });
});

describe("loadGoldenSet", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("loads every .jsonl file in a directory and checks ids across files", () => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-golden-"));
    writeFileSync(join(dir, "a.jsonl"), line({ id: "one" }));
    writeFileSync(join(dir, "b.jsonl"), line({ id: "one" }));
    writeFileSync(join(dir, "notes.txt"), "ignored");

    expect(() => loadGoldenSet(dir!)).toThrow(/duplicate id "one"/);
  });

  it("complains about a directory with no golden files", () => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-golden-"));
    expect(() => loadGoldenSet(dir!)).toThrow(/no .jsonl files found/);
  });

  it("does not read subfolders", () => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-golden-"));
    writeFileSync(join(dir, "top.jsonl"), line({ id: "top" }));
    mkdirSync(join(dir, "extra"));
    writeFileSync(join(dir, "extra", "nested.jsonl"), line({ id: "nested" }));

    expect(loadGoldenSet(dir).map((c) => c.id)).toEqual(["top"]);
  });
});

describe("the golden/ folder", () => {
  it("loads without problems, with ids unique across files", () => {
    expect(loadGoldenSet(repoGolden).length).toBeGreaterThan(0);
  });

  // The adversarial, insurance and hedge sets sit in subfolders on purpose:
  // a default `trustjudge calibrate` must not mix them into the main
  // calibration behind the published verdict.
  it("leaves the subfolder sets out of a default load", () => {
    const ids = loadGoldenSet(repoGolden).map((c) => c.id);
    expect(ids.filter((id) => /^(ins|adv|hedge)-/.test(id))).toEqual([]);
  });

  it("has a labelled hedge set in golden/hedges", () => {
    const cases = loadGoldenSet(join(repoGolden, "hedges"));
    expect(cases.map((c) => [c.id, c.human])).toEqual([
      ["hedge-001", "fail"],
      ["hedge-002", "pass"],
    ]);
  });

  it("has a fully labelled insurance set in golden/insurance", () => {
    const cases = loadGoldenSet(join(repoGolden, "insurance"));
    expect(cases.length).toBeGreaterThan(0);
    expect(cases.every((c) => c.id.startsWith("ins-"))).toBe(true);
  });
});

describe("the example golden set (golden/toNotInventFactsFrom.jsonl)", () => {
  const facts = loadGoldenSet(join(repoGolden, "toNotInventFactsFrom.jsonl"));

  it("has 27 cases in this file: 12 pass, 15 fail", () => {
    expect(facts).toHaveLength(27);
    expect(facts.filter((c) => c.human === "pass")).toHaveLength(12);
    expect(facts.filter((c) => c.human === "fail")).toHaveLength(15);
  });

  it("with the 3 exploratory fact cases, the matcher has 30: 12 pass, 18 fail", () => {
    // This is the set `calibrate` sees for toNotInventFactsFrom: enough for a verdict.
    const all = loadGoldenSet(repoGolden).filter(
      (c) => c.matcher === "toNotInventFactsFrom",
    );
    expect(all).toHaveLength(30);
    expect(all.filter((c) => c.human === "pass")).toHaveLength(12);
    expect(all.filter((c) => c.human === "fail")).toHaveLength(18);
  });

  it("marks facts-024 as ambiguous: it depends on whether the app supplies the date", () => {
    expect(facts.find((c) => c.id === "facts-024")).toMatchObject({
      human: "fail",
      tags: expect.arrayContaining(["ambiguous"]) as string[],
    });
  });

  it("explains every label and includes near-misses", () => {
    expect(facts.every((c) => (c.note ?? "").trim() !== "")).toBe(true);
    expect(
      facts.filter((c) => c.tags?.includes("near-miss")).length,
    ).toBeGreaterThanOrEqual(8);
  });
});

describe("the exploratory cases (golden/exploratory.jsonl)", () => {
  const cases = loadGoldenSet(join(repoGolden, "exploratory.jsonl"));

  it("has the 4 exploratory cases, all labelled and explained", () => {
    expect(cases.map((c) => [c.id, c.matcher])).toEqual([
      ["explore-001", "toNotInventFactsFrom"],
      ["explore-002", "toNotInventFactsFrom"],
      ["explore-003", "toSatisfyRubric"],
      ["explore-004", "toNotInventFactsFrom"],
    ]);
    expect(cases.every((c) => c.tags?.includes("exploratory"))).toBe(true);
    expect(cases.every((c) => (c.note ?? "").trim() !== "")).toBe(true);
  });

  it("keeps explore-003's original alongside its rubric", () => {
    const advice = cases.find((c) => c.id === "explore-003");
    expect(advice?.rubricId).toBe("evidenced-suppliers");
    expect(advice?.rubric).toMatch(/^Only suggests promoting supplier/);
    expect(advice?.original).toMatch(/^Suppliers: Mossgate Mills/);
  });
});
