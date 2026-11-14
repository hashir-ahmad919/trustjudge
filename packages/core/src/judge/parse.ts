/**
 * The reply every trustjudge prompt asks for, as a JSON Schema. Providers that
 * support structured output send it, so the API itself enforces the shape.
 * The 0 to 1 range for `score` is checked by parseJudgeResponse, because
 * structured-output schemas do not support numeric limits.
 */
export const JUDGE_REPLY_SCHEMA = {
  type: "object",
  properties: {
    reasoning: { type: "string" },
    score: { type: "number" },
  },
  required: ["reasoning", "score"],
  additionalProperties: false,
} as const;

export type ParsedJudgement =
  { ok: true; score: number; reasoning: string } | { ok: false; error: string };

// Matches a reply that is ENTIRELY one fenced code block, e.g. ```json\n{...}\n```.
const WHOLE_REPLY_FENCE = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/;

/**
 * Strictly parse a judge reply. The reply must be a single JSON object with a
 * numeric `score` from 0 to 1 and a non-empty string `reasoning`.
 *
 * The one leniency: a reply that is wholly wrapped in a ```json code fence is
 * unwrapped, because models do this often and it is unambiguous. We never
 * search for JSON inside surrounding prose, and we never coerce types
 * (a score of "0.9" as a string is rejected). Anything else is an error, which
 * the caller turns into an inconclusive verdict.
 */
export function parseJudgeResponse(raw: string): ParsedJudgement {
  let text = raw.trim();
  const fenced = WHOLE_REPLY_FENCE.exec(text);
  if (fenced) {
    text = (fenced[1] ?? "").trim();
  }

  if (text === "") {
    return { ok: false, error: "reply was empty" };
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "reply was not valid JSON" };
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "reply was JSON but not an object" };
  }

  const { score, reasoning } = value as Record<string, unknown>;

  if (typeof score !== "number" || !Number.isFinite(score)) {
    return { ok: false, error: '"score" must be a number' };
  }
  if (score < 0 || score > 1) {
    return {
      ok: false,
      error: `"score" must be between 0 and 1, got ${score}`,
    };
  }
  if (typeof reasoning !== "string" || reasoning.trim() === "") {
    return { ok: false, error: '"reasoning" must be a non-empty string' };
  }

  return { ok: true, score: roundScore(score), reasoning: reasoning.trim() };
}

/**
 * Scores are kept to 2 decimals everywhere. They are rounded where the reply
 * is read, so the stored score, the displayed score and the pass/fail
 * decision are the same number (a 0.695 must not show as "0.70" yet fail
 * against a threshold of 0.70). The raw reply is kept as it was.
 */
export function roundScore(score: number): number {
  return Math.round(score * 100) / 100;
}
