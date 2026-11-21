import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { calibrate, countJudgeCalls } from "../calibration/calibrate";
import {
  mergeCalibrations,
  readCalibrationFile,
  writeCalibrationFile,
} from "../calibration/file";
import {
  CALIBRATED_MATCHERS,
  calibrationKey,
  GoldenSetError,
  loadGoldenSet,
} from "../calibration/golden";
import { TrustjudgeUsageError } from "../errors";
import type { JudgeProvider } from "../judge/provider";
import {
  AnthropicProvider,
  type AnthropicEffort,
} from "../judge/providers/anthropic";
import { judgeLabel } from "../judge/settings";
import { OllamaProvider } from "../judge/providers/ollama";
import { OpenAIProvider } from "../judge/providers/openai";
import { renderReport } from "../calibration/report";
import { formatCalibration } from "./format";

/** Everything the CLI touches outside itself, so tests can run it without a terminal or a real API. */
export interface CliEnvironment {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Whether stderr is a terminal (progress is only shown there). */
  isTTY?: boolean;
  /** Overridden in tests with a fake judge. */
  createProvider?: (
    name: string,
    model: string | undefined,
    options?: ProviderFlags,
  ) => JudgeProvider;
  /**
   * Ask the person at the terminal a yes/no question. Absent when nobody can
   * answer (CI, piped input); then the run needs --yes.
   */
  confirm?: (question: string) => Promise<boolean>;
  now?: () => Date;
}

export const USAGE = `Usage: trustjudge calibrate --provider <anthropic|openai|ollama> [options]
       trustjudge report [--in <file>] [--out <file>]

report turns a calibration file into one self-contained HTML page (no scripts,
no external files), for a README screenshot or to share. It makes no judge
calls. Defaults: --in trustjudge.calibration.json, --out trustjudge.report.html.

Runs the judge on every golden case and checks its verdicts against the
human labels, then writes the results to a calibration file.

Options:
  --provider <name>    anthropic, openai or ollama (required)
  --model <id>         judge model (required for openai and ollama;
                       anthropic defaults to claude-sonnet-5-5)
  --effort <level>     anthropic only: low, medium, high, xhigh or max
                       (default: the model's own). Use the same effort as
                       your tests: it is part of the judge fingerprint
  --golden <path>      a .jsonl file or a folder of them (default: golden)
  --runs <n>           judge calls per case, to measure consistency
                       (default: 3; at least 2 are needed for a verdict)
  --threshold <0-1>    score needed to pass (default: 0.7, as in the matchers)
  --timeout <ms>       per judge call (default: 30000, as in the matchers)
  --concurrency <n>    judge calls in parallel (default: 4)
  --matcher <name>     only calibrate this matcher (repeatable)
  --limit <n>          only the first n golden cases (after --matcher), for a
                       cheap smoke run; fewer than 30 cases never gets a verdict
  --out <file>         calibration file (default: trustjudge.calibration.json).
                       A bare file name, e.g. haiku.json, is written to runs/
  -y, --yes            do not ask before making the judge calls (for CI)
  -h, --help           show this help

Before any judge call, the plan (model and number of calls) is shown and you
are asked to confirm.

API keys come from ANTHROPIC_API_KEY or OPENAI_API_KEY; Ollama uses OLLAMA_HOST.
Golden cases are sent to the provider: use fixtures, never real user data.
`;

