import { createHash } from "node:crypto";
import { TrustjudgeUsageError } from "../errors";
import type { JudgeProvider } from "../judge/provider";
import { runJudge, type JudgeOutcome } from "../judge/run";
import { settingsEntries, type ModelSettings } from "../judge/settings";
import { DEFAULT_JUDGE_OPTIONS } from "../options";
import {
  CALIBRATED_MATCHERS,
  calibrationKey,
  type CalibratedMatcher,
  type GoldenCase,
  type HumanLabel,
} from "./golden";
import { judgeHash } from "./hash";
import {
  projectionSizes,
  projectSamples,
  type SamplesProjection,
} from "./projection";
import {
  combineOrders,
  orderBias,
  type OrderBias,
  type OrderResult,
} from "./pairwise";
import { matcherSpec } from "./registry";
import { decideVerdict, type CalibrationVerdict } from "./rules";
import {
  agreement,
  callAt,
  flipRate,
  recommendThreshold,
  type Agreement,
  type Answer,
  type JudgeCall,
} from "./stats";

export interface CalibrateOptions {
  /** The judge being calibrated. */
  provider: JudgeProvider;
  /** Judge calls per case, to measure consistency. Defaults to 3. */
  runs?: number;
  /** Score needed to pass. Defaults to the matchers' default (0.7). */
  threshold?: number;
  /** Per judge call. Defaults to the matchers' default (30 s). */
  timeoutMs?: number;
  /** Judge calls in flight at once. Defaults to 4. */
  concurrency?: number;
  /** Called after each judge call. */
  onProgress?: (done: number, total: number) => void;
  /** For tests. */
  now?: () => Date;
}

/** One judge call on one case. */
export interface JudgeRun {
  score?: number;
  reasoning?: string;
  /** Why the call was inconclusive, if it was. */
  inconclusive?: string;
  durationMs: number;
  /**
   * For toBeImprovementOf: what the judge said in each reading order. The run's
   * score is then the weaker of the two, and it is inconclusive if they disagree.
   */
  orders?: { forward: OrderResult; swapped: OrderResult };
}

export interface CaseResult {
  id: string;
  human: HumanLabel;
  note?: string;
  tags?: string[];
  source: GoldenCase["source"];
  /** The golden texts that were judged, so a report can show them. */
  output?: string;
  original?: string;
  tone?: string;
  rubric?: string;
  context?: string;
  /** What the matcher's deterministic precheck said, before any judge call. */
  precheck: { failed: boolean; reason?: string; findings?: string[] };
  /** Every judge call, in order. The judge runs on every case, precheck or not. */
  runs: JudgeRun[];
  /** The judge's call per run, at the threshold. */
  judgeCalls: JudgeCall[];
  /** What a test would have seen per run: a precheck failure, or else the judge's call. */
  endToEndCalls: JudgeCall[];
}

export interface MatcherCalibration {
  matcher: CalibratedMatcher;
  /** What this calibration is stored under: the matcher, or "toSatisfyRubric:<rubricId>". */
  key: string;
  /** For toSatisfyRubric: the rule's id and exact text. */
  rubricId?: string;
  rubric?: string;
  /** For toMatchLocale: the locale, e.g. "en-GB". */
  locale?: string;
  /** judgeHash of provider, model, matcher and prompt version. */
  hash: string;
  calibratedAt: string;
  judge: {
    provider: string;
    model: string;
    promptId: string;
    promptVersion: string;
    /** Provider settings such as effort. Absent means the model defaults. */
    modelSettings?: ModelSettings;
  };
  settings: { runs: number; threshold: number; timeoutMs: number };
  golden: { cases: number; pass: number; fail: number; sha256: string };
  verdict: CalibrationVerdict;
  verdictReasons: string[];
  /**
   * The judge alone, on every case. This is what the verdict is based on.
   * Accuracy, sensitivity, specificity, kappa, flip rate and the recommended
   * threshold count answered calls only; inconclusive calls are reported
   * solely through inconclusiveRate.
   */
  judgeStats: Agreement & {
    /** Every judge call made, answered or not. */
    judgeCalls: number;
    /** Calls that produced a usable score. `total` in the agreement figures equals this. */
    answeredCalls: number;
    flipRate: number | null;
    flippedCases: number;
    /** Cases with at least two answers, which are the ones the flip rate looks at. */
    flipMeasuredCases: number;
    inconclusiveRate: number;
    recommendedThreshold: { threshold: number; kappa: number } | null;
  };
  /** Precheck plus judge: what your tests actually see. Reported, not used for the verdict. */
  endToEnd: Agreement & {
    precheckCatches: number;
    /** Ids of human-pass cases that the precheck failed. */
    precheckFalseAlarms: string[];
    /** Ids of cases with only soft precheck hits, which were left to the judge. */
    softHits: string[];
  };
  /** For toBeImprovementOf: how often swapping the reading order changed the verdict. */
  orderBias?: OrderBias;
  /**
   * What `samples: N` would have scored, from the same judge calls (no extra
   * cost). Informational: the verdict above stays based on single calls.
   */
  samplesProjection?: SamplesProjection[];
  cases: CaseResult[];
}

