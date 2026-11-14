import type { PrecheckResult } from "./result";

/**
 * An empty or whitespace-only output is never a valid AI rewrite. Failing here
 * stops an AI feature that silently returns nothing from looking green, and
 * saves a judge call.
 */
export function checkNotEmpty(output: string): PrecheckResult {
  if (output.trim() === "") {
    return {
      ok: false,
      reason:
        output === "" ? "output is empty" : "output contains only whitespace",
    };
  }
  return { ok: true };
}
