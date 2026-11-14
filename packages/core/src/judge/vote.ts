/** What one judge call said, read at the threshold. */
export type Vote = "pass" | "fail" | "inconclusive";

/**
 * The rule behind `samples: N`, in one place so the matchers and the
 * calibration projection can never disagree about it.
 *
 * A verdict needs a majority of ALL the samples. An inconclusive sample
 * counts against both sides, so "pass, inconclusive, inconclusive" is
 * inconclusive (never a silent pass), and so is a tie.
 */
export function decideVote(votes: readonly Vote[]): Vote {
  const count = (vote: Vote) => votes.filter((v) => v === vote).length;
  const needed = Math.floor(votes.length / 2) + 1;
  if (count("pass") >= needed) {
    return "pass";
  }
  if (count("fail") >= needed) {
    return "fail";
  }
  return "inconclusive";
}

/** True when the votes are not all the same, which is what the flakiness warning reports. */
export function votesDisagree(votes: readonly Vote[]): boolean {
  return new Set(votes).size > 1;
}