/** One judge call: a case, a run, and which reading order (a pairwise case asks both). */
interface Job {
  golden: GoldenCase;
  caseIndex: number;
  run: number;
  order: "single" | "forward" | "swapped";
}

/**
 * How many judge calls `calibrate` will make: `runs` per case, and twice that
 * for a pairwise case (toBeImprovementOf), which asks in both reading orders.
 */
export function countJudgeCalls(
  cases: readonly GoldenCase[],
  runs: number,
): number {
  return cases.reduce(
    (sum, g) => sum + runs * (matcherSpec(g.matcher).requests ? 2 : 1),
    0,
  );
}

// Stands in for the judge while we ask the matcher only for its precheck verdict.
const PRECHECK_ONLY: JudgeProvider = {
  name: "precheck-only",
  model: "none",
  complete: () => Promise.reject(new Error("precheck only")),
};

/**
 * Calibrate the judge against human-labelled golden cases, one result per
 * matcher present in `cases`.
 */
export async function calibrate(
  cases: readonly GoldenCase[],
  options: CalibrateOptions,
): Promise<MatcherCalibration[]> {
  const settings = resolveSettings(options);
  const now = options.now ?? (() => new Date());
  const { provider } = options;

  // 1. Prechecks: the real matcher with a judge that is never reached. Free.
  const prechecks = await Promise.all(
    cases.map(async (golden) => {
      const verdict = await matcherSpec(golden.matcher).run(golden, {
        provider: PRECHECK_ONLY,
        // The stand-in judge is never calibrated; do not check (or warn about) it.
        calibration: false,
      });
      return verdict.stage === "precheck"
        ? {
            failed: true,
            reason: verdict.reason,
            ...(verdict.findings && { findings: verdict.findings }),
          }
        : {
            failed: false,
            // Soft hits only: the judge decides, but keep them for the report.
            ...(verdict.findings && { findings: verdict.findings }),
          };
    }),
  );

  // 2. The judge on every case, `runs` times. A pairwise case (toBeImprovementOf)
  //    makes two calls per run, one in each reading order.
  const runs: JudgeRun[][] = cases.map(() => []);
  const pairs = new Map<
    string,
    { forward?: JudgeOutcome; swapped?: JudgeOutcome }
  >();
  const jobs: Job[] = [];
  cases.forEach((golden, caseIndex) => {
    const orders: Job["order"][] = matcherSpec(golden.matcher).requests
      ? ["forward", "swapped"]
      : ["single"];
    for (let run = 0; run < settings.runs; run++) {
      for (const order of orders) {
        jobs.push({ golden, caseIndex, run, order });
      }
    }
  });
  let done = 0;
  await forEachLimited(
    jobs,
    settings.concurrency,
    async ({ golden, caseIndex, run, order }) => {
      const spec = matcherSpec(golden.matcher);
      const request =
        order === "single"
          ? spec.request(golden)
          : spec.requests!(golden)[order];
      const outcome = await runJudge(provider, request, settings.timeoutMs);
      if (order === "single") {
        runs[caseIndex]![run] =
          outcome.kind === "scored"
            ? {
                score: outcome.score,
                reasoning: outcome.reasoning,
                durationMs: outcome.durationMs,
              }
            : { inconclusive: outcome.reason, durationMs: outcome.durationMs };
      } else {
        const key = `${caseIndex}:${run}`;
        pairs.set(key, { ...pairs.get(key), [order]: outcome });
      }
      done++;
      options.onProgress?.(done, jobs.length);
    },
  );
  for (const [key, outcomes] of pairs) {
    const [caseIndex, run] = key.split(":").map(Number) as [number, number];
    runs[caseIndex]![run] = combineOrders(
      outcomes.forward!,
      outcomes.swapped!,
      settings.threshold,
    );
  }

  // 3. Statistics, one block per calibration key: each matcher, and each
  //    rubric id (two rubrics are two different judges).
  const order = Object.keys(CALIBRATED_MATCHERS);
  const keys = [...new Set(cases.map((golden) => calibrationKey(golden)))].sort(
    (a, b) =>
      order.indexOf(a.split(":")[0] ?? "") -
        order.indexOf(b.split(":")[0] ?? "") || a.localeCompare(b),
  );
  const calibratedAt = now().toISOString();

  return keys.map((key) => {
    const members = cases.filter((golden) => calibrationKey(golden) === key);
    const results: CaseResult[] = [];
    cases.forEach((golden, index) => {
      if (calibrationKey(golden) !== key) {
        return;
      }
      const precheck = prechecks[index]!;
      const caseRuns = runs[index]!;
      const judgeCalls = caseRuns.map((r) =>
        callAt(r.score, settings.threshold),
      );
      results.push({
        id: golden.id,
        human: golden.human,
        ...(golden.note !== undefined && { note: golden.note }),
        ...(golden.tags !== undefined && { tags: golden.tags }),
        source: golden.source,
        output: golden.output,
        ...(golden.original !== undefined && { original: golden.original }),
        ...(golden.tone !== undefined && { tone: golden.tone }),
        ...(golden.rubric !== undefined && { rubric: golden.rubric }),
        ...(golden.context !== undefined && { context: golden.context }),
        precheck,
        runs: caseRuns,
        judgeCalls,
        endToEndCalls: judgeCalls.map((call) =>
          precheck.failed ? "fail" : call,
        ),
      });
    });
    return summarise(key, members, results, provider, settings, calibratedAt);
  });
}

