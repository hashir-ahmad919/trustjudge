import type { MatcherCalibration } from "../calibration/calibrate";
import { percent } from "../calibration/rules";
import type { Agreement } from "../calibration/stats";

const MAX_CASES_SHOWN = 10;

/** Render one matcher's calibration for the terminal. */
export function formatCalibration(result: MatcherCalibration): string {
  const { judge, settings, golden, judgeStats, endToEnd } = result;
  const lines: string[] = [];

  lines.push(`${result.key ?? result.matcher}: ${result.verdict}`);
  for (const reason of result.verdictReasons) {
    lines.push(`  - ${reason}`);
  }
  lines.push(
    `  golden set: ${golden.cases} cases (${golden.pass} pass, ${golden.fail} fail)`,
    `  judge:      ${judge.provider} / ${judge.model}, prompt ${judge.promptId} v${judge.promptVersion}, ` +
      `${settings.runs} run${settings.runs === 1 ? "" : "s"} per case, threshold ${settings.threshold.toFixed(2)}`,
    "",
    "  Judge vs humans (the judge alone, on every case; this decides the verdict)",
    `    inconclusive ${percent(judgeStats.inconclusiveRate)} of ${judgeStats.judgeCalls} judge calls; ` +
      `the figures below count the ${judgeStats.answeredCalls} answered calls only`,
    `    ${agreementLine(judgeStats)}`,
    judgeStats.flipRate === null
      ? "    flip rate n/a (no case got two answers to compare)"
      : `    flip rate ${percent(judgeStats.flipRate)} (${judgeStats.flippedCases} of ${judgeStats.flipMeasuredCases} cases changed answer between runs)`,
  );
  const best = judgeStats.recommendedThreshold;
  if (best && Math.abs(best.threshold - settings.threshold) > 1e-9) {
    lines.push(
      `    best threshold on this set: ${best.threshold.toFixed(2)} (kappa ${best.kappa.toFixed(2)}). ` +
        "Tuned on these same cases, so treat it as a hint.",
    );
  }

  if (result.orderBias) {
    const bias = result.orderBias;
    lines.push(
      "",
      "  Order bias (does swapping which text is read first change the verdict?)",
      bias.rate === null
        ? "    n/a (no run had an answer in both orders)"
        : `    ${percent(bias.rate)} of ${bias.pairs} paired runs changed; the judge favoured the text read first ${bias.favouredFirst} times and the text read second ${bias.favouredSecond} times`,
    );
  }

  lines.push(
    "",
    "  End to end (precheck + judge, what your tests see; inconclusive counts as fail)",
    `    ${agreementLine(endToEnd)}`,
    `    precheck caught ${endToEnd.precheckCatches} of ${golden.fail} real failures without a judge call`,
    `    precheck false alarms: ${endToEnd.precheckFalseAlarms.length} of ${golden.pass} passes` +
      (endToEnd.precheckFalseAlarms.length > 0
        ? ` (${endToEnd.precheckFalseAlarms.join(", ")})`
        : ""),
  );
  if (endToEnd.softHits.length > 0) {
    lines.push(
      `    soft precheck hits left to the judge: ${endToEnd.softHits.length} (${endToEnd.softHits.join(", ")})`,
    );
  }

  for (const projection of result.samplesProjection ?? []) {
    lines.push(
      "",
      `  If you use samples: ${projection.n} (same judge calls, no extra cost; the verdict above stays single-call)`,
      `    ${agreementLine(projection.judge)}`,
      `    no majority ${percent(projection.inconclusiveRate)} of ${projection.groups} voted verdicts; the samples disagreed on ${projection.disagreedCases} of ${projection.cases} cases (each would carry a flakiness warning)`,
      `    end to end ${rate(projection.endToEnd.accuracy)} accuracy (single call: ${rate(endToEnd.accuracy)})`,
    );
    if (!projection.stabilityMeasurable) {
      lines.push(
        `    how stable the voted verdict is needs --runs ${2 * projection.n} or more`,
      );
    }
  }

  const disagreements = result.cases.filter((c) =>
    c.judgeCalls.some((call) => call !== "inconclusive" && call !== c.human),
  );
  if (disagreements.length > 0) {
    lines.push("", "  Where the judge's answer disagreed with the human label");
    for (const c of disagreements.slice(0, MAX_CASES_SHOWN)) {
      const scores = c.runs
        .map((run) =>
          run.score === undefined ? "inconclusive" : run.score.toFixed(2),
        )
        .join(", ");
      lines.push(
        `    ${c.id}  human ${c.human}, judge ${c.judgeCalls.join(", ")} (scores ${scores})`,
      );
      if (c.note) {
        lines.push(`      ${c.note}`);
      }
    }
    lines.push(...more(disagreements.length));
  }

  const unanswered = result.cases.filter((c) =>
    c.runs.some((run) => run.inconclusive),
  );
  if (unanswered.length > 0) {
    lines.push("", "  Judge calls that gave no usable answer");
    for (const c of unanswered.slice(0, MAX_CASES_SHOWN)) {
      const failed = c.runs.filter((run) => run.inconclusive);
      lines.push(
        `    ${c.id}  ${failed.length} of ${c.runs.length} call${c.runs.length === 1 ? "" : "s"}: ${failed[0]?.inconclusive ?? ""}`,
      );
    }
    lines.push(...more(unanswered.length));
  }

  return lines.join("\n");
}

function more(count: number): string[] {
  return count > MAX_CASES_SHOWN
    ? [`    ...and ${count - MAX_CASES_SHOWN} more in the calibration file`]
    : [];
}

function agreementLine(stats: Agreement): string {
  return [
    `accuracy ${rate(stats.accuracy)}`,
    `sensitivity ${rate(stats.sensitivity)}`,
    `specificity ${rate(stats.specificity)}`,
    `kappa ${stats.kappa === null ? "n/a" : stats.kappa.toFixed(2)}`,
  ].join("   ");
}

function rate(value: number | null): string {
  return value === null ? "n/a" : percent(value);
}
