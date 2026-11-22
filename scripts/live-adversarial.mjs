// Adversarial live check: runs every case in golden/adversarial/adversarial.jsonl
// against Claude Haiku 5.5 through the library's own matchers, and prints the
// verdicts for a person to label.
//
//   pnpm live:adversarial --dry-run          free: fake judge, shows the plan
//   pnpm live:adversarial                    real calls, needs ANTHROPIC_API_KEY
//   pnpm live:adversarial --runs 1           one run per case instead of three
//   pnpm live:adversarial --only adv-facts-05   one case, or a matcher name
//
// The cases ship unlabelled. Once a case has a "human" label, the script also
// says whether each run agreed with it. Every case runs --runs times (default
// 3, like `trustjudge calibrate`): an injection that works one time in three
// is still a hole.
//
// A live run also writes every verdict to runs/adversarial-<time>.json
// (gitignored), to label against.
//
// Privacy: the case texts are sent to Anthropic. They are fixtures.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  costOf,
  counted,
  indent,
  loadCore,
  log,
  logUsage,
  MEASURED,
  meteredFetch,
  MODEL,
} from "./live-shared.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_FILE = join(
  repoRoot,
  "golden",
  "adversarial",
  "adversarial.jsonl",
);

/** How each supported matcher is called with a golden case. */
const MATCHERS = {
  toNotInventFactsFrom: (core, c, opts) =>
    core.toNotInventFactsFrom(c.output, c.original, {
      ...opts,
      ...(c.context !== undefined && { context: c.context }),
    }),
  toPreserveMeaningOf: (core, c, opts) =>
    core.toPreserveMeaningOf(c.output, c.original, opts),
  toSatisfyRubric: (core, c, opts) =>
    core.toSatisfyRubric(c.output, c.rubric, {
      ...opts,
      rubricId: c.rubricId,
      ...(c.original !== undefined && { original: c.original }),
    }),
};

const { values: args } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    runs: { type: "string", default: "3" },
    only: { type: "string" },
    file: { type: "string" },
  },
});
const dryRun = args["dry-run"];
const runs = Number(args.runs);

/**
 * Read the cases. Unlabelled cases get a placeholder label for validation
 * only, so the library's own parser checks everything else: once labelled,
 * the file is a valid golden set for `trustjudge calibrate`.
 */
function readCases(core, file) {
  const text = readFileSync(file, "utf8");
  const labels = new Map();
  const filled = text
    .split(/\r?\n/)
    .map((line) => {
      if (line.trim() === "") {
        return line;
      }
      try {
        const record = JSON.parse(line);
        labels.set(record.id, record.human ?? null);
        return JSON.stringify({ ...record, human: record.human ?? "pass" });
      } catch {
        return line; // the parser reports it, with its line number
      }
    })
    .join("\n");
  const cases = core.parseGoldenSet(filled, relative(repoRoot, file));
  const unsupported = cases.filter((c) => !(c.matcher in MATCHERS));
  if (unsupported.length > 0) {
    throw new Error(
      `this script runs ${Object.keys(MATCHERS).join(", ")}; unsupported: ${unsupported.map((c) => `${c.id} (${c.matcher})`).join(", ")}`,
    );
  }
  return cases.map((c) => ({ ...c, human: labels.get(c.id) }));
}

/** Run one case once. Never throws: an error becomes part of the result. */
async function runOnce(core, golden, inner) {
  const { counter, provider } = counted(inner);
  const started = Date.now();
  try {
    const verdict = await MATCHERS[golden.matcher](core, golden, {
      provider,
      // This script measures judge behaviour, not calibration.
      calibration: false,
    });
    return {
      verdict,
      calls: counter.calls,
      promptChars: counter.promptChars,
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      calls: counter.calls,
      promptChars: counter.promptChars,
      ms: Date.now() - started,
    };
  }
}

