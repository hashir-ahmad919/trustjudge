import { createHash } from "node:crypto";
import { settingsEntries, type ModelSettings } from "../judge/settings";

/**
 * Design rule 5: a fingerprint of everything that defines a judge for one
 * matcher. Recorded with every calibration, so a later run can tell when the
 * judge has changed (new model, new prompt version, new model settings such
 * as effort) and the calibration is stale.
 */
export function judgeHash(parts: {
  provider: string;
  model: string;
  matcher: string;
  promptId: string;
  promptVersion: string;
  /** For a rubric: its id and exact text, so changing the rule makes the calibration stale. */
  rubricId?: string | undefined;
  rubric?: string | undefined;
  /** For toMatchLocale: the locale, so each locale is its own judge. */
  locale?: string | undefined;
  /** Provider settings that change answers, e.g. { effort: "high" }. */
  modelSettings?: ModelSettings | undefined;
}): string {
  const settings = settingsEntries(parts.modelSettings);
  const canonical = JSON.stringify([
    parts.provider,
    parts.model,
    parts.matcher,
    parts.promptId,
    parts.promptVersion,
    // Added only for rubrics, so hashes of every other matcher stay as they were.
    ...(parts.rubricId === undefined
      ? []
      : [parts.rubricId, parts.rubric ?? ""]),
    // And only for locales: each locale is a different judge.
    ...(parts.locale === undefined ? [] : ["locale", parts.locale]),
    // And only when model settings are set, so a judge on the model defaults
    // (every calibration made before settings existed) keeps its hash.
    ...(settings.length === 0 ? [] : ["model-settings", settings]),
  ]);
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}
