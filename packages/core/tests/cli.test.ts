import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeProvider, type CalibrationFile, type JudgeRequest } from "../src";
import { createProvider, runCli, type CliEnvironment } from "../src/cli/run";

const repoGolden = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "golden",
  "toNotInventFactsFrom.jsonl",
);

/** A judge that agrees with the human labels of the example golden set. */
function oracleJudge(): FakeProvider {
  const lines = readFileSync(repoGolden, "utf8").trim().split(/\r?\n/);
  const cases = lines.map(
    (line) => JSON.parse(line) as { output: string; human: string },
  );
  return new FakeProvider((request: JudgeRequest) => {
    const golden = cases.find((c) => request.user.includes(`\n${c.output}\n`));
    return JSON.stringify({
      reasoning: "scripted",
      score: golden?.human === "pass" ? 0.9 : 0.1,
    });
  });
}

let dir: string;
let out: string[];
let err: string[];
let questions: string[];
let answer: boolean;
let judge: FakeProvider;

function env(overrides: Partial<CliEnvironment> = {}): CliEnvironment {
  return {
    cwd: dir,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    createProvider: () => judge,
    confirm: (question) => {
      questions.push(question);
      return Promise.resolve(answer);
    },
    now: () => new Date("2026-11-07T12:00:00Z"),
    ...overrides,
  };
}

