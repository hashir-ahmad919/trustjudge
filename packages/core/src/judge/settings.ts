/**
 * Model settings that change what a judge answers, such as reasoning effort.
 * A provider exposes them as `modelSettings`. They are part of the judge hash,
 * so a calibration made with one setting is stale under another.
 *
 * "No settings" means the model's own defaults. Setting a value, even one that
 * happens to equal the default, counts as a different judge: we cannot know a
 * provider's server-side defaults, so we do not guess them.
 */
export type ModelSettings = Readonly<Record<string, string | number | boolean>>;

/** The settings as [key, value] pairs sorted by key, so order never matters. */
export function settingsEntries(
  settings: ModelSettings | undefined,
): [string, string | number | boolean][] {
  return Object.entries(settings ?? {}).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
}

/** True when both describe the same settings (missing and empty are equal). */
export function sameModelSettings(
  a: ModelSettings | undefined,
  b: ModelSettings | undefined,
): boolean {
  return (
    JSON.stringify(settingsEntries(a)) === JSON.stringify(settingsEntries(b))
  );
}

/** "effort high", or "the model defaults" when there are none. */
export function describeModelSettings(
  settings: ModelSettings | undefined,
): string {
  const entries = settingsEntries(settings);
  return entries.length === 0
    ? "the model defaults"
    : entries.map(([key, value]) => `${key} ${String(value)}`).join(", ");
}

/** "anthropic / claude-haiku-5-5", plus "(effort high)" when settings are set. */
export function judgeLabel(judge: {
  provider: string;
  model: string;
  modelSettings?: ModelSettings | undefined;
}): string {
  const base = `${judge.provider} / ${judge.model}`;
  return settingsEntries(judge.modelSettings).length === 0
    ? base
    : `${base} (${describeModelSettings(judge.modelSettings)})`;
}
