import { calibrationKey } from "../calibration/golden";
import { checkCalibration } from "../calibration/staleness";
import { TrustjudgeCalibrationError } from "../errors";
import type { PromptTemplate } from "../judge/prompts/shared";
import type { JudgeProvider } from "../judge/provider";
import { settingsEntries, type ModelSettings } from "../judge/settings";
import { roundScore } from "../judge/parse";
import { runJudge, type JudgeOutcome } from "../judge/run";
import { decideVote, votesDisagree } from "../judge/vote";
import type { ResolvedJudgeOptions } from "../options";
import {
  resolveOutcome,
  type CalibrationNote,
  type JudgeDetails,
  type JudgeSample,
  type Verdict,
  type VerdictStatus,
} from "../verdict";
import { warn, warnOnce } from "./warnings";

/** `{ modelSettings }` for a verdict's judge details, or nothing when unset. */
export function modelSettingsOf(provider: JudgeProvider): {
  modelSettings?: ModelSettings;
} {
  return settingsEntries(provider.modelSettings).length > 0
    ? { modelSettings: provider.modelSettings }
    : {};
}

/** Matchers whose judge is a free-text rubric, calibrated per rubric id. */
const RUBRIC_MATCHERS = new Set(["toSatisfyRubric", "toBeImprovementOf"]);

/** What makes a calibration specific: a rubric (id and text) or a locale. */
export interface CalibrationIdentity {
  rubric?: { id?: string | undefined; text: string };
  locale?: string;
}

/** The fields a matcher fills in before any check runs. */
export type VerdictBase = Pick<Verdict, "matcher" | "output"> &
  Partial<
    Pick<
      Verdict,
      | "original"
      | "rubric"
      | "tone"
      | "context"
      | "locale"
      | "findings"
      | "warnings"
    >
  >;

/** A deterministic precheck failed. The judge is not called. */
export function precheckFailure(
  base: VerdictBase,
  reason: string,
  findings?: string[],
): Verdict {
  return {
    ...base,
    status: "fail",
    outcome: "fail",
    stage: "precheck",
    reason,
    ...(findings && { findings }),
  };
}

/**
 * Ask the judge and turn its answer into a verdict. Shared by every judged
 * matcher so the threshold, inconclusive, calibration and sampling rules are
 * applied identically everywhere.
 */
export async function askJudge<Input>(
  base: VerdictBase,
  prompt: PromptTemplate<Input>,
  input: Input,
  opts: ResolvedJudgeOptions,
  /** For toSatisfyRubric: the rule, so the calibration for that rubric id is the one checked. */
  identity?: CalibrationIdentity,
): Promise<Verdict> {
  const request = prompt.build(input);
  const warnings: string[] = [...(base.warnings ?? [])];

  // Before spending any tokens: is this judge calibrated as it is now?
  const calibration = noteCalibration(
    base.matcher,
    prompt,
    opts,
    warnings,
    identity,
  );

  const outcomes = await Promise.all(
    Array.from({ length: opts.samples }, () =>
      runJudge(opts.provider, request, opts.timeoutMs),
    ),
  );

  const judgeBase = {
    provider: opts.provider.name,
    model: opts.provider.model,
    ...modelSettingsOf(opts.provider),
    promptId: prompt.id,
    promptVersion: prompt.version,
    request,
    ...(calibration && { calibration }),
  };
  const common = {
    ...base,
    threshold: opts.threshold,
    stage: "judge" as const,
  };
  const finish = (verdict: Omit<Verdict, "outcome">): Verdict => ({
    ...verdict,
    outcome: resolveOutcome(verdict.status, opts.onInconclusive),
    ...(warnings.length > 0 && { warnings }),
  });

  if (outcomes.length === 1) {
    return finish({
      ...common,
      ...single(outcomes[0]!, opts.threshold, judgeBase),
    });
  }
  return finish({
    ...common,
    ...majority(base.matcher, outcomes, opts.threshold, judgeBase, warnings),
  });
}

type JudgeBase = Omit<JudgeDetails, "durationMs">;

/** One judge call: the original behaviour. */
function single(
  result: JudgeOutcome,
  threshold: number,
  judgeBase: JudgeBase,
): Pick<Verdict, "status" | "reason" | "score" | "judge"> {
  const judge: JudgeDetails = {
    ...judgeBase,
    durationMs: result.durationMs,
    ...(result.raw !== undefined && { raw: result.raw }),
  };
  if (result.kind === "inconclusive") {
    return { status: "inconclusive", reason: result.reason, judge };
  }
  const passed = result.score >= threshold;
  const score = result.score.toFixed(2);
  return {
    status: passed ? "pass" : "fail",
    reason: passed
      ? `judge score ${score} meets threshold ${threshold.toFixed(2)}`
      : `judge score ${score} is below threshold ${threshold.toFixed(2)}`,
    score: result.score,
    judge: { ...judge, reasoning: result.reasoning },
  };
}