const outFile = () => join(dir, "trustjudge.calibration.json");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trustjudge-cli-"));
  mkdirSync(join(dir, "golden"));
  copyFileSync(repoGolden, join(dir, "golden", "toNotInventFactsFrom.jsonl"));
  out = [];
  err = [];
  questions = [];
  answer = true;
  judge = oracleJudge();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("trustjudge calibrate", () => {
  it("shows the plan, asks, calibrates, prints a summary and writes the file", async () => {
    const code = await runCli(["calibrate", "--provider", "anthropic"], env());
    const stdout = out.join("");

    expect(err.join("")).toBe("");
    expect(code).toBe(0);
    expect(stdout).toContain("judge:    fake / fake-judge");
    expect(stdout).toContain("matchers: toNotInventFactsFrom");
    expect(stdout).toContain("calls:    27 cases x 3 runs = 81 judge calls");
    expect(stdout).toContain("The golden cases will be sent to this provider.");
    expect(questions).toEqual([
      "Make 81 judge calls to fake / fake-judge? [y/N] ",
    ]);
    expect(judge.calls).toHaveLength(81);

    expect(stdout).toContain("toNotInventFactsFrom: INSUFFICIENT DATA");
    expect(stdout).toContain(
      "- 27 cases; at least 30 are needed for a verdict",
    );
    expect(stdout).toContain(
      "the figures below count the 81 answered calls only",
    );
    expect(stdout).toContain(
      "precheck caught 9 of 15 real failures without a judge call",
    );
    expect(stdout).toContain("precheck false alarms: 0 of 12 passes");
    expect(stdout).toContain(
      "soft precheck hits left to the judge: 3 (facts-006, facts-021, facts-026)",
    );
    expect(stdout).toContain("Wrote trustjudge.calibration.json");

    const file = JSON.parse(readFileSync(outFile(), "utf8")) as CalibrationFile;
    expect(file).toMatchObject({
      tool: "trustjudge",
      kind: "calibration",
      version: 1,
    });
    expect(file.matchers.toNotInventFactsFrom).toMatchObject({
      verdict: "INSUFFICIENT DATA",
      calibratedAt: "2026-11-07T12:00:00.000Z",
      judge: {
        provider: "fake",
        promptId: "no-invented-facts",
        promptVersion: "2",
      },
      golden: { cases: 27, pass: 12, fail: 15 },
    });
    expect(file.matchers.toNotInventFactsFrom?.cases[0]?.source.file).toBe(
      join("golden", "toNotInventFactsFrom.jsonl"),
    );
  });

  it("makes no judge call when you decline", async () => {
    answer = false;
    const code = await runCli(["calibrate", "--provider", "anthropic"], env());

    expect(code).toBe(1);
    expect(err.join("")).toContain("Cancelled. No judge calls were made.");
    expect(judge.calls).toHaveLength(0);
    expect(existsSync(outFile())).toBe(false);
  });

  it("does not ask with --yes", async () => {
    expect(
      await runCli(["calibrate", "--provider", "anthropic", "--yes"], env()),
    ).toBe(0);
    expect(questions).toEqual([]);
    expect(judge.calls).toHaveLength(81);
  });

  it("refuses to run without --yes when nobody can answer (CI, piped input)", async () => {
    const code = await runCli(
      ["calibrate", "--provider", "anthropic"],
      env({ confirm: undefined }),
    );
    expect(code).toBe(1);
    expect(err.join("")).toContain(
      "this would make 81 judge calls and there is no terminal to confirm in. Re-run with --yes",
    );
    expect(judge.calls).toHaveLength(0);
  });

  it("--limit calibrates only the first n cases, and says so in the plan", async () => {
    const code = await runCli(
      ["calibrate", "--provider", "anthropic", "--limit", "5", "--runs", "1"],
      env(),
    );
    const stdout = out.join("");

    expect(code).toBe(0);
    expect(stdout).toContain(
      "cases:    5 of 27 (the first 5, because of --limit)",
    );
    expect(stdout).toContain("calls:    5 cases x 1 run = 5 judge calls");
    expect(questions).toEqual([
      "Make 5 judge calls to fake / fake-judge? [y/N] ",
    ]);
    expect(judge.calls).toHaveLength(5);

    const file = JSON.parse(readFileSync(outFile(), "utf8")) as CalibrationFile;
    expect(file.matchers.toNotInventFactsFrom?.golden.cases).toBe(5);
    expect(file.matchers.toNotInventFactsFrom?.cases.map((c) => c.id)).toEqual([
      "facts-001",
      "facts-002",
      "facts-003",
      "facts-004",
      "facts-005",
    ]);
  });

  it("keeps other matchers' entries already in the calibration file", async () => {
    writeFileSync(
      outFile(),
      JSON.stringify({
        tool: "trustjudge",
        kind: "calibration",
        version: 1,
        matchers: { toMatchTone: { verdict: "TRUSTED" } },
      }),
    );
    expect(await runCli(["calibrate", "--provider", "anthropic"], env())).toBe(
      0,
    );

    const file = JSON.parse(readFileSync(outFile(), "utf8")) as CalibrationFile;
    expect(Object.keys(file.matchers).sort()).toEqual([
      "toMatchTone",
      "toNotInventFactsFrom",
    ]);
  });

  it("checks the output file before asking or spending any judge call", async () => {
    writeFileSync(join(dir, "notes.json"), '{"hello": "world"}');
    const code = await runCli(
      ["calibrate", "--provider", "anthropic", "--out", "./notes.json"],
      env(),
    );
    expect(code).toBe(1);
    expect(err.join("")).toContain("is not a trustjudge calibration file");
    expect(questions).toEqual([]);
    expect(judge.calls).toHaveLength(0);
    expect(readFileSync(join(dir, "notes.json"), "utf8")).toBe(
      '{"hello": "world"}',
    );
  });

  it("writes a bare --out file name to runs/, creating the folder", async () => {
    expect(
      await runCli(
        [
          "calibrate",
          "--provider",
          "anthropic",
          "--out",
          "haiku.json",
          "--yes",
        ],
        env(),
      ),
    ).toBe(0);
    expect(out.join("")).toContain(`Wrote ${join("runs", "haiku.json")}`);
    expect(existsSync(join(dir, "runs", "haiku.json"))).toBe(true);
    expect(existsSync(join(dir, "haiku.json"))).toBe(false);
    expect(existsSync(outFile())).toBe(false);
  });

  it("leaves an --out with a folder alone, and keeps the default file at the top", async () => {
    mkdirSync(join(dir, "ci"));
    await runCli(
      ["calibrate", "--provider", "anthropic", "--out", "ci/cal.json", "--yes"],
      env(),
    );
    expect(existsSync(join(dir, "ci", "cal.json"))).toBe(true);
    await runCli(["calibrate", "--provider", "anthropic", "--yes"], env());
    expect(existsSync(outFile())).toBe(true);
  });

  it("report finds a bare --in file in runs/", async () => {
    await runCli(
      ["calibrate", "--provider", "anthropic", "--out", "haiku.json", "--yes"],
      env(),
    );
    out.length = 0;
    expect(await runCli(["report", "--in", "haiku.json"], env())).toBe(0);
    expect(readFileSync(join(dir, "trustjudge.report.html"), "utf8")).toContain(
      `from <code>${join("runs", "haiku.json")}</code>`,
    );
  });
  it("calibrates a rubric per id, and --matcher accepts a key like toSatisfyRubric:a", async () => {
    const rubricLine = (id: string, rubricId: string, n: number) =>
      JSON.stringify({
        id,
        matcher: "toSatisfyRubric",
        rubricId,
        rubric: `Rule ${rubricId}.`,
        output: `Reply ${id} ${n}.`,
        human: n % 2 ? "pass" : "fail",
      });
    writeFileSync(
      join(dir, "golden", "rubrics.jsonl"),
      [
        rubricLine("a1", "a", 0),
        rubricLine("a2", "a", 1),
        rubricLine("b1", "b", 0),
        rubricLine("b2", "b", 1),
      ].join("\n"),
    );
    const code = await runCli(
      [
        "calibrate",
        "--provider",
        "anthropic",
        "--matcher",
        "toSatisfyRubric:a",
        "--runs",
        "1",
        "--yes",
      ],
      env(),
    );
    expect(code).toBe(0);
    expect(out.join("")).toContain("matchers: toSatisfyRubric:a\n");
    expect(out.join("")).toContain("toSatisfyRubric:a: INSUFFICIENT DATA");
    const file = JSON.parse(readFileSync(outFile(), "utf8")) as CalibrationFile;
    expect(Object.keys(file.matchers)).toEqual(["toSatisfyRubric:a"]);

    expect(
      await runCli(
        [
          "calibrate",
          "--provider",
          "anthropic",
          "--matcher",
          "toSatisfyRubric:zzz",
          "--yes",
        ],
        env(),
      ),
    ).toBe(1);
    expect(err.join("")).toContain("is not a calibrated matcher");
  });

  it("counts two calls per run for toBeImprovementOf, and keeps a fully position-biased judge's result", async () => {
    const improveLine = (id: string, n: number) =>
      JSON.stringify({
        id,
        matcher: "toBeImprovementOf",
        rubricId: "polite",
        rubric: "is more polite",
        original: `pls do thing ${n}`,
        output: `Could you please do thing ${n}?`,
        human: n % 2 ? "pass" : "fail",
      });
    writeFileSync(
      join(dir, "golden", "improve.jsonl"),
      [improveLine("i1", 0), improveLine("i2", 1)].join("\n"),
    );
    // Always says "B is better": right for one order, wrong for the other.
    judge = new FakeProvider({ score: 1, reasoning: "B is better." });
    const code = await runCli(
      [
        "calibrate",
        "--provider",
        "anthropic",
        "--matcher",
        "toBeImprovementOf:polite",
        "--runs",
        "1",
        "--yes",
      ],
      env(),
    );
    const stdout = out.join("");

    expect(stdout).toContain(
      "calls:    2 cases x 1 run = 4 judge calls (a toBeImprovementOf case asks twice per run, once in each reading order)",
    );
    expect(judge.calls).toHaveLength(4);
    // Both orders answered and disagreed: that is a result, not a setup failure.
    expect(code).toBe(0);
    expect(stdout).toContain("toBeImprovementOf:polite: INSUFFICIENT DATA");
    expect(stdout).toContain(
      "Order bias (does swapping which text is read first change the verdict?)",
    );
    expect(stdout).toContain("100% of 2 paired runs changed");
    expect(existsSync(outFile())).toBe(true);
  });
  it("writes nothing when every judge call fails (a setup problem, not a verdict)", async () => {
    judge = new FakeProvider(new Error("anthropic returned HTTP 401"));
    const code = await runCli(["calibrate", "--provider", "anthropic"], env());
    expect(code).toBe(1);
    expect(err.join("")).toContain(
      "every judge call for toNotInventFactsFrom failed, so nothing was written",
    );
    expect(err.join("")).toContain(
      "First error: judge call failed: anthropic returned HTTP 401",
    );
    expect(existsSync(outFile())).toBe(false);
  });

  it("lists judge calls that gave no usable answer", async () => {
    let call = 0;
    judge = new FakeProvider(() =>
      call++ === 0
        ? "not json"
        : JSON.stringify({ reasoning: "x", score: 0.1 }),
    );
    await runCli(
      [
        "calibrate",
        "--provider",
        "anthropic",
        "--runs",
        "1",
        "--concurrency",
        "1",
      ],
      env(),
    );
    const stdout = out.join("");
    expect(stdout).toContain("Judge calls that gave no usable answer");
    expect(stdout).toContain(
      "facts-001  1 of 1 call: judge reply could not be parsed",
    );
    expect(stdout).toContain(
      "the figures below count the 26 answered calls only",
    );
  });

  it("reports golden set problems with file and line, before any judge call", async () => {
    writeFileSync(
      join(dir, "golden", "broken.jsonl"),
      '{"id":"x","matcher":"toBeNice"}\n',
    );
    let created = false;
    const code = await runCli(
      ["calibrate", "--provider", "anthropic"],
      env({
        createProvider: () => {
          created = true;
          return judge;
        },
      }),
    );
    expect(code).toBe(1);
    expect(err.join("")).toContain(join("golden", "broken.jsonl"));
    expect(err.join("")).toContain(":1:");
    expect(created).toBe(false);
  });

  it.each([
    [["calibrate"], "--provider is required"],
    [
      ["calibrate", "--provider", "anthropic", "--runs", "0"],
      '--runs must be a whole number, at least 1, got "0"',
    ],
    [
      ["calibrate", "--provider", "anthropic", "--limit", "0"],
      "--limit must be a whole number",
    ],
    [
      ["calibrate", "--provider", "anthropic", "--threshold", "1.5"],
      "--threshold must be a number",
    ],
    [
      ["calibrate", "--provider", "anthropic", "--matcher", "toBeNice"],
      "is not a calibrated matcher",
    ],
    [
      ["calibrate", "--provider", "anthropic", "--matcher", "toMatchTone"],
      "the golden set has no cases for it",
    ],
    [["calibrate", "--provider", "anthropic", "--bogus"], "Unknown option"],
    [["frobnicate"], 'Unknown command "frobnicate"'],
  ])("rejects %j", async (argv, message) => {
    expect(await runCli(argv, env())).toBe(1);
    expect(err.join("")).toContain(message);
    expect(judge.calls).toHaveLength(0);
  });

  it("prints help", async () => {
    expect(await runCli(["--help"], env())).toBe(0);
    expect(out.join("")).toContain("Usage: trustjudge calibrate");
  });

  it("shows progress only in a terminal", async () => {
    await runCli(
      ["calibrate", "--provider", "anthropic", "--runs", "2"],
      env({ isTTY: true }),
    );
    expect(err.join("")).toContain("judge calls: 54/54");
  });
});

