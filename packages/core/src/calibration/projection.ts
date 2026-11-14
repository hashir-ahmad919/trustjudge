import { decideVote, votesDisagree, type Vote } from "../judge/vote";
import type { HumanLabel } from "./golden";
import { agreement, type Agreement, type Answer } from "./stats";

/**
 * "What `samples: N` would have scored". Calibration already makes several
 * judge calls per case. Grouping those calls N at a time and applying the
 * real voting rule (decideVote, the one the matchers use) shows how
 * `samples: N` would have done, at no extra cost. Informational only: the
 * calibration verdict stays based on single calls.
 */
export interface SamplesProjection {
  /** The samples value being projected. */
  n: number;
  /** Cases projected. */
  cases: number;
  /** Voted verdicts compared (cases x groups of N runs). */
  groups: number;
  /** Agreement with the human labels, on voted verdicts that were not inconclusive. */
  judge: Agreement;
  /** What a test would see: precheck failures and inconclusive votes both fail. */
  endToEnd: Agreement;
  /** Share of voted verdicts with no majority. */
  inconclusiveRate: number;
  /** Cases where the samples disagreed in at least one group (these would carry a flakiness warning). */
  disagreedCases: number;
  /**
   * Whether the stability of the voted verdict itself can be measured. It
   * needs two independent groups of N runs, so at least 2 x N runs.
   */
  stabilityMeasurable: boolean;
}

/** Group sizes worth projecting: 3 always, and 5 only when there are at least 5 runs. */
export function projectionSizes(runs: number): number[] {
  return [3, 5].filter((n) => n === 3 || runs >= 5).filter((n) => n <= runs);
}

const MAX_GROUPS_PER_CASE = 500;

/** Every way to pick `n` of `runs` runs, in order, capped so many runs stay cheap. */
export function runGroups(runs: number, n: number): number[][] {
  const groups: number[][] = [];
  const pick = (start: number, chosen: number[]): void => {
    if (groups.length >= MAX_GROUPS_PER_CASE) {
      return;
    }
    if (chosen.length === n) {
      groups.push([...chosen]);
      return;
    }
    for (let i = start; i <= runs - (n - chosen.length); i++) {
      chosen.push(i);
      pick(i + 1, chosen);
      chosen.pop();
    }
  };
  pick(0, []);
  return groups;
}

export interface ProjectionCase {
  human: HumanLabel;
  /** The single-call verdicts, one per run, at the calibration threshold. */
  votes: readonly Vote[];
  /** True when the matcher's free precheck already fails this case. */
  precheckFailed: boolean;
}

/** Project `samples: n` over the cases. Returns undefined when there are fewer than n runs. */
export function projectSamples(
  cases: readonly ProjectionCase[],
  n: number,
): SamplesProjection | undefined {
  const runs = cases[0]?.votes.length ?? 0;
  if (runs < n || cases.length === 0) {
    return undefined;
  }
  const groups = runGroups(runs, n);

  const judgePairs: Array<{ human: HumanLabel; verdict: Answer }> = [];
  const endToEndPairs: Array<{ human: HumanLabel; verdict: Answer }> = [];
  let inconclusive = 0;
  let total = 0;
  let disagreedCases = 0;

  for (const c of cases) {
    let disagreed = false;
    for (const group of groups) {
      const votes = group.map((i) => c.votes[i] ?? "inconclusive");
      const verdict = decideVote(votes);
      total++;
      disagreed ||= votesDisagree(votes);
      if (verdict === "inconclusive") {
        inconclusive++;
      } else {
        judgePairs.push({ human: c.human, verdict });
      }
      endToEndPairs.push({
        human: c.human,
        verdict:
          c.precheckFailed || verdict === "inconclusive" ? "fail" : verdict,
      });
    }
    if (disagreed) {
      disagreedCases++;
    }
  }

  return {
    n,
    cases: cases.length,
    groups: total,
    judge: agreement(judgePairs),
    endToEnd: agreement(endToEndPairs),
    inconclusiveRate: total === 0 ? 0 : inconclusive / total,
    disagreedCases,
    stabilityMeasurable: runs >= 2 * n,
  };
}
