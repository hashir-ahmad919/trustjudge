import type { HumanLabel } from "./golden";

/** One judge call, read at a threshold. */
export type JudgeCall = "pass" | "fail" | "inconclusive";

/** A verdict the judge actually gave (an inconclusive call is not an answer). */
export type Answer = "pass" | "fail";

/**
 * How verdicts line up with the human labels. A "positive" is a real failure,
 * because catching bad rewrites is the judge's job.
 */
export interface Confusion {
  /** Human said fail, judge said fail. */
  caughtFailures: number;
  /** Human said fail, judge said pass. The dangerous kind: a bad rewrite goes green. */
  missedFailures: number;
  /** Human said pass, judge said pass. */
  correctPasses: number;
  /** Human said pass, judge said fail. Crying wolf. */
  falseAlarms: number;
}

export interface Agreement {
  /** How many verdicts were compared. */
  total: number;
  confusion: Confusion;
  /** Share of verdicts that match the human label. Null when there is nothing to compare. */
  accuracy: number | null;
  /** Share of real failures caught. Null when there are no human-fail verdicts. */
  sensitivity: number | null;
  /** Share of real passes left alone. Null when there are no human-pass verdicts. */
  specificity: number | null;
  /**
   * Cohen's kappa: agreement beyond what chance alone would produce.
   * 1 is perfect, 0 is no better than chance, below 0 is worse than chance.
   * Unlike accuracy, it is not fooled by an unbalanced set (a judge that
   * always says "fail" scores high accuracy on a mostly-fail set, but kappa 0).
   */
  kappa: number | null;
}

/**
 * Compare answers with human labels. Takes answers only: callers decide what
 * an inconclusive call means (the judge stats leave it out; the end-to-end
 * stats count it as "fail", as a test run does).
 */
export function agreement(
  pairs: ReadonlyArray<{ human: HumanLabel; verdict: Answer }>,
): Agreement {
  const confusion: Confusion = {
    caughtFailures: 0,
    missedFailures: 0,
    correctPasses: 0,
    falseAlarms: 0,
  };
  for (const { human, verdict } of pairs) {
    if (human === "fail") {
      confusion[verdict === "fail" ? "caughtFailures" : "missedFailures"]++;
    } else {
      confusion[verdict === "fail" ? "falseAlarms" : "correctPasses"]++;
    }
  }

  const { caughtFailures, missedFailures, correctPasses, falseAlarms } =
    confusion;
  const total = pairs.length;
  const humanFail = caughtFailures + missedFailures;
  const humanPass = correctPasses + falseAlarms;
  const judgeFail = caughtFailures + falseAlarms;
  const judgePass = missedFailures + correctPasses;

  if (total === 0) {
    return {
      total,
      confusion,
      accuracy: null,
      sensitivity: null,
      specificity: null,
      kappa: null,
    };
  }
  const observed = (caughtFailures + correctPasses) / total;
  // Agreement expected by chance, from how often each side says pass or fail.
  const expected = (judgeFail * humanFail + judgePass * humanPass) / total ** 2;

  return {
    total,
    confusion,
    accuracy: observed,
    sensitivity: humanFail === 0 ? null : caughtFailures / humanFail,
    specificity: humanPass === 0 ? null : correctPasses / humanPass,
    kappa: expected === 1 ? null : (observed - expected) / (1 - expected),
  };
}

/** Read one judge score at a threshold. A missing score means the call was inconclusive. */
export function callAt(
  score: number | undefined,
  threshold: number,
): JudgeCall {
  if (score === undefined) {
    return "inconclusive";
  }
  return score >= threshold ? "pass" : "fail";
}

/**
 * Self-consistency: among cases with at least two answers, the share whose
 * answer was not the same every time. Inconclusive calls are left out (the
 * inconclusive rate counts them), so "pass, inconclusive, pass" is not a flip.
 * Null when no case has two answers to compare.
 */
export function flipRate(callsPerCase: ReadonlyArray<readonly JudgeCall[]>): {
  rate: number | null;
  /** Cases whose answers differed. */
  flipped: number;
  /** Cases with at least two answers, i.e. the cases that could flip. */
  measured: number;
} {
  const answered = callsPerCase
    .map((calls) => calls.filter((call) => call !== "inconclusive"))
    .filter((answers) => answers.length >= 2);
  const flipped = answered.filter(
    (answers) => new Set(answers).size > 1,
  ).length;
  return {
    rate: answered.length === 0 ? null : flipped / answered.length,
    flipped,
    measured: answered.length,
  };
}

/**
 * The threshold (in steps of 0.05) that gives the best kappa on this set,
 * counting answered calls only. Ties go to the threshold closest to the
 * current one, so the advice only changes when there is a real gain. Tuned
 * on the same cases it is scored on, so it flatters small sets; treat it as a hint.
 */
export function recommendThreshold(
  cases: ReadonlyArray<{
    human: HumanLabel;
    scores: ReadonlyArray<number | undefined>;
  }>,
  current: number,
): { threshold: number; kappa: number } | null {
  let best: { threshold: number; kappa: number } | null = null;
  for (let step = 1; step <= 19; step++) {
    const threshold = step / 20;
    const { kappa } = agreement(
      cases.flatMap(({ human, scores }) =>
        scores
          .filter((score): score is number => score !== undefined)
          .map(
            (score) =>
              ({
                human,
                verdict: score >= threshold ? "pass" : "fail",
              }) as const,
          ),
      ),
    );
    if (kappa === null) {
      continue;
    }
    const better =
      best === null ||
      kappa > best.kappa + 1e-9 ||
      (Math.abs(kappa - best.kappa) <= 1e-9 &&
        Math.abs(threshold - current) < Math.abs(best.threshold - current));
    if (better) {
      best = { threshold, kappa };
    }
  }
  return best;
}
