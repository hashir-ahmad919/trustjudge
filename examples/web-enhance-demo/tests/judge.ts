import { expect as baseExpect } from "@playwright/test";
import {
  AnthropicProvider,
  FakeProvider,
  type JudgeProvider,
} from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/playwright";

/**
 * The judge for the quality specs.
 *
 * By default a FakeProvider that always agrees, so the demo runs offline and
 * for free. That means the judged checks (toPreserveMeaningOf, toMatchTone)
 * only show the wiring here. The deterministic prechecks (invented facts,
 * length) are real, and so is everything in ui.spec.ts.
 *
 * To judge for real, set TRUSTJUDGE_DEMO_PROVIDER=anthropic and
 * ANTHROPIC_API_KEY. Matcher inputs are then sent to Anthropic: these are
 * fixtures, but never point this at real user data.
 */
function makeJudge(): JudgeProvider {
  if (process.env.TRUSTJUDGE_DEMO_PROVIDER === "anthropic") {
    return new AnthropicProvider();
  }
  return new FakeProvider({
    score: 1,
    reasoning: "Example judge: always agrees.",
  });
}

export const expect = baseExpect.extend(
  createTrustjudgeMatchers({ provider: makeJudge() }),
);
