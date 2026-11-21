import { judgeLabel } from "./judge/settings";
import type { CalibrationNote, Verdict } from "./verdict";

const DEFAULT_MAX_CHARS = 500;

/**
 * Render a verdict as a multi-line message for test output.
 * Adapters use this as the assertion failure message.
 */
export function formatVerdict(
  verdict: Verdict,
  options: { maxChars?: number } = {},
): string {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const lines: string[] = [
    `trustjudge ${verdict.matcher}: ${headline(verdict)}`,
  ];
  const add = (label: string, value: string) => {
    // Labels line up in a 12-character column; a longer label still gets a space.
    lines.push(`  ${`${label}: `.padEnd(12)}${indentContinuation(value)}`);
  };

  add("reason", verdict.reason);
  if (verdict.findings && verdict.findings.length > 0) {
    add("findings", verdict.findings.map((item) => `- ${item}`).join("\n"));
  }
  add("decided by", stageText(verdict));

  if (verdict.score !== undefined) {
    const threshold =
      verdict.threshold === undefined
        ? ""
        : ` (threshold ${verdict.threshold.toFixed(2)})`;
    add("score", `${verdict.score.toFixed(2)}${threshold}`);
  }

  const { judge } = verdict;
  if (judge) {
    add(
      "judge",
      `${judgeLabel(judge)}, prompt ${judge.promptId} v${judge.promptVersion}, ${judge.durationMs} ms`,
    );
    if (judge.orders) {
      const side = (name: string, o: typeof judge.orders.forward) =>
        `${name} ${o.outputScore === undefined ? "no answer" : `${o.vote} ${o.outputScore.toFixed(2)}`}`;
      add(
        "orders",
        `${side("original first:", judge.orders.forward)}, ${side("output first:", judge.orders.swapped)} (scores are how much better the output is)`,
      );
    }
    if (judge.samples) {
      add(
        "samples",
        judge.samples
          .map((s) =>
            s.score === undefined ? s.vote : `${s.vote} ${s.score.toFixed(2)}`,
          )
          .join(", "),
      );
    }
    if (judge.reasoning !== undefined) {
      add("reasoning", truncate(judge.reasoning, maxChars));
    } else if (judge.raw !== undefined) {
      add("raw reply", truncate(judge.raw, maxChars));
    }
    if (judge.calibration) {
      add("calibrated", calibrationText(judge.calibration));
    }
  }
  for (const warning of verdict.warnings ?? []) {
    add("warning", warning);
  }

  if (verdict.metrics) {
    const parts = Object.entries(verdict.metrics).map(
      ([key, value]) => `${key}=${formatNumber(value)}`,
    );
    add("measured", parts.join(", "));
  }

  if (verdict.rubric !== undefined) {
    add("rubric", truncate(verdict.rubric, maxChars));
  }
  if (verdict.tone !== undefined) {
    add("tone", truncate(verdict.tone, maxChars));
  }
  if (verdict.locale !== undefined) {
    add("locale", verdict.locale);
  }
  if (verdict.context !== undefined) {
    add("context", truncate(verdict.context, maxChars));
  }
  if (verdict.original !== undefined) {
    add("original", truncate(verdict.original, maxChars));
  }
  add("output", truncate(verdict.output, maxChars));

  return lines.join("\n");
}

function headline(verdict: Verdict): string {
  if (verdict.status === "inconclusive") {
    return verdict.outcome === "skip"
      ? "INCONCLUSIVE, test skipped (onInconclusive: 'skip')"
      : "INCONCLUSIVE, counted as a failure (set onInconclusive: 'skip' to skip instead)";
  }
  return verdict.status === "pass" ? "PASS" : "FAIL";
}

function calibrationText(note: CalibrationNote): string {
  const date = note.calibratedAt ? note.calibratedAt.slice(0, 10) : undefined;
  switch (note.status) {
    case "current":
      return `${note.verdict ?? "unknown verdict"}${date ? ` on ${date}` : ""}`;
    case "stale":
      return `STALE (${note.detail ?? "judge changed"})`;
    case "missing":
      return `no (${note.detail ?? "not calibrated"})`;
  }
}

function stageText(verdict: Verdict): string {
  switch (verdict.stage) {
    case "precheck":
      return "deterministic precheck (judge not called)";
    case "deterministic":
      return "deterministic check (no judge needed)";
    case "judge":
      return "LLM judge";
  }
}

/**
 * Shorten long text, saying how much was cut so nobody mistakes it for the
 * full value. Text is only cut when that makes it shorter: hiding 9 chars
 * behind a 25-char "[truncated, ...]" note would only lose information.
 */
export function truncate(text: string, maxChars: number): string {
  // Array.from splits by code point, so we never cut an emoji in half.
  const chars = Array.from(text);
  const whole = JSON.stringify(text);
  if (chars.length <= maxChars) {
    return whole;
  }
  const kept = chars.slice(0, maxChars).join("");
  const cut = `${JSON.stringify(kept)}... [truncated, ${chars.length - maxChars} more chars]`;
  return Array.from(cut).length < Array.from(whole).length ? cut : whole;
}

function indentContinuation(value: string): string {
  return value.replace(/\n/g, `\n${" ".repeat(14)}`);
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
