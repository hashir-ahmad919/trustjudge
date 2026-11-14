import { TrustjudgeUsageError } from "../errors";
import { localePrompt } from "../judge/prompts/locale";
import { resolveJudgeOptions, type JudgeOptions } from "../options";
import {
  describeLocaleHit,
  findLocaleMarkers,
  LOCALES_WITH_MARKERS,
  normalizeLocale,
} from "../prechecks/locale";
import { checkNotEmpty } from "../prechecks/notEmpty";
import type { Verdict } from "../verdict";
import { requireString } from "./args";
import { askJudge, precheckFailure } from "./judged";

const MATCHER = "toMatchLocale";

export interface LocaleOptions extends JudgeOptions {
  /**
   * Words or phrases the precheck must not flag, such as a brand name that
   * happens to be spelt the other way ("Color Me Mine"). They are matched
   * case-insensitively, and are not hidden from the judge.
   */
  allow?: string[];
}

/**
 * The output reads as the given locale, e.g. toMatchLocale(text, "en-GB").
 *
 * en-GB and en-US have a free precheck. A hard marker (such as "ZIP code" in
 * en-GB, or a date that can only be MM/DD) fails without a judge call. A soft
 * marker (such as "apartment", or a "$2M" amount in en-GB) is left to the
 * judge and listed in the verdict. Code and quoted text are never checked.
 * Any other locale is judged by the model alone, and the verdict says so.
 */
export async function toMatchLocale(
  output: string,
  locale: string,
  options?: LocaleOptions,
): Promise<Verdict> {
  requireString(MATCHER, "output", output);
  requireString(MATCHER, "locale", locale);
  const normal = normalizeLocale(locale);
  if (normal === undefined) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: locale must look like "en-GB" (a language, and optionally a region), got ${JSON.stringify(locale)}`,
    );
  }
  const allow = options?.allow ?? [];
  if (
    !Array.isArray(allow) ||
    !allow.every((item) => typeof item === "string")
  ) {
    throw new TrustjudgeUsageError(
      `${MATCHER}: allow must be an array of strings`,
    );
  }
  const opts = resolveJudgeOptions(MATCHER, options);
  const base = { matcher: MATCHER, output, locale: normal };

  const notEmpty = checkNotEmpty(output);
  if (!notEmpty.ok) {
    return precheckFailure(base, notEmpty.reason);
  }

  const { supported, hits } = findLocaleMarkers(output, normal, allow);
  const hard = hits.filter((hit) => hit.severity === "hard");
  const findings = hits.map(describeLocaleHit);
  if (hard.length > 0) {
    return precheckFailure(
      base,
      hard.length === 1
        ? `output has 1 marker that does not belong to ${normal}`
        : `output has ${hard.length} markers that do not belong to ${normal}`,
      findings,
    );
  }

  // Soft hits only (or none): the judge decides. They go on the verdict, not
  // into the prompt, so the judge is not nudged towards "fail".
  return askJudge(
    {
      ...base,
      ...(findings.length > 0 && { findings }),
      ...(!supported && {
        warnings: [
          `${MATCHER}: ${normal} has no free precheck (only ${LOCALES_WITH_MARKERS.join(" and ")} do), so it was judged by the model alone`,
        ],
      }),
    },
    localePrompt,
    { locale: normal, output },
    opts,
    { locale: normal },
  );
}
