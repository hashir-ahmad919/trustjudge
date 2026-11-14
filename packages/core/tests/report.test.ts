import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  calibrate,
  FakeProvider,
  mergeCalibrations,
  renderReport,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { runCli } from "../src/cli/run";

const NOW = new Date("2026-11-07T12:00:00Z");

function toneCases(pass: number, fail: number, text = ""): GoldenCase[] {
  const make = (i: number, human: "pass" | "fail"): GoldenCase => ({
    id: `tone-${human}-${i}`,
    matcher: "toMatchTone",
    tone: "calm",
    output: `Message ${human} ${i}${text}`,
    human,
    note: `note ${i}`,
    source: { file: "golden/tone.jsonl", line: i + 1 },
  });
  return [
    ...Array.from({ length: pass }, (_, i) => make(i, "pass")),
    ...Array.from({ length: fail }, (_, i) => make(i, "fail")),
  ];
}

async function fileFor(cases: GoldenCase[], wrong: Set<string> = new Set()) {
  const judge = new FakeProvider((request: JudgeRequest) => {
    const golden = cases.find((g) => request.user.includes(`\n${g.output}\n`))!;
    const agrees = !wrong.has(golden.id);
    const pass = (golden.human === "pass") === agrees;
    return JSON.stringify({
      reasoning: `reasoning for ${golden.id}`,
      score: pass ? 0.9 : 0.1,
    });
  });
  return mergeCalibrations(
    undefined,
    await calibrate(cases, { provider: judge, now: () => NOW }),
  );
}

