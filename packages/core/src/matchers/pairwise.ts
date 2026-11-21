import {
  improvementPrompt,
  type ImprovementOrder,
} from "../judge/prompts/improvement";
import { roundScore } from "../judge/parse";
import { runJudge, type JudgeOutcome } from "../judge/run";
import { decideVote, votesDisagree, type Vote } from "../judge/vote";
import type { ResolvedJudgeOptions } from "../options";
import {
  resolveOutcome,
  type JudgeDetails,
  type JudgeSample,
  type OrderDetails,
  type Verdict,
} from "../verdict";
import {
  modelSettingsOf,
  noteCalibration,
  type CalibrationIdentity,
  type VerdictBase,
} from "./judged";
import { warn } from "./warnings";

export interface PairInput {
  original: string;
  output: string;
  rubric: string;
}

/**
 * Judge `output` against `original` in both reading orders and combine them.
 *
 * Each order asks "how much better is the OUTPUT?". The original-first score
 * is used as is; the output-first score is flipped (1 minus it), so both sit
 * on one scale. An order votes pass when its score reaches the threshold.
 *
 * The verdict needs BOTH orders to agree: both pass is a pass, both fail is a
 * fail, and anything else is inconclusive (so, like every inconclusive
 * result, a failure unless the user opted into skip). A judge that merely
 * prefers the text it reads first or last cannot get a pass this way.
 *
 * With `samples: N` each order is asked N times and takes the majority of its
 * own samples first.
 */
export async function askJudgePair(
  base: VerdictBase,
  input: PairInput,
  opts: ResolvedJudgeOptions,
  identity?: CalibrationIdentity,
): Promise<Verdict> {
  const requests = {
    forward: improvementPrompt.build({ ...input, order: "original-first" }),
    swapped: improvementPrompt.build({ ...input, order: "output-first" }),
  };
  const warnings: string[] = [...(base.warnings ?? [])];

  // Before spending any tokens: is this judge calibrated as it is now?
  const calibration = noteCalibration(
    base.matcher,
    improvementPrompt,
    opts,
    warnings,
    identity,
  );

  const ask = (order: ImprovementOrder) =>
    Promise.all(
      Array.from({ length: opts.samples }, () =>
        runJudge(
          opts.provider,
          order === "original-first" ? requests.forward : requests.swapped,
          opts.timeoutMs,
        ),
      ),
    );
  const [forwardOutcomes, swappedOutcomes] = await Promise.all([
    ask("original-first"),
    ask("output-first"),
  ]);

  const forward = summariseOrder(
    requests.forward,
    forwardOutcomes,
    false,
    opts.threshold,
  );
  const swapped = summariseOrder(
    requests.swapped,
    swappedOutcomes,
    true,
    opts.threshold,
  );
  for (const [name, side] of [
    ["original first", forward],
    ["output first", swapped],
  ] as const) {
    if (side.samples && votesDisagree(side.samples.map((s) => s.vote))) {
      const message = `${base.matcher}: judge samples disagreed (${name}: ${side.samples.map((s) => s.vote).join(", ")}), so the judge may be unreliable on this input`;
      warnings.push(message);
      warn(message);
    }
  }

  const status = decideVote([forward.vote, swapped.vote]);
  const threshold = opts.threshold;
  const scores = [forward.outputScore, swapped.outputScore];
  const shown = (side: OrderDetails) =>
    side.outputScore === undefined
      ? "no answer"
      : `${side.vote} ${side.outputScore.toFixed(2)}`;

  let reason: string;
  if (status === "pass") {
    reason = `the output was judged better than the original in both orders (${scores.map((s) => s!.toFixed(2)).join(" and ")}, threshold ${threshold.toFixed(2)})`;
  } else if (status === "fail") {
    reason = `the output was judged no better than the original in both orders (${scores.map((s) => s!.toFixed(2)).join(" and ")}, threshold ${threshold.toFixed(2)})`;
  } else if (
    forward.vote !== "inconclusive" &&
    swapped.vote !== "inconclusive"
  ) {
    reason = `the two orders disagreed (original first: ${shown(forward)}; output first: ${shown(swapped)}), so the judge is going by position, not content`;
  } else {
    const missing = [forward, swapped].find((s) => s.vote === "inconclusive");
    reason = `a judge call gave no answer: ${missing?.inconclusive ?? "unknown"}`;
  }

  const judge: JudgeDetails = {
    provider: opts.provider.name,
    model: opts.provider.model,
    ...modelSettingsOf(opts.provider),
    promptId: improvementPrompt.id,
    promptVersion: improvementPrompt.version,
    durationMs: Math.max(
      ...[...forwardOutcomes, ...swappedOutcomes].map((o) => o.durationMs),
    ),
    request: requests.forward,
    orders: { forward, swapped },
    ...(forward.reasoning !== undefined &&
      swapped.reasoning !== undefined && {
        reasoning: `Original first: ${forward.reasoning} Output first: ${swapped.reasoning}`,
      }),
    ...(calibration && { calibration }),
  };

  return {
    ...base,
    threshold,
    status,
    outcome: resolveOutcome(status, opts.onInconclusive),
    stage: "judge",
    reason,
    ...(status !== "inconclusive" && {
      // The weaker of the two orders: a pass needs both to clear the threshold.
      score: Math.min(forward.outputScore!, swapped.outputScore!),
    }),
    judge,
    ...(warnings.length > 0 && { warnings }),
  };
}

/** Turn one order's judge calls into a vote and a score on the "output is better" scale. */
function summariseOrder(
  request: OrderDetails["request"],
  outcomes: JudgeOutcome[],
  flip: boolean,
  threshold: number,
): OrderDetails {
  const samples: JudgeSample[] = outcomes.map((o) => {
    if (o.kind !== "scored") {
      return {
        vote: "inconclusive" as const,
        inconclusive: o.reason,
        ...(o.raw !== undefined && { raw: o.raw }),
        durationMs: o.durationMs,
      };
    }
    const outputScore = flip ? roundScore(1 - o.score) : o.score;
    return {
      vote: outputScore >= threshold ? ("pass" as const) : ("fail" as const),
      score: outputScore,
      reasoning: o.reasoning,
      raw: o.raw,
      durationMs: o.durationMs,
    };
  });

  const vote: Vote = decideVote(samples.map((s) => s.vote));
  const scored = samples.flatMap((s) =>
    s.score === undefined ? [] : [s.score],
  );
  const outputScore = median(scored);
  const representative =
    vote === "inconclusive"
      ? samples.find((s) => s.vote === "inconclusive")
      : samples.find((s) => s.vote === vote);

  return {
    request,
    vote,
    ...(outputScore !== undefined && { outputScore }),
    ...(representative?.reasoning !== undefined && {
      reasoning: representative.reasoning,
    }),
    ...(vote === "inconclusive" && {
      inconclusive:
        representative?.inconclusive ??
        `no majority among ${samples.length} samples`,
    }),
    ...(samples.length > 1 && { samples }),
  };
}

function median(values: number[]): number | undefined {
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
