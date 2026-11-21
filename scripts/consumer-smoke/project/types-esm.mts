// Type-checked only, never run: what a TypeScript user writes in an ES module.
// Each @ts-expect-error must stay an error, or tsc fails ("unused directive").

import { expect as baseExpect } from "@playwright/test";
import {
  AnthropicProvider,
  FakeProvider,
  OllamaProvider,
  OpenAIProvider,
  formatVerdict,
  toNotInventFactsFrom,
  toPreserveMeaningOf,
  type JudgeOptions,
  type JudgeProvider,
  type Verdict,
  type VerdictStatus,
} from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/playwright";
import {
  createTrustjudgeMatchers as createVitestMatchers,
  type TrustjudgeMatchers,
} from "@trustjudge/vitest";

const provider: JudgeProvider = new FakeProvider({
  score: 0.9,
  reasoning: "ok",
});
const providers: JudgeProvider[] = [
  new AnthropicProvider({ model: "claude-haiku-5-5" }),
  new OpenAIProvider({ model: "some-model" }),
  new OllamaProvider({ model: "some-local-model" }),
];

export async function coreTypes(): Promise<string> {
  const options: JudgeOptions = { provider: providers[0], threshold: 0.8 };
  const verdict: Verdict = await toPreserveMeaningOf(
    "rewrite",
    "original",
    options,
  );
  const status: VerdictStatus = verdict.status;
  await toNotInventFactsFrom("rewrite", "original", {
    provider,
    allow: ["Friday"],
  });

  // @ts-expect-error the original text is required
  await toPreserveMeaningOf("rewrite");
  // @ts-expect-error threshold is a number
  await toPreserveMeaningOf("rewrite", "original", { threshold: "high" });

  return `${status} ${formatVerdict(verdict)}`;
}

export async function playwrightTypes(): Promise<void> {
  const expect = baseExpect.extend(createTrustjudgeMatchers({ provider }));

  await expect("rewrite").toPreserveMeaningOf("original");
  await expect("rewrite").toBeWithinLengthOf("original", { maxRatio: 3 });
  await expect("rewrite").toBeImprovementOf("original", "is polite");

  // @ts-expect-error toBeWithinLengthOf needs its length options
  await expect("rewrite").toBeWithinLengthOf("original");
  // @ts-expect-error there is no such matcher
  await expect("rewrite").toBeFaithfulTo("original");
}

export function vitestAdapterTypes(): (keyof TrustjudgeMatchers)[] {
  const matchers = createVitestMatchers({ provider });
  return Object.keys(matchers) as (keyof typeof matchers)[];
}