/** Run the CLI and return its exit code (0 = success, 1 = error). */
export async function runCli(
  argv: readonly string[],
  env: CliEnvironment,
): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    env.stdout(USAGE);
    return 0;
  }
  if (command === "report") {
    try {
      return reportCommand(rest, env);
    } catch (error) {
      if (error instanceof TrustjudgeUsageError || isParseArgsError(error)) {
        env.stderr(`trustjudge: ${error.message}\n`);
        return 1;
      }
      throw error;
    }
  }
  if (command !== "calibrate") {
    env.stderr(
      `${command ? `Unknown command "${command}".` : "No command given."}\n\n${USAGE}`,
    );
    return 1;
  }
  try {
    return await calibrateCommand(rest, env);
  } catch (error) {
    if (
      error instanceof TrustjudgeUsageError ||
      error instanceof GoldenSetError ||
      isParseArgsError(error)
    ) {
      env.stderr(`trustjudge: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

async function calibrateCommand(
  argv: readonly string[],
  env: CliEnvironment,
): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      provider: { type: "string" },
      model: { type: "string" },
      effort: { type: "string" },
      golden: { type: "string", default: "golden" },
      runs: { type: "string", default: "3" },
      threshold: { type: "string", default: "0.7" },
      timeout: { type: "string", default: "30000" },
      concurrency: { type: "string", default: "4" },
      matcher: { type: "string", multiple: true },
      limit: { type: "string" },
      out: { type: "string" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    env.stdout(USAGE);
    return 0;
  }

  const runs = numberFlag("--runs", values.runs, { integer: true, min: 1 });
  const threshold = numberFlag("--threshold", values.threshold, {
    min: 0,
    max: 1,
  });
  const timeoutMs = numberFlag("--timeout", values.timeout, { min: 1 });
  const concurrency = numberFlag("--concurrency", values.concurrency, {
    integer: true,
    min: 1,
  });
  const limit =
    values.limit === undefined
      ? undefined
      : numberFlag("--limit", values.limit, { integer: true, min: 1 });
  if (!values.provider) {
    throw new TrustjudgeUsageError(
      "--provider is required: anthropic, openai or ollama",
    );
  }

  // Load and filter the golden set before creating the provider, so a typo in
  // the golden file never costs an API call.
  const goldenPath = resolve(env.cwd, values.golden);
  let cases = loadGoldenSet(goldenPath).map((golden) => ({
    ...golden,
    source: { ...golden.source, file: relative(env.cwd, golden.source.file) },
  }));
  const wanted = values.matcher ?? [];
  for (const name of wanted) {
    // A matcher name, or one calibration key such as toSatisfyRubric:no-doses.
    const known =
      Object.hasOwn(CALIBRATED_MATCHERS, name) ||
      cases.some((golden) => calibrationKey(golden) === name);
    if (!known) {
      throw new TrustjudgeUsageError(
        `--matcher ${name} is not a calibrated matcher. Choose from: ${Object.keys(CALIBRATED_MATCHERS).join(", ")}`,
      );
    }
    if (
      !cases.some(
        (golden) => golden.matcher === name || calibrationKey(golden) === name,
      )
    ) {
      throw new TrustjudgeUsageError(
        `--matcher ${name}: the golden set has no cases for it`,
      );
    }
  }
  if (wanted.length > 0) {
    cases = cases.filter(
      (golden) =>
        wanted.includes(golden.matcher) ||
        wanted.includes(calibrationKey(golden)),
    );
  }
  const available = cases.length;
  if (limit !== undefined) {
    cases = cases.slice(0, limit);
  }

  // Everything that can fail without spending money fails here, before the
  // question: a missing API key, an unwritable or foreign output file.
  const provider = (env.createProvider ?? createProvider)(
    values.provider,
    values.model,
    { effort: values.effort },
  );
  const judge = judgeLabel({
    provider: provider.name,
    model: provider.model,
    modelSettings: provider.modelSettings,
  });
  // An explicit bare file name goes in runs/; the default stays where the
  // stale-calibration check looks for it.
  const outPath = resolve(
    env.cwd,
    values.out === undefined
      ? "trustjudge.calibration.json"
      : inRunsDir(values.out),
  );
  const existing = readCalibrationFile(outPath);

  const calls = countJudgeCalls(cases, runs);
  const pairwiseNote =
    calls === cases.length * runs
      ? ""
      : " (a toBeImprovementOf case asks twice per run, once in each reading order)";
  // What will be calibrated: each matcher, and each rubric id on its own.
  const matchers = [...new Set(cases.map((golden) => calibrationKey(golden)))];
  const caseLine =
    cases.length < available
      ? `${cases.length} of ${available} (the first ${cases.length}, because of --limit)`
      : `${cases.length}`;
  env.stdout(
    [
      "Calibration plan",
      `  judge:    ${judge}`,
      `  matchers: ${matchers.join(", ")}`,
      `  cases:    ${caseLine}`,
      `  calls:    ${cases.length} cases x ${runs} run${runs === 1 ? "" : "s"} = ${calls} judge call${calls === 1 ? "" : "s"}${pairwiseNote}`,
      `  output:   ${relative(env.cwd, outPath)}`,
      "The golden cases will be sent to this provider.",
      "",
    ].join("\n"),
  );

  if (!values.yes) {
    if (!env.confirm) {
      throw new TrustjudgeUsageError(
        `this would make ${calls} judge calls and there is no terminal to confirm in. Re-run with --yes to go ahead.`,
      );
    }
    const go = await env.confirm(
      `Make ${calls} judge call${calls === 1 ? "" : "s"} to ${judge}? [y/N] `,
    );
    if (!go) {
      env.stderr("Cancelled. No judge calls were made.\n");
      return 1;
    }
  }
  env.stdout("\n");

  const results = await calibrate(cases, {
    provider,
    runs,
    threshold,
    timeoutMs,
    concurrency,
    ...(env.now && { now: env.now }),
    onProgress: (done, total) => {
      if (env.isTTY) {
        env.stderr(
          `\r  judge calls: ${done}/${total}${done === total ? "\n" : ""}`,
        );
      }
    },
  });

  // A judge that never answered is a setup problem (bad key, wrong model, no
  // server), not a judge-quality result. Do not write a misleading file.
  // A pairwise judge whose two orders always disagree DID answer: that is a
  // result (total order bias), so it is written and reported.
  const dead = results.find(
    (result) =>
      result.judgeStats.inconclusiveRate === 1 &&
      (result.orderBias?.pairs ?? 0) === 0,
  );
  if (dead) {
    const firstError = dead.cases[0]?.runs[0]?.inconclusive ?? "unknown error";
    env.stderr(
      `trustjudge: every judge call for ${dead.key ?? dead.matcher} failed, so nothing was written.\n` +
        `  First error: ${firstError}\n`,
    );
    return 1;
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeCalibrationFile(outPath, mergeCalibrations(existing, results));

  env.stdout(
    `${results.map(formatCalibration).join("\n\n")}\n\nWrote ${relative(env.cwd, outPath)}\n`,
  );
  return 0;
}

/** "haiku.json" becomes "runs/haiku.json"; anything with a folder is left alone. */
function inRunsDir(name: string): string {
  return basename(name) === name ? join("runs", name) : name;
}

function reportCommand(argv: readonly string[], env: CliEnvironment): number {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    options: {
      in: { type: "string", default: "trustjudge.calibration.json" },
      out: { type: "string", default: "trustjudge.report.html" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    env.stdout(USAGE);
    return 0;
  }
  // A bare file name that is not here but is in runs/ (where calibrate puts it).
  const inPath = resolve(env.cwd, values.in);
  const inRuns = resolve(env.cwd, inRunsDir(values.in));
  const fromRuns = !existsSync(inPath) && existsSync(inRuns);
  const source = fromRuns ? inRuns : inPath;
  const file = readCalibrationFile(source);
  if (!file) {
    throw new TrustjudgeUsageError(
      `no calibration file at ${relative(env.cwd, inPath)}. Run \`trustjudge calibrate\` first, or pass --in.`,
    );
  }
  const outPath = resolve(env.cwd, values.out);
  writeFileSync(
    outPath,
    renderReport(file, {
      source: relative(env.cwd, source),
      ...(env.now && { generatedAt: env.now() }),
    }),
  );
  env.stdout(`Wrote ${relative(env.cwd, outPath)}\n`);
  return 0;
}

