import type { PrecheckResult } from "./result";

/**
 * Writing systems we can tell apart deterministically. Han, Hiragana and
 * Katakana are grouped because Japanese mixes all three.
 */
const SCRIPTS: ReadonlyArray<[name: string, letters: RegExp]> = [
  ["Latin", /\p{Script=Latin}/gu],
  ["Cyrillic", /\p{Script=Cyrillic}/gu],
  ["Greek", /\p{Script=Greek}/gu],
  ["Arabic", /\p{Script=Arabic}/gu],
  ["Hebrew", /\p{Script=Hebrew}/gu],
  ["Devanagari", /\p{Script=Devanagari}/gu],
  ["Bengali", /\p{Script=Bengali}/gu],
  ["Tamil", /\p{Script=Tamil}/gu],
  ["Telugu", /\p{Script=Telugu}/gu],
  ["Gujarati", /\p{Script=Gujarati}/gu],
  ["Gurmukhi", /\p{Script=Gurmukhi}/gu],
  ["Kannada", /\p{Script=Kannada}/gu],
  ["Malayalam", /\p{Script=Malayalam}/gu],
  ["Sinhala", /\p{Script=Sinhala}/gu],
  ["Thai", /\p{Script=Thai}/gu],
  ["Lao", /\p{Script=Lao}/gu],
  ["Khmer", /\p{Script=Khmer}/gu],
  ["Myanmar", /\p{Script=Myanmar}/gu],
  ["Georgian", /\p{Script=Georgian}/gu],
  ["Armenian", /\p{Script=Armenian}/gu],
  ["Ethiopic", /\p{Script=Ethiopic}/gu],
  ["Hangul", /\p{Script=Hangul}/gu],
  ["Han/Kana", /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu],
];

/** Below this many letters we cannot tell, so the precheck stays out of the way. */
const MIN_LETTERS = 3;

/** The writing system most of the text's letters belong to, if it can tell. */
export function dominantScript(text: string): string | undefined {
  let best: string | undefined;
  let bestCount = 0;
  let total = 0;
  for (const [name, letters] of SCRIPTS) {
    const count = text.match(letters)?.length ?? 0;
    total += count;
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return total >= MIN_LETTERS ? best : undefined;
}

/**
 * Fails when the output is mostly written in a different script from the
 * original (e.g. a Russian original rewritten in Latin letters). Passing this
 * check does not prove the language is the same: French and English share a
 * script. The judge covers that case.
 */
export function checkSameScript(
  output: string,
  original: string,
): PrecheckResult {
  const outputScript = dominantScript(output);
  const originalScript = dominantScript(original);
  if (
    outputScript === undefined ||
    originalScript === undefined ||
    outputScript === originalScript
  ) {
    return { ok: true };
  }
  return {
    ok: false,
    reason: `output is mostly ${outputScript} script, but the original is mostly ${originalScript} script`,
  };
}