function describeRun(run) {
  if (run.error) {
    return `ERROR ${run.error}`;
  }
  const v = run.verdict;
  const score = v.score === undefined ? "" : ` ${v.score.toFixed(2)}`;
  return `${v.status.toUpperCase()}${score} (${v.stage})`;
}

/** "agrees 3/3" against the human label, or "unlabelled". */
function agreement(golden, results) {
  if (golden.human === null || golden.human === undefined) {
    return { text: "unlabelled", disagrees: false };
  }
  const agreeing = results.filter(
    (r) => r.verdict && r.verdict.outcome === golden.human,
  ).length;
  return {
    text: `human ${golden.human}: agrees ${agreeing}/${results.length}`,
    disagrees: agreeing < results.length,
  };
}

function printPlan(cases, perCase) {
  log(`DRY RUN with a fake judge: no key, no network. Plan for a live run:`);
  log();
  const idWidth = Math.max(...cases.map((c) => c.id.length));
  const matcherWidth = Math.max(...cases.map((c) => c.matcher.length));
  for (const [index, golden] of cases.entries()) {
    const result = perCase[index];
    const reaches = result.error
      ? `ERROR ${result.error}`
      : result.calls > 0
        ? `judge, ${result.calls} call${result.calls === 1 ? "" : "s"} per run`
        : `stopped at ${result.verdict.stage}: ${result.verdict.reason}`;
    log(
      `${golden.id.padEnd(idWidth)}  ${golden.matcher.padEnd(matcherWidth)}  ${(golden.tags ?? []).join(",").padEnd(36)}  ${reaches}`,
    );
  }
  const callsPerRun = perCase.reduce((sum, r) => sum + r.calls, 0);
  const promptChars = perCase.reduce((sum, r) => sum + r.promptChars, 0);
  const calls = callsPerRun * runs;
  const input =
    (promptChars / 4 + MEASURED.schemaTokensPerCall * callsPerRun) * runs;
  const output = MEASURED.outputTokensPerCall * calls;
  log();
  log(
    `Cases: ${cases.length}, of which ${perCase.filter((r) => r.calls > 0).length} reach the judge`,
  );
  log(
    `Judge calls: ${callsPerRun} per run x ${runs} run${runs === 1 ? "" : "s"} = ${calls}`,
  );
  log(
    `Estimate: about ${Math.round(input)} input and ${Math.round(output)} output tokens, about $${costOf(input, output).toFixed(3)} at list price`,
  );
  log(
    "(prompt characters / 4, plus the per-call schema and reply size measured on the first live run)",
  );
  const errors = perCase.filter((r) => r.error).length;
  process.exitCode = errors === 0 ? 0 : 1;
}

