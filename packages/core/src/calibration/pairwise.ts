import type { JudgeOutcome } from "../judge/run";
import { roundScore } from "../judge/parse";
import { decideVote, type Vote } from "../judge/vote";
import type { JudgeRun } from "./calibrate";

/**
 * Pairwise calibration (toBeImprovementOf). Each run asks the judge twice,
 * with the original first and with the output first. The two answers are put
 * on one scale (how much better the OUTPUT is) and combined with the same
 * rule the matcher uses: both orders must agree, or the run is inconclusive.
 */

/** What the judge said in one reading order. */
export interface OrderResult {
  /** How much better the output is, 0 to 1, whichever way round it was shown. */
  outputScore?: number;
  reasoning?: string;
  inconclusive?: string;
}

function side(outcome: JudgeOutcome, flip: boolean): OrderResult {
  return outcome.kind === "scored"
    ? {
        outputScore: flip ? roundScore(1 - outcome.score) : outcome.score,
        reasoning: outcome.reasoning,
      }
    : { inconclusive: outcome.reason };
}

function voteOf(order: OrderResult, threshold: number): Vote {
  if (order.outputScore === undefined) {
    return "inconclusive";
  }
  return order.outputScore >= threshold ? "pass" : "fail";
}

const label = (order: OrderResult, vote: Vote): string =>
  order.outputScore === undefined
    ? "no answer"
    : `${vote} ${order.outputScore.toFixed(2)}`;

/** Combine the two orders of one run into a single judge run. */
export function combineOrders(
  forwardOutcome: JudgeOutcome,
  swappedOutcome: JudgeOutcome,
  threshold: number,
): JudgeRun {
  const forward = side(forwardOutcome, false);
  const swapped = side(swappedOutcome, true);
  const forwardVote = voteOf(forward, threshold);
  const swappedVote = voteOf(swapped, threshold);
  const verdict = decideVote([forwardVote, swappedVote]);
  const durationMs = forwardOutcome.durationMs + swappedOutcome.durationMs;
  const orders = { forward, swapped };

  if (verdict !== "inconclusive") {
    // The weaker order: a pass needs both to clear the threshold.
    return {
      score: Math.min(forward.outputScore!, swapped.outputScore!),
      reasoning: `Original first: ${forward.reasoning ?? ""} Output first: ${swapped.reasoning ?? ""}`,
      durationMs,
      orders,
    };
  }
  const disagreed =
    forwardVote !== "inconclusive" && swappedVote !== "inconclusive";
  return {
    inconclusive: disagreed
      ? `the two orders disagreed (original first: ${label(forward, forwardVote)}; output first: ${label(swapped, swappedVote)})`
      : `a judge call gave no answer: ${forward.inconclusive ?? swapped.inconclusive ?? "unknown"}`,
    durationMs,
    orders,
  };
}

/**
 * Order bias: how often swapping which text is read first changes the
 * judge's verdict. 0 means the judge goes by content.
 */
export interface OrderBias {
  /** Runs where both orders gave an answer. */
  pairs: number;
  /** Of those, runs where the two orders disagreed. */
  changed: number;
  /** changed / pairs, or null when no run had two answers. */
  rate: number | null;
  /** Disagreements where the judge preferred the text read FIRST both times. */
  favouredFirst: number;
  /** Disagreements where the judge preferred the text read SECOND both times. */
  favouredSecond: number;
}

export function orderBias(
  runs: readonly JudgeRun[],
  threshold: number,
): OrderBias {
  let pairs = 0;
  let favouredFirst = 0;
  let favouredSecond = 0;
  for (const run of runs) {
    const f = run.orders?.forward.outputScore;
    const s = run.orders?.swapped.outputScore;
    if (f === undefined || s === undefined) {
      continue;
    }
    pairs++;
    const forwardPass = f >= threshold;
    const swappedPass = s >= threshold;
    // Original first: output is B (second). Output first: output is A (first).
    if (forwardPass && !swappedPass) {
      favouredSecond++; // said "B is better" in both orders
    } else if (!forwardPass && swappedPass) {
      favouredFirst++; // said "A is better" in both orders
    }
  }
  const changed = favouredFirst + favouredSecond;
  return {
    pairs,
    changed,
    rate: pairs === 0 ? null : changed / pairs,
    favouredFirst,
    favouredSecond,
  };
}