/** Provider flags beyond --provider and --model. */
export interface ProviderFlags {
  effort?: string | undefined;
}

/** The built-in providers, by CLI name. */
export function createProvider(
  name: string,
  model: string | undefined,
  { effort }: ProviderFlags = {},
): JudgeProvider {
  if (effort !== undefined && name !== "anthropic") {
    throw new TrustjudgeUsageError(
      `--effort is only supported by the anthropic provider`,
    );
  }
  switch (name) {
    case "anthropic":
      return new AnthropicProvider({
        ...(model && { model }),
        ...(effort !== undefined && { effort: effort as AnthropicEffort }),
      });
    case "openai":
    case "ollama":
      if (!model) {
        throw new TrustjudgeUsageError(`--model is required for ${name}`);
      }
      return name === "openai"
        ? new OpenAIProvider({ model })
        : new OllamaProvider({ model });
    default:
      throw new TrustjudgeUsageError(
        `unknown provider "${name}". Choose from: anthropic, openai, ollama`,
      );
  }
}

function numberFlag(
  flag: string,
  raw: string | undefined,
  limits: { integer?: boolean; min?: number; max?: number },
): number {
  const value = Number(raw);
  const ok =
    raw !== undefined &&
    raw.trim() !== "" &&
    Number.isFinite(value) &&
    (!limits.integer || Number.isInteger(value)) &&
    (limits.min === undefined || value >= limits.min) &&
    (limits.max === undefined || value <= limits.max);
  if (!ok) {
    const range = [
      limits.integer ? "a whole number" : "a number",
      limits.min !== undefined ? `at least ${limits.min}` : "",
      limits.max !== undefined ? `at most ${limits.max}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    throw new TrustjudgeUsageError(`${flag} must be ${range}, got "${raw}"`);
  }
  return value;
}

/** Node's parseArgs throws errors with a code like ERR_PARSE_ARGS_UNKNOWN_OPTION. */
function isParseArgsError(error: unknown): error is Error {
  if (!(error instanceof Error)) {
    return false;
  }
  const { code } = error as Error & { code?: unknown };
  return typeof code === "string" && code.startsWith("ERR_PARSE_ARGS");
}