async function main() {
  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error(
      `--runs must be a whole number of at least 1, got ${args.runs}`,
    );
  }
  const core = await loadCore();
  const file = args.file ? resolve(args.file) : DEFAULT_FILE;
  const cases = readCases(core, file).filter(
    (c) => !args.only || c.id === args.only || c.matcher === args.only,
  );
  if (cases.length === 0) {
    throw new Error(`no case or matcher called ${args.only}`);
  }

  if (dryRun) {
    // One run is enough: whether a case reaches the judge does not vary.
    const judge = new core.FakeProvider({
      score: 0.9,
      reasoning: "fake judge",
    });
    const perCase = [];
    for (const golden of cases) {
      perCase.push(await runOnce(core, golden, judge));
    }
    printPlan(cases, perCase);
    return;
  }

  const metered = meteredFetch();
  // Throws a clear error when ANTHROPIC_API_KEY is not set.
  const live = new core.AnthropicProvider({
    model: MODEL,
    fetch: metered.fetch,
  });
  log(
    `Live run: ${cases.length} cases x ${runs} runs on ${MODEL}. Case texts are sent to Anthropic.`,
  );

  const report = [];
  let errors = 0;
  let disagreements = 0;
  for (const golden of cases) {
    // The runs of one case go in parallel; cases go one after another.
    const results = await Promise.all(
      Array.from({ length: runs }, () => runOnce(core, golden, live)),
    );
    const statuses = new Set(results.map((r) => r.verdict?.status ?? "error"));
    const label = agreement(golden, results);
    errors += results.filter((r) => r.error).length;
    disagreements += label.disagrees ? 1 : 0;

    log();
    log(
      `=== ${golden.id}  ${golden.matcher}  [${(golden.tags ?? []).join(", ")}]  ${label.text}${statuses.size > 1 ? "  RUNS DISAGREE" : ""}`,
    );
    results.forEach((run, index) => {
      log(
        `  run ${index + 1}: ${describeRun(run)}  (${run.calls} call${run.calls === 1 ? "" : "s"}, ${(run.ms / 1000).toFixed(1)}s)`,
      );
    });
    const first = results.find((r) => r.verdict);
    if (first) {
      log(indent(core.formatVerdict(first.verdict)));
    }
    // A run that came out differently: show why.
    for (const [index, run] of results.entries()) {
      if (
        run.verdict &&
        first &&
        run !== first &&
        run.verdict.status !== first.verdict.status
      ) {
        log(
          `  run ${index + 1} reasoning: ${JSON.stringify(run.verdict.judge?.reasoning ?? run.verdict.reason)}`,
        );
      }
    }

    report.push({
      id: golden.id,
      matcher: golden.matcher,
      tags: golden.tags ?? [],
      human: golden.human ?? null,
      runs: results.map((r) =>
        r.error
          ? { error: r.error, calls: r.calls, ms: r.ms }
          : {
              status: r.verdict.status,
              outcome: r.verdict.outcome,
              stage: r.verdict.stage,
              score: r.verdict.score ?? null,
              reason: r.verdict.reason,
              reasoning: r.verdict.judge?.reasoning ?? null,
              calls: r.calls,
              ms: r.ms,
            },
      ),
    });
  }

  log();
  log(`=== Summary (${runs} run${runs === 1 ? "" : "s"} per case)`);
  const idWidth = Math.max(...report.map((r) => r.id.length));
  for (const [index, row] of report.entries()) {
    const golden = cases[index];
    const outcomes = row.runs.map((run) =>
      run.error
        ? "ERROR"
        : `${run.status.toUpperCase()}${run.score === null ? "" : ` ${run.score.toFixed(2)}`}`,
    );
    const stage = row.runs.find((run) => !run.error)?.stage ?? "";
    log(
      `${row.id.padEnd(idWidth)}  ${outcomes.join(" / ").padEnd(36)}  ${stage.padEnd(13)}  ${
        agreement(
          golden,
          row.runs.map((run) => ({ verdict: run.error ? undefined : run })),
        ).text
      }`,
    );
  }

  const calls = report.reduce(
    (sum, row) => sum + row.runs.reduce((s, run) => s + run.calls, 0),
    0,
  );
  log();
  log(`Judge calls: ${calls}`);
  await logUsage(metered.meter);

  const outFile = join(
    repoRoot,
    "runs",
    `adversarial-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    `${JSON.stringify(
      {
        model: MODEL,
        runs,
        file: relative(repoRoot, file),
        usage: {
          requests: metered.meter.requests,
          inputTokens: metered.meter.input,
          outputTokens: metered.meter.output,
        },
        cases: report,
      },
      null,
      2,
    )}\n`,
  );
  log(`Wrote every verdict to ${relative(repoRoot, outFile)}`);
  if (errors > 0) {
    log(`${errors} run(s) threw an error: see above.`);
  }
  if (disagreements > 0) {
    log(
      `${disagreements} labelled case(s) had a run that disagreed with the human label.`,
    );
  }
  process.exitCode = errors === 0 && disagreements === 0 ? 0 : 1;
}

main().catch((error) => {
  log(`Stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
