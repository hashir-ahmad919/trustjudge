// Public API of @trustjudge/core. Framework-free: plain strings in, verdicts out.

// Matchers. Each takes the AI output first, then its own argument and options.
export {
  toSatisfyRubric,
  type RubricOptions,
} from "./matchers/toSatisfyRubric";
export {
  toPreserveMeaningOf,
  type MeaningOptions,
} from "./matchers/toPreserveMeaningOf";
export {
  toNotInventFactsFrom,
  type FactOptions,
} from "./matchers/toNotInventFactsFrom";
export { toKeepLanguageOf } from "./matchers/toKeepLanguageOf";
export { toMatchTone } from "./matchers/toMatchTone";
export { toMatchLocale, type LocaleOptions } from "./matchers/toMatchLocale";
export {
  toBeImprovementOf,
  type ImprovementOptions,
} from "./matchers/toBeImprovementOf";
export {
  toBeWithinLengthOf,
  type LengthOptions,
} from "./matchers/toBeWithinLengthOf";

// Deterministic prechecks with an option users can change.
export {
  DEFAULT_HEDGE_WORDS,
  type HedgeWordsOptions,
} from "./prechecks/hedges";

export type { JudgeProvider, JudgeRequest } from "./judge/provider";
export type { ModelSettings } from "./judge/settings";
export { FakeProvider, type FakeReply } from "./judge/providers/fake";
export {
  ANTHROPIC_EFFORTS,
  AnthropicProvider,
  type AnthropicEffort,
  type AnthropicProviderOptions,
} from "./judge/providers/anthropic";
export {
  OpenAIProvider,
  type OpenAIProviderOptions,
} from "./judge/providers/openai";
export {
  OllamaProvider,
  type OllamaProviderOptions,
} from "./judge/providers/ollama";

export {
  DEFAULT_CALIBRATION_FILE,
  DEFAULT_JUDGE_OPTIONS,
  type CalibrationCheckOptions,
  type JudgeOptions,
  type ResolvedJudgeOptions,
} from "./options";
export {
  resolveOutcome,
  type CalibrationNote,
  type JudgeDetails,
  type JudgeSample,
  type OnInconclusive,
  type Outcome,
  type Verdict,
  type VerdictStage,
  type VerdictStatus,
} from "./verdict";
export { formatVerdict } from "./format";

export {
  CALIBRATED_MATCHERS,
  GoldenSetError,
  loadGoldenSet,
  parseGoldenSet,
  type CalibratedMatcher,
  type GoldenCase,
  type HumanLabel,
} from "./calibration/golden";
export {
  calibrate,
  type CalibrateOptions,
  type CaseResult,
  type JudgeRun,
  type MatcherCalibration,
} from "./calibration/calibrate";
export {
  CALIBRATION_RULES,
  decideVerdict,
  type CalibrationVerdict,
} from "./calibration/rules";
export { judgeHash } from "./calibration/hash";
export { renderReport, type ReportOptions } from "./calibration/report";
export type {
  Agreement,
  Answer,
  Confusion,
  JudgeCall,
} from "./calibration/stats";
export {
  mergeCalibrations,
  readCalibrationFile,
  writeCalibrationFile,
  type CalibrationFile,
} from "./calibration/file";
export { TrustjudgeCalibrationError, TrustjudgeUsageError } from "./errors";
export { checkCalibration, type JudgeIdentity } from "./calibration/staleness";
export {
  assertNotNegated,
  mergeHedgeWords,
  withMatcherDefaults,
  type MatcherDefaults,
} from "./adapters";