/**
 * Several judge calls (the `samples` option). A verdict needs a majority of
 * ALL samples: an inconclusive sample counts against both pass and fail, so
 * "pass, inconclusive, inconclusive" is inconclusive, never a silent pass.
 * A tie is inconclusive too.
 */
function majority(
  matcher: string,
  outcomes: JudgeOutcome[],
  threshold: number,
  judgeBase: JudgeBase,
  warnings: string[],
): Pick<Verdict, "status" | "reason" | "score" | "judge"> {
  const samples: JudgeSample[] = outcomes.map((o) =>
    o.kind === "scored"
      ? {
          vote: o.score >= threshold ? "pass" : "fail",
          score: o.score,
          reasoning: o.reasoning,
          raw: o.raw,
          durationMs: o.durationMs,
        }
      : {
          vote: "inconclusive",
          inconclusive: o.reason,
          ...(o.raw !== undefined && { raw: o.raw }),
          durationMs: o.durationMs,
        },
  );
  const count = (vote: JudgeSample["vote"]) =>
    samples.filter((s) => s.vote === vote).length;
  const status: VerdictStatus = decideVote(samples.map((s) => s.vote));

  if (votesDisagree(samples.map((s) => s.vote))) {
    const message = `${matcher}: judge samples disagreed (${samples.map((s) => s.vote).join(", ")}), so the judge may be unreliable on this input`;
    warnings.push(message);
    warn(message);
  }

  const scores = samples.flatMap((s) =>
    s.score === undefined ? [] : [s.score],
  );
  const median = medianOf(scores);
  // Show the reasoning of the sample that best represents the verdict.
  const representative =
    status === "inconclusive"
      ? samples.find((s) => s.vote === "inconclusive")
      : samples
          .filter((s) => s.vote === status)
          .sort(
            (a, b) =>
              Math.abs(a.score! - median!) - Math.abs(b.score! - median!),
          )[0];

  const judge: JudgeDetails = {
    ...judgeBase,
    durationMs: Math.max(...samples.map((s) => s.durationMs)),
    samples,
    ...(representative?.reasoning !== undefined && {
      reasoning: representative.reasoning,
    }),
    ...(representative?.raw !== undefined && { raw: representative.raw }),
  };

  if (status === "inconclusive") {
    const reason =
      count("inconclusive") === samples.length
        ? `all ${samples.length} judge samples were inconclusive: ${samples[0]?.inconclusive ?? ""}`
        : `judge samples gave no majority (${count("pass")} pass, ${count("fail")} fail, ${count("inconclusive")} inconclusive)`;
    return { status, reason, judge };
  }
  return {
    status,
    reason: `${count(status)} of ${samples.length} judge samples say ${status} (median score ${median!.toFixed(2)}, threshold ${threshold.toFixed(2)})`,
    score: median!,
    judge,
  };
}

/**
 * Check the calibration file. Stale or missing calibration warns once per
 * process; in strict mode it throws instead, before any judge call. With no
 * calibration file at all, only strict mode speaks up: a project that does
 * not calibrate should not get a warning on every test.
 */
export function noteCalibration<Input>(
  matcher: string,
  prompt: PromptTemplate<Input>,
  opts: ResolvedJudgeOptions,
  warnings: string[],
  identity?: CalibrationIdentity,
): CalibrationNote | undefined {
  const rubric = identity?.rubric;
  if (opts.calibration === false) {
    return undefined;
  }
  // A rubric is a different rule every time, so it is calibrated per rubric id.
  // Without an id there is nothing to check it against: say nothing, unless
  // strict mode asks for everything to be calibrated.
  if (RUBRIC_MATCHERS.has(matcher) && rubric?.id === undefined) {
    if (opts.calibration.strict) {
      throw new TrustjudgeCalibrationError(
        `trustjudge: ${matcher}: no rubricId, so this rubric cannot be checked against a calibration. Pass { rubricId } (a short id such as "no-doses"). Strict calibration is on, so this fails.`,
      );
    }
    return undefined;
  }
  const key = calibrationKey({
    matcher,
    rubricId: rubric?.id,
    locale: identity?.locale,
  });
  const note = checkCalibration(
    {
      provider: opts.provider.name,
      model: opts.provider.model,
      matcher,
      promptId: prompt.id,
      promptVersion: prompt.version,
      rubricId: rubric?.id,
      rubric: rubric?.text,
      locale: identity?.locale,
      modelSettings: opts.provider.modelSettings,
    },
    opts.calibration.file,
  );
  if (note.status === "current") {
    return note;
  }

  const message =
    note.status === "stale"
      ? `trustjudge: ${key}: judge changed since last calibration (${note.detail}), rerun \`trustjudge calibrate\``
      : `trustjudge: ${key}: not calibrated (${note.detail}), run \`trustjudge calibrate\``;

  if (opts.calibration.strict) {
    throw new TrustjudgeCalibrationError(
      `${message}. Strict calibration is on, so this fails.`,
    );
  }
  if (note.fileFound) {
    warnings.push(message);
    warnOnce(message);
  }
  return note;
}

function medianOf(values: number[]): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return roundScore(
    sorted.length % 2 === 1
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2,
  );
}
