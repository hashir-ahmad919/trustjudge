/**
 * The verdict a calibration gives a judge, and the documented cut-offs behind it.
 *
 * - INSUFFICIENT DATA: too little evidence to say anything. Never TRUSTED.
 * - DO NOT USE: the judge disagrees with humans, contradicts itself, or
 *   cannot answer too often.
 * - TRUSTED: strong agreement with humans, consistent, and reliably answers.
 * - USE WITH CARE: everything in between.
 *
 * Kappa and flip rate count answered calls only; inconclusive calls are
 * judged solely by the inconclusive rate, so a judge cannot look good by
 * failing to answer the hard cases.
 */
export type CalibrationVerdict =
  "TRUSTED" | "USE WITH CARE" | "DO NOT USE" | "INSUFFICIENT DATA";

export const CALIBRATION_RULES = {
  /** Fewer golden cases than this for a matcher: INSUFFICIENT DATA. */
  minCases: 30,
  /** Fewer runs per case than this: consistency cannot be measured, so INSUFFICIENT DATA. */
  minRuns: 2,
  trusted: {
    minKappa: 0.7,
    maxFlipRate: 0.05,
    maxInconclusiveRate: 0.05,
  },
  doNotUse: {
    /** Below "moderate" agreement on the usual kappa scale. */
    kappaBelow: 0.4,
    flipRateAbove: 0.2,
    inconclusiveRateAbove: 0.2,
  },
} as const;

export interface VerdictInput {
  cases: number;
  humanPass: number;
  humanFail: number;
  runs: number;
  /** From answered calls only. Null when it cannot be computed. */
  kappa: number | null;
  /** From answered calls only. Null when no case has two answers. */
  flipRate: number | null;
  inconclusiveRate: number;
}

/** Apply CALIBRATION_RULES. Every verdict comes with the reasons that decided it. */
export function decideVerdict(input: VerdictInput): {
  verdict: CalibrationVerdict;
  reasons: string[];
} {
  const rules = CALIBRATION_RULES;

  // 1. Not enough golden data: no verdict, whatever the numbers say.
  const missing: string[] = [];
  if (input.cases < rules.minCases) {
    missing.push(
      `${input.cases} case${input.cases === 1 ? "" : "s"}; at least ${rules.minCases} are needed for a verdict`,
    );
  }
  if (input.humanFail === 0) {
    missing.push(
      "no human-fail cases, so the judge's ability to catch failures cannot be measured",
    );
  }
  if (input.humanPass === 0) {
    missing.push("no human-pass cases, so false alarms cannot be measured");
  }
  if (input.runs < rules.minRuns) {
    missing.push(
      `${input.runs} run per case; at least ${rules.minRuns} are needed to measure consistency`,
    );
  }
  if (missing.length > 0) {
    return { verdict: "INSUFFICIENT DATA", reasons: missing };
  }

  const { kappa, flipRate, inconclusiveRate } = input;
  const kappaText = kappa === null ? "" : `kappa ${kappa.toFixed(2)}`;
  const flipText = flipRate === null ? "" : `flip rate ${percent(flipRate)}`;
  const inconclusiveText = `inconclusive rate ${percent(inconclusiveRate)}`;

  // 2. Clear bad signs. Checked before missing measures, so a judge that
  //    almost never answers is DO NOT USE, not merely "unmeasurable".
  const badSigns: string[] = [];
  if (kappa !== null && kappa < rules.doNotUse.kappaBelow) {
    badSigns.push(`${kappaText} is below ${rules.doNotUse.kappaBelow}`);
  }
  if (flipRate !== null && flipRate > rules.doNotUse.flipRateAbove) {
    badSigns.push(
      `${flipText} is above ${percent(rules.doNotUse.flipRateAbove)}`,
    );
  }
  if (inconclusiveRate > rules.doNotUse.inconclusiveRateAbove) {
    badSigns.push(
      `${inconclusiveText} is above ${percent(rules.doNotUse.inconclusiveRateAbove)}`,
    );
  }
  if (badSigns.length > 0) {
    return { verdict: "DO NOT USE", reasons: badSigns };
  }

  // 3. Measures that could not be computed from the answers given.
  if (kappa === null) {
    return {
      verdict: "INSUFFICIENT DATA",
      reasons: [
        "too few answered judge calls on both pass and fail cases to measure agreement",
      ],
    };
  }
  if (flipRate === null) {
    return {
      verdict: "INSUFFICIENT DATA",
      reasons: ["no case got two answers, so consistency cannot be measured"],
    };
  }

  // 4. TRUSTED, or short of it.
  const shortfalls: string[] = [];
  if (kappa < rules.trusted.minKappa) {
    shortfalls.push(
      `${kappaText} is below ${rules.trusted.minKappa} needed for TRUSTED`,
    );
  }
  if (flipRate > rules.trusted.maxFlipRate) {
    shortfalls.push(
      `${flipText} is above ${percent(rules.trusted.maxFlipRate)} allowed for TRUSTED`,
    );
  }
  if (inconclusiveRate > rules.trusted.maxInconclusiveRate) {
    shortfalls.push(
      `${inconclusiveText} is above ${percent(rules.trusted.maxInconclusiveRate)} allowed for TRUSTED`,
    );
  }
  if (shortfalls.length > 0) {
    return { verdict: "USE WITH CARE", reasons: shortfalls };
  }

  return {
    verdict: "TRUSTED",
    reasons: [
      `${kappaText} (at least ${rules.trusted.minKappa})`,
      `${flipText} (at most ${percent(rules.trusted.maxFlipRate)})`,
      `${inconclusiveText} (at most ${percent(rules.trusted.maxInconclusiveRate)})`,
    ],
  };
}

export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}