function summarise(
  key: string,
  members: readonly GoldenCase[],
  results: CaseResult[],
  provider: JudgeProvider,
  settings: Settings,
  calibratedAt: string,
): MatcherCalibration {
  const matcher = members[0]!.matcher;
  const { rubricId, rubric, locale } = members[0]!;
  const { prompt } = matcherSpec(matcher);
  const pass = results.filter((r) => r.human === "pass").length;
  const fail = results.length - pass;

  // Judge stats: answered calls only. An inconclusive call is not an answer,
  // so it neither helps nor hurts agreement; the inconclusive rate covers it.
  const judgeCallCount = results.reduce(
    (sum, r) => sum + r.judgeCalls.length,
    0,
  );
  const answered = results.flatMap((r) =>
    r.judgeCalls
      .filter((call): call is Answer => call !== "inconclusive")
      .map((verdict) => ({ human: r.human, verdict })),
  );
  const inconclusiveRate =
    judgeCallCount === 0
      ? 0
      : (judgeCallCount - answered.length) / judgeCallCount;
  const flips = flipRate(results.map((r) => r.judgeCalls));
  const judgeAgreement = agreement(answered);

  const pairwise = matcherSpec(matcher).requests !== undefined;
  // `samples: N` for a pairwise matcher means N per reading order, which the
  // combined per-run verdicts cannot show, so it is not projected.
  const projections = (pairwise ? [] : projectionSizes(settings.runs)).flatMap(
    (n) => {
      const projection = projectSamples(
        results.map((r) => ({
          human: r.human,
          votes: r.judgeCalls,
          precheckFailed: r.precheck.failed,
        })),
        n,
      );
      return projection ? [projection] : [];
    },
  );

  // For a pairwise matcher, say in plain words when order disagreement is behind the verdict.
  const bias = pairwise
    ? orderBias(
        results.flatMap((r) => r.runs),
        settings.threshold,
      )
    : undefined;

  const { verdict, reasons } = decideVerdict({
    cases: results.length,
    humanPass: pass,
    humanFail: fail,
    runs: settings.runs,
    kappa: judgeAgreement.kappa,
    flipRate: flips.rate,
    inconclusiveRate,
  });

  // End to end: exactly what a test sees, so an inconclusive call is a fail.
  const endToEnd = agreement(
    results.flatMap((r) =>
      r.endToEndCalls.map((call) => ({
        human: r.human,
        verdict: call === "inconclusive" ? ("fail" as const) : call,
      })),
    ),
  );

  return {
    matcher,
    key,
    ...(rubricId !== undefined && { rubricId }),
    ...(locale !== undefined && { locale }),
    ...(rubric !== undefined && { rubric }),
    hash: judgeHash({
      provider: provider.name,
      model: provider.model,
      matcher,
      promptId: prompt.id,
      promptVersion: prompt.version,
      rubricId,
      rubric,
      locale,
      modelSettings: provider.modelSettings,
    }),
    calibratedAt,
    judge: {
      provider: provider.name,
      model: provider.model,
      promptId: prompt.id,
      promptVersion: prompt.version,
      ...(settingsEntries(provider.modelSettings).length > 0 && {
        modelSettings: provider.modelSettings,
      }),
    },
    settings: {
      runs: settings.runs,
      threshold: settings.threshold,
      timeoutMs: settings.timeoutMs,
    },
    golden: {
      cases: results.length,
      pass,
      fail,
      sha256: goldenFingerprint(members),
    },
    verdict,
    verdictReasons:
      bias && bias.changed > 0 && verdict !== "TRUSTED"
        ? [...reasons, orderDisagreementReason(bias)]
        : reasons,
    judgeStats: {
      ...judgeAgreement,
      judgeCalls: judgeCallCount,
      answeredCalls: answered.length,
      flipRate: flips.rate,
      flippedCases: flips.flipped,
      flipMeasuredCases: flips.measured,
      inconclusiveRate,
      recommendedThreshold: recommendThreshold(
        results.map((r) => ({
          human: r.human,
          scores: r.runs.map((run) => run.score),
        })),
        settings.threshold,
      ),
    },
    endToEnd: {
      ...endToEnd,
      precheckCatches: results.filter(
        (r) => r.human === "fail" && r.precheck.failed,
      ).length,
      precheckFalseAlarms: results
        .filter((r) => r.human === "pass" && r.precheck.failed)
        .map((r) => r.id),
      softHits: results
        .filter(
          (r) => !r.precheck.failed && (r.precheck.findings?.length ?? 0) > 0,
        )
        .map((r) => r.id),
    },
    ...(bias && { orderBias: bias }),
    ...(projections.length > 0 && { samplesProjection: projections }),
    cases: results,
  };
}

