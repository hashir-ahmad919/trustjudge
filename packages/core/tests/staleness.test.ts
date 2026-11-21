import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import {
  calibrate,
  FakeProvider,
  formatVerdict,
  judgeHash,
  mergeCalibrations,
  toNotInventFactsFrom,
  toSatisfyRubric,
  TrustjudgeCalibrationError,
  writeCalibrationFile,
  type CalibrationCheckOptions,
  type GoldenCase,
  type ModelSettings,
} from "../src";

let dir: string;
let warnSpy: MockInstance<typeof console.warn>;
let judge: FakeProvider;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "trustjudge-stale-"));
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  judge = new FakeProvider({ score: 0.9, reasoning: "Polite." });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const file = (name = "trustjudge.calibration.json") => join(dir, name);

/** A calibration file with one toSatisfyRubric entry, for a judge like `parts`. */
function writeCalibration(
  path: string,
  parts: Partial<{
    provider: string;
    model: string;
    promptId: string;
    promptVersion: string;
    rubric: string;
    modelSettings: ModelSettings;
  }> = {},
  key = "toSatisfyRubric:polite",
) {
  const calibrated = {
    provider: "fake",
    model: "fake-judge",
    promptId: "rubric",
    promptVersion: "2",
    ...parts,
  };
  const { rubric = "is polite", ...judgeParts } =
    calibrated as typeof calibrated & {
      rubric?: string;
    };
  writeFileSync(
    path,
    JSON.stringify({
      tool: "trustjudge",
      kind: "calibration",
      version: 1,
      matchers: {
        [key]: {
          hash: judgeHash({
            ...judgeParts,
            matcher: "toSatisfyRubric",
            rubricId: "polite",
            rubric,
          }),
          rubricId: "polite",
          rubric,
          judge: judgeParts,
          verdict: "TRUSTED",
          calibratedAt: "2026-11-07T12:00:00.000Z",
        },
      },
    }),
  );
}

const check = (calibration?: CalibrationCheckOptions | false) =>
  toSatisfyRubric("Dear customer, thank you.", "is polite", {
    provider: judge,
    rubricId: "polite",
    ...(calibration !== undefined && { calibration }),
  });