describe("createProvider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds the real providers, requiring --model where there is no default", () => {
    // A placeholder key: constructing a provider makes no API call.
    vi.stubEnv("ANTHROPIC_API_KEY", "placeholder");
    expect(createProvider("anthropic", undefined).model).toBe(
      "claude-sonnet-5-5",
    );
    expect(() => createProvider("ollama", undefined)).toThrow(
      "--model is required for ollama",
    );
    expect(() => createProvider("openai", undefined)).toThrow(
      "--model is required for openai",
    );
    expect(createProvider("ollama", "some-local-model").name).toBe("ollama");
    expect(() => createProvider("gemini", "x")).toThrow(
      'unknown provider "gemini"',
    );
  });

  it("passes --effort to the anthropic provider, and refuses it elsewhere", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "placeholder");
    expect(
      createProvider("anthropic", "claude-haiku-5-5", { effort: "high" })
        .modelSettings,
    ).toEqual({ effort: "high" });
    expect(
      createProvider("anthropic", undefined).modelSettings,
    ).toBeUndefined();
    expect(() =>
      createProvider("anthropic", undefined, { effort: "extreme" }),
    ).toThrow(/effort must be one of low, medium, high, xhigh, max/);
    expect(() =>
      createProvider("ollama", "some-local-model", { effort: "high" }),
    ).toThrow("--effort is only supported by the anthropic provider");
  });
});

describe("calibrate --effort", () => {
  it("hands the effort to the provider, shows it in the plan and records it", async () => {
    const flags: unknown[] = [];
    const code = await runCli(
      ["calibrate", "--provider", "anthropic", "--effort", "high"],
      env({
        createProvider: (_name, _model, options) => {
          flags.push(options);
          return new FakeProvider(
            { score: 0.9, reasoning: "scripted" },
            { modelSettings: { effort: options?.effort ?? "" } },
          );
        },
      }),
    );

    expect(code).toBe(0);
    expect(flags).toEqual([{ effort: "high" }]);
    expect(out.join("")).toContain("judge:    fake / fake-judge (effort high)");
    expect(questions[0]).toContain("to fake / fake-judge (effort high)?");
    const written = JSON.parse(readFileSync(outFile(), "utf8")) as {
      matchers: Record<string, { judge: { modelSettings?: unknown } }>;
    };
    expect(written.matchers.toNotInventFactsFrom?.judge.modelSettings).toEqual({
      effort: "high",
    });
  });
});