/** The plain-words explanation shown with a verdict when order disagreement is part of it. */
function orderDisagreementReason(bias: OrderBias): string {
  return `Order disagreement is behind this: in ${bias.changed} of ${bias.pairs} paired runs the judge gave a different verdict depending on which text it read first (it favoured the text read first ${bias.favouredFirst} times and the text read second ${bias.favouredSecond} times). It is going by position, not by content.`;
}

interface Settings {
  runs: number;
  threshold: number;
  timeoutMs: number;
  concurrency: number;
}

function resolveSettings(options: CalibrateOptions): Settings {
  const {
    runs = 3,
    threshold = DEFAULT_JUDGE_OPTIONS.threshold,
    timeoutMs = DEFAULT_JUDGE_OPTIONS.timeoutMs,
    concurrency = 4,
  } = options;
  if (!options.provider || typeof options.provider.complete !== "function") {
    throw new TrustjudgeUsageError("calibrate: pass { provider }");
  }
  if (!Number.isInteger(runs) || runs < 1) {
    throw new TrustjudgeUsageError(
      `calibrate: runs must be a whole number of at least 1, got ${runs}`,
    );
  }
  if (!(threshold >= 0 && threshold <= 1)) {
    throw new TrustjudgeUsageError(
      `calibrate: threshold must be from 0 to 1, got ${threshold}`,
    );
  }
  if (!(timeoutMs > 0)) {
    throw new TrustjudgeUsageError(
      `calibrate: timeoutMs must be positive, got ${timeoutMs}`,
    );
  }
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new TrustjudgeUsageError(
      `calibrate: concurrency must be a whole number of at least 1, got ${concurrency}`,
    );
  }
  return { runs, threshold, timeoutMs, concurrency };
}

/** Informational: lets a report show which version of the golden set was used. */
function goldenFingerprint(cases: readonly GoldenCase[]): string {
  const content = cases.map((g) => [
    g.id,
    g.matcher,
    g.output,
    g[CALIBRATED_MATCHERS[g.matcher]] ?? "",
    g.human,
  ]);
  return `sha256:${createHash("sha256").update(JSON.stringify(content)).digest("hex")}`;
}

/** Run `fn` over `items` with at most `limit` running at once. */
async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
}