describe("calibration check at test time", () => {
  it("is silent when there is no calibration file (the project does not calibrate)", async () => {
    const verdict = await check({ file: file() });
    expect(verdict.judge?.calibration).toMatchObject({
      status: "missing",
      fileFound: false,
    });
    expect(verdict.warnings).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("notes a current calibration and its verdict, without warning", async () => {
    writeCalibration(file());
    const verdict = await check({ file: file() });

    expect(verdict.judge?.calibration).toMatchObject({
      status: "current",
      verdict: "TRUSTED",
      calibratedAt: "2026-11-07T12:00:00.000Z",
    });
    expect(formatVerdict(verdict)).toContain(
      "calibrated: TRUSTED on 2026-11-07",
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("warns, once per process, when the model changed since calibration", async () => {
    writeCalibration(file(), { model: "old-model" });
    const first = await check({ file: file() });
    const second = await check({ file: file() });

    const expected =
      "trustjudge: toSatisfyRubric:polite: judge changed since last calibration " +
      "(model was old-model, now fake-judge), rerun `trustjudge calibrate`";
    expect(first.warnings).toEqual([expected]);
    expect(second.warnings).toEqual([expected]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expected);
    // A warning does not decide the verdict: the judge still ran and passed.
    expect(first.outcome).toBe("pass");
    expect(judge.calls).toHaveLength(2);
    expect(formatVerdict(first)).toContain(
      "calibrated: STALE (model was old-model, now fake-judge)",
    );
  });

  it("explains a prompt version bump", async () => {
    writeCalibration(file(), { promptVersion: "1" });
    const verdict = await check({ file: file() });
    expect(verdict.judge?.calibration).toMatchObject({
      status: "stale",
      detail: "prompt was rubric v1, now rubric v2",
    });
  });

  it("warns when the file has no entry for this matcher", async () => {
    writeFileSync(
      file(),
      JSON.stringify({
        tool: "trustjudge",
        kind: "calibration",
        version: 1,
        matchers: {},
      }),
    );
    const verdict = await check({ file: file() });
    expect(verdict.warnings?.[0]).toMatch(
      /^trustjudge: toSatisfyRubric:polite: not calibrated \(.*has no calibration for toSatisfyRubric:polite\), run `trustjudge calibrate`$/,
    );
  });

  it("warns when the file is not a calibration file", async () => {
    writeFileSync(file(), '{"hello": "world"}');
    const verdict = await check({ file: file() });
    expect(verdict.warnings?.[0]).toContain(
      "could not be read as a calibration file",
    );
  });

  it("re-reads the file when it changes", async () => {
    writeCalibration(file(), { model: "old-model" });
    expect((await check({ file: file() })).judge?.calibration?.status).toBe(
      "stale",
    );
    writeCalibration(file());
    expect((await check({ file: file() })).judge?.calibration?.status).toBe(
      "current",
    );
  });

  it("skips the check with calibration: false", async () => {
    writeCalibration(file(), { model: "old-model" });
    const verdict = await check(false);
    expect(verdict.judge?.calibration).toBeUndefined();
    expect(verdict.warnings).toBeUndefined();
  });

  describe("strict mode", () => {
    it("fails a stale calibration before calling the judge", async () => {
      writeCalibration(file(), { model: "old-model" });
      await expect(check({ file: file(), strict: true })).rejects.toThrow(
        TrustjudgeCalibrationError,
      );
      await expect(check({ file: file(), strict: true })).rejects.toThrow(
        /judge changed since last calibration.*Strict calibration is on, so this fails\./,
      );
      expect(judge.calls).toHaveLength(0);
    });

    it("fails when there is no calibration file at all", async () => {
      await expect(check({ file: file(), strict: true })).rejects.toThrow(
        /no calibration file at/,
      );
      expect(judge.calls).toHaveLength(0);
    });

    it("passes a current calibration", async () => {
      writeCalibration(file());
      expect((await check({ file: file(), strict: true })).outcome).toBe(
        "pass",
      );
    });

    it("can be switched on for CI with environment variables", async () => {
      writeCalibration(file("ci.json"), { model: "old-model" });
      vi.stubEnv("TRUSTJUDGE_CALIBRATION", file("ci.json"));
      vi.stubEnv("TRUSTJUDGE_CALIBRATION_STRICT", "1");
      await expect(check()).rejects.toThrow(TrustjudgeCalibrationError);
    });
  });

  it("makes a calibration from before prompt v2 of toNotInventFactsFrom stale", async () => {
    const was = {
      provider: "fake",
      model: "fake-judge",
      promptId: "no-invented-facts",
      promptVersion: "1",
    };
    writeFileSync(
      file(),
      JSON.stringify({
        tool: "trustjudge",
        kind: "calibration",
        version: 1,
        matchers: {
          toNotInventFactsFrom: {
            hash: judgeHash({ ...was, matcher: "toNotInventFactsFrom" }),
            judge: was,
            verdict: "TRUSTED",
            calibratedAt: "2026-11-07T12:00:00.000Z",
          },
        },
      }),
    );
    const verdict = await toNotInventFactsFrom(
      "We have 5 users.",
      "We have 5 users.",
      {
        provider: judge,
        calibration: { file: file() },
      },
    );
    expect(verdict.judge?.calibration).toMatchObject({
      status: "stale",
      detail: "prompt was no-invented-facts v1, now no-invented-facts v2",
    });
    expect(verdict.warnings?.[0]).toContain("rerun `trustjudge calibrate`");
  });

  describe("per rubric", () => {
    it("warns when the text of a rubric changed under the same id", async () => {
      writeCalibration(file(), { rubric: "is very formal" });
      const verdict = await check({ file: file() });
      expect(verdict.judge?.calibration).toMatchObject({
        status: "stale",
        detail: 'the text of rubric "polite" changed',
      });
    });

    it("keeps each rubric id's calibration separate", async () => {
      writeCalibration(file());
      const other = await toSatisfyRubric(
        "Dear customer.",
        "never gives doses",
        {
          provider: judge,
          rubricId: "no-doses",
          calibration: { file: file() },
        },
      );
      expect(other.judge?.calibration).toMatchObject({ status: "missing" });
      expect(other.warnings?.[0]).toContain(
        "toSatisfyRubric:no-doses: not calibrated",
      );
    });

    it("cannot check a rubric that has no id: silent normally, fails in strict mode", async () => {
      writeCalibration(file());
      const quiet = await toSatisfyRubric("Dear customer.", "is polite", {
        provider: judge,
        calibration: { file: file() },
      });
      expect(quiet.judge?.calibration).toBeUndefined();
      expect(quiet.warnings).toBeUndefined();
      await expect(
        toSatisfyRubric("Dear customer.", "is polite", {
          provider: judge,
          calibration: { file: file(), strict: true },
        }),
      ).rejects.toThrow(/no rubricId.*Strict calibration is on/);
      expect(judge.calls).toHaveLength(1);
    });

    it("rejects a malformed rubricId", async () => {
      await expect(
        toSatisfyRubric("x", "is polite", {
          provider: judge,
          rubricId: "No Doses!",
        }),
      ).rejects.toThrow(/rubricId must be lower case/);
    });
  });

  it("treats a file written by calibrate() as current for the same judge", async () => {
    // End to end: the hash the CLI writes must match the hash matchers compute.
    const cases: GoldenCase[] = [
      { human: "pass", output: "Dear customer, thank you." },
      { human: "fail", output: "whatever, deal with it" },
    ].map((c, i) => ({
      ...c,
      id: `r${i}`,
      matcher: "toSatisfyRubric",
      rubricId: "polite",
      rubric: "is polite",
      human: c.human as "pass" | "fail",
      source: { file: "x.jsonl", line: i + 1 },
    }));
    const results = await calibrate(cases, { provider: judge, runs: 2 });
    writeCalibrationFile(file(), mergeCalibrations(undefined, results));

    const verdict = await check({ file: file() });
    expect(verdict.judge?.calibration).toMatchObject({
      status: "current",
      verdict: "INSUFFICIENT DATA",
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe("model settings such as effort", () => {
  const withEffort = (effort: string) =>
    new FakeProvider(
      { score: 0.9, reasoning: "Polite." },
      { modelSettings: { effort } },
    );

  it("goes stale when the judge sets an effort the calibration did not", async () => {
    writeCalibration(file()); // calibrated on the model defaults
    judge = withEffort("high");
    const verdict = await check({ file: file() });

    expect(verdict.judge?.calibration).toMatchObject({
      status: "stale",
      detail: "model settings were the model defaults, now effort high",
    });
    expect(verdict.warnings?.[0]).toContain(
      "judge changed since last calibration",
    );
  });

  it("goes stale when the effort changes, or is dropped", async () => {
    writeCalibration(file(), { modelSettings: { effort: "high" } });

    judge = withEffort("low");
    expect((await check({ file: file() })).judge?.calibration).toMatchObject({
      status: "stale",
      detail: "model settings were effort high, now effort low",
    });

    judge = new FakeProvider({ score: 0.9, reasoning: "Polite." });
    expect((await check({ file: file() })).judge?.calibration).toMatchObject({
      status: "stale",
      detail: "model settings were effort high, now the model defaults",
    });
  });

  it("stays current when calibrate() and the test use the same effort", async () => {
    judge = withEffort("high");
    const cases: GoldenCase[] = [
      { human: "pass" as const, output: "Dear customer, thank you." },
      { human: "fail" as const, output: "whatever, deal with it" },
    ].map((c, i) => ({
      ...c,
      id: `r${i}`,
      matcher: "toSatisfyRubric",
      rubricId: "polite",
      rubric: "is polite",
      source: { file: "x.jsonl", line: i + 1 },
    }));
    const results = await calibrate(cases, { provider: judge, runs: 2 });
    expect(results[0]?.judge.modelSettings).toEqual({ effort: "high" });
    writeCalibrationFile(file(), mergeCalibrations(undefined, results));

    expect((await check({ file: file() })).judge?.calibration).toMatchObject({
      status: "current",
    });
    judge = new FakeProvider({ score: 0.9, reasoning: "Polite." });
    expect((await check({ file: file() })).judge?.calibration).toMatchObject({
      status: "stale",
    });
  });
});
