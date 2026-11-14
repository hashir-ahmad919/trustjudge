import { FakeProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "@trustjudge/vitest";
import { expect } from "vitest";

/**
 * The judge for these tests.
 *
 * This example uses a FakeProvider so it runs offline and for free. The fake
 * always agrees, so it shows the wiring rather than real judging. The
 * deterministic prechecks (empty output, invented facts, script, length)
 * still run for real, as the last test in enhance.test.ts shows.
 *
 * Real providers (Anthropic, OpenAI, Ollama) arrive in a later milestone;
 * swap one in here. Remember that matcher inputs are sent to the provider:
 * use test fixtures, not real user data, and prefer Ollama (local) for
 * anything sensitive.
 */
const judge = new FakeProvider({
  score: 1,
  reasoning: "Example judge: always agrees.",
});

expect.extend(createTrustjudgeMatchers({ provider: judge }));