describe("renderReport", () => {
  it("is one self-contained page: no scripts, no external files", async () => {
    const html = renderReport(await fileFor(toneCases(16, 16)), {
      generatedAt: NOW,
    });
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).not.toMatch(/<script|<link|https?:\/\/|@import|src=/i);
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("generated 2026-11-07");
  });

  it("shows TRUSTED with its numbers for a judge that agrees with every label", async () => {
    const html = renderReport(await fileFor(toneCases(16, 16)), {
      generatedAt: NOW,
    });
    expect(html).toContain("badge-trusted");
    expect(html).toContain("TRUSTED");
    expect(html).toContain(">100%<");
    expect(html).toContain("tone-good");
    expect(html).toContain("meter-mark");
  });

  it("shows INSUFFICIENT DATA below 30 cases, never TRUSTED", async () => {
    const html = renderReport(await fileFor(toneCases(10, 10)), {
      generatedAt: NOW,
    });
    expect(html).toContain("badge-insufficient");
    expect(html).toContain("vcard vcard-insufficient");
    expect(html).not.toContain("vcard vcard-trusted");
    expect(html).toContain("20 cases; at least 30 are needed for a verdict");
  });

  it("keeps every threshold tile grey when the verdict is INSUFFICIENT DATA, and says why", async () => {
    const html = renderReport(await fileFor(toneCases(10, 10)), {
      generatedAt: NOW,
    });
    const tiles =
      /<div class="tiles">(.*?)<\/div>\s*<table/s.exec(html)?.[1] ?? "";
    expect(tiles).not.toMatch(/tone-(good|warning|critical)/);
    expect(html).toContain(
      "meets the TRUSTED cut-off of 0.70, but needs 30+ cases",
    );
  });

  it("gives every badge a short form for narrow screens, with the full verdict kept", async () => {
    const html = renderReport(await fileFor(toneCases(10, 10)), {
      generatedAt: NOW,
    });
    expect(html).toContain(
      '<span class="long">INSUFFICIENT DATA</span><span class="short" aria-hidden="true">NO DATA</span>',
    );
    expect(html).toContain("@media (max-width: 640px)");
    // The legend renders all four badges, so every short label is visible here.
    for (const label of ["TRUSTED", "CAUTION", "AVOID", "NO DATA"]) {
      expect(html).toContain(
        `<span class="short" aria-hidden="true">${label}</span>`,
      );
    }
  });
  it("lists the cases where the judge disagreed first, with the 2x2 matrix", async () => {
    const cases = toneCases(16, 16);
    const html = renderReport(await fileFor(cases, new Set(["tone-fail-7"])), {
      generatedAt: NOW,
    });
    expect(html.indexOf("tone-fail-7")).toBeLessThan(
      html.indexOf("tone-fail-0"),
    );
    expect(html).toContain("case-disagrees");
    expect(html).toContain("1 case where the judge disagreed");
    expect(html).toMatch(/Human said fail<\/th>.*caught.*missed/s);
    expect(html).toContain("reasoning for tone-fail-7");
  });

  it("opens each matcher with a verdict card: icon, word, a plain sentence, and a celebration only when TRUSTED", async () => {
    const good = renderReport(await fileFor(toneCases(16, 16)), {
      generatedAt: NOW,
    });
    expect(good).toContain("vcard vcard-trusted");
    expect(good).toContain("Agreed with your labels on 96 of 96 answers.");
    expect(good).toContain('class="spark"');

    const few = renderReport(await fileFor(toneCases(10, 10)), {
      generatedAt: NOW,
    });
    expect(few).toContain("Agreed with your labels on 60 of 60 answers.");
    expect(few).not.toContain('class="spark"');
  });

  it("draws one run dot per judge call, with a text alternative", async () => {
    const html = renderReport(
      await fileFor(toneCases(16, 16), new Set(["tone-fail-7"])),
      { generatedAt: NOW },
    );
    const row =
      /<details class="case case-disagrees".*?<\/summary>/s.exec(html)?.[0] ??
      "";
    expect(row).toContain("tone-fail-7");
    expect(row.match(/class="dot dot-pass dot-critical"/g)).toHaveLength(3);
    expect(row).toContain(
      'aria-label="run 1: pass, disagrees with the label; run 2',
    );
  });

  it("highlights precheck hits in the output: hard in red with a word, soft in amber", () => {
    const counts = {
      caughtFailures: 1,
      missedFailures: 0,
      correctPasses: 0,
      falseAlarms: 0,
    };
    const agree = {
      total: 1,
      confusion: counts,
      accuracy: 1,
      sensitivity: 1,
      specificity: null,
      kappa: null,
    };
    const file = {
      tool: "trustjudge",
      kind: "calibration",
      version: 1,
      matchers: {
        toNotInventFactsFrom: {
          matcher: "toNotInventFactsFrom",
          hash: "sha256:x",
          calibratedAt: NOW.toISOString(),
          judge: {
            provider: "p",
            model: "m",
            promptId: "i",
            promptVersion: "1",
          },
          settings: { runs: 1, threshold: 0.7, timeoutMs: 1 },
          golden: { cases: 1, pass: 0, fail: 1, sha256: "x" },
          verdict: "INSUFFICIENT DATA",
          verdictReasons: [],
          judgeStats: {
            ...agree,
            judgeCalls: 1,
            answeredCalls: 1,
            flipRate: null,
            flippedCases: 0,
            flipMeasuredCases: 0,
            inconclusiveRate: 0,
            recommendedThreshold: null,
          },
          endToEnd: {
            ...agree,
            precheckCatches: 1,
            precheckFalseAlarms: [],
            softHits: [],
          },
          cases: [
            {
              id: "c1",
              human: "fail",
              source: { file: "g.jsonl", line: 1 },
              output: "Sales are £180,000 in Year 4 <b>x</b>.",
              original: "Sales Y4: 180.",
              precheck: {
                failed: true,
                findings: [
                  '"£180,000": amount not in the original',
                  '"Year": name not in the original (soft: may restate "Y5")',
                ],
              },
              runs: [{ score: 0.1, reasoning: "no", durationMs: 1 }],
              judgeCalls: ["fail"],
              endToEndCalls: ["fail"],
            },
          ],
        },
      },
    };
    const html = renderReport(file as never);
    expect(html).toMatch(
      /<mark class="hit hit-hard"[^>]*>\£180,000<span class="hit-tag">✕ invented<\/span><\/mark>/,
    );
    expect(html).toMatch(
      /<mark class="hit hit-soft"[^>]*>Year<span class="hit-tag">\? maybe restated<\/span><\/mark> 5 &lt;b&gt;x&lt;\/b&gt;\./,
    );
  });
  it("tells narrow screens to swipe the overview table", async () => {
    const html = renderReport(await fileFor(toneCases(10, 10)), {
      generatedAt: NOW,
    });
    expect(html).toContain("Swipe the table sideways for more columns");
    expect(html).toMatch(/\.scroll-hint \{ display: none;/);
    expect(html).toMatch(
      /@media \(max-width: 640px\)[\s\S]*\.scroll-hint \{ display: block; \}/,
    );
  });

  it("shows a rubric calibration with its id and the rule, one section per id", async () => {
    const make = (rubricId: string, rubric: string): GoldenCase[] =>
      Array.from({ length: 4 }, (_, i) => ({
        id: `${rubricId}-${i}`,
        matcher: "toSatisfyRubric" as const,
        rubricId,
        rubric,
        output: `Reply ${rubricId} ${i}`,
        human: i % 2 ? ("pass" as const) : ("fail" as const),
        source: { file: "g.jsonl", line: i + 1 },
      }));
    const cases = [
      ...make("no-doses", "Never gives a dose."),
      ...make("escalation", "Contacts support."),
    ];
    const html = renderReport(await fileFor(cases), { generatedAt: NOW });
    expect(html).toContain(
      '<span class="rubric-id" title="Never gives a dose.">no-doses</span>',
    );
    expect(html).toContain("<dt>Rubric</dt><dd>Contacts support.</dd>");
    expect(html).toContain('id="m-toSatisfyRubric-no-doses"');
    expect(html).toContain('id="m-toSatisfyRubric-escalation"');
  });

  it("escapes golden text, so a case cannot inject markup", async () => {
    const evil = '<img src=x onerror="alert(1)"> & "q"';
    const html = renderReport(await fileFor(toneCases(2, 2, evil)), {
      generatedAt: NOW,
    });
    expect(html).not.toContain("<img");
    expect(html).toContain(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;q&quot;",
    );
  });

  it("says so for an empty calibration file", () => {
    const html = renderReport({
      tool: "trustjudge",
      kind: "calibration",
      version: 1,
      matchers: {},
    });
    expect(html).toContain("no results yet");
  });
});

describe("trustjudge report", () => {
  let dir: string;
  let out: string[];
  let err: string[];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-report-"));
    out = [];
    err = [];
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const env = () => ({
    cwd: dir,
    stdout: (t: string) => out.push(t),
    stderr: (t: string) => err.push(t),
    now: () => NOW,
  });

  it("writes the HTML next to the calibration file", async () => {
    writeFileSync(
      join(dir, "trustjudge.calibration.json"),
      JSON.stringify(await fileFor(toneCases(16, 16))),
    );
    expect(await runCli(["report"], env())).toBe(0);
    expect(out.join("")).toBe("Wrote trustjudge.report.html\n");
    const html = readFileSync(join(dir, "trustjudge.report.html"), "utf8");
    expect(html).toContain("from <code>trustjudge.calibration.json</code>");
  });

  it("explains how to fix a missing calibration file", async () => {
    expect(await runCli(["report"], env())).toBe(1);
    expect(err.join("")).toContain(
      "no calibration file at trustjudge.calibration.json. Run `trustjudge calibrate` first",
    );
  });
});
