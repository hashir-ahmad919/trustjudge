// Type-checked only, never run: the same imports from a CommonJS module, so
// TypeScript resolves the packages through their "require" types (.d.cts).

import { expect as baseExpect } from "@playwright/test";
import {
  FakeProvider,
  toPreserveMeaningOf,
  type JudgeProvider,
  type Verdict,
} from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/playwright";
import { createTrustjudgeMatchers as createVitestMatchers } from "@trustjudge/vitest";

const provider: JudgeProvider = new FakeProvider({
  score: 0.9,
  reasoning: "ok",
});

export async function cjsTypes(): Promise<number> {
  const verdict: Verdict = await toPreserveMeaningOf("rewrite", "original", {
    provider,
  });

  const expect = baseExpect.extend(createTrustjudgeMatchers({ provider }));
  await expect("rewrite").toNotInventFactsFrom("original");
  // @ts-expect-error toBeWithinLengthOf needs its length options
  await expect("rewrite").toBeWithinLengthOf("original");

  return (
    Object.keys(createVitestMatchers({ provider })).length +
    (verdict.score ?? 0)
  );
}
