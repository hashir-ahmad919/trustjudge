import { describe, expect, it } from "vitest";
import { FakeProvider, type JudgeProvider } from "../src";
import { runJudge } from "../src/judge/run";

const request = { system: "system prompt", user: "user prompt" };

describe("runJudge", () => {
  it("returns the parsed score and reasoning", async () => {
    const provider = new FakeProvider({
      score: 0.75,
      reasoning: "Mostly there.",
    });
    const outcome = await runJudge(provider, request, 1000);
    expect(outcome).toMatchObject({
      kind: "scored",
      score: 0.75,
      reasoning: "Mostly there.",
    });
    expect(provider.calls).toEqual([request]);
  });

  it("is inconclusive when the reply is unparseable, and keeps the raw reply", async () => {
    const outcome = await runJudge(
      new FakeProvider("I think it is fine"),
      request,
      1000,
    );
    expect(outcome).toMatchObject({
      kind: "inconclusive",
      raw: "I think it is fine",
    });
    expect(outcome.kind === "inconclusive" && outcome.reason).toMatch(
      /could not be parsed/,
    );
  });

  it("is inconclusive when the provider throws", async () => {
    const outcome = await runJudge(
      new FakeProvider(new Error("429 rate limited")),
      request,
      1000,
    );
    expect(outcome).toMatchObject({
      kind: "inconclusive",
      reason: "judge call failed: 429 rate limited",
    });
  });

  it("is inconclusive when the provider throws synchronously", async () => {
    const provider: JudgeProvider = {
      name: "broken",
      model: "broken-1",
      complete() {
        throw new Error("boom");
      },
    };
    const outcome = await runJudge(provider, request, 1000);
    expect(outcome).toMatchObject({
      kind: "inconclusive",
      reason: "judge call failed: boom",
    });
  });

  it("is inconclusive on timeout, and aborts the provider's signal", async () => {
    let signal: AbortSignal | undefined;
    const provider: JudgeProvider = {
      name: "slow",
      model: "slow-1",
      complete(_request, options) {
        signal = options.signal;
        return new Promise<string>(() => {
          // never resolves
        });
      },
    };
    const outcome = await runJudge(provider, request, 20);
    expect(outcome).toMatchObject({
      kind: "inconclusive",
      reason: "judge timed out after 20 ms, and again on one retry",
    });
    expect(signal?.aborted).toBe(true);
  });

  it("retries once after a timeout, and uses the answer if the retry works", async () => {
    let calls = 0;
    const provider: JudgeProvider = {
      name: "slow-then-fast",
      model: "m",
      complete() {
        calls++;
        return calls === 1
          ? new Promise<string>(() => {})
          : Promise.resolve('{"reasoning":"ok","score":0.9}');
      },
    };
    const outcome = await runJudge(provider, request, 20);
    expect(outcome).toMatchObject({ kind: "scored", score: 0.9 });
    expect(calls).toBe(2);
  });

  it("retries a timeout only once, and does not retry other failures", async () => {
    let hangs = 0;
    const hanging: JudgeProvider = {
      name: "hang",
      model: "m",
      complete() {
        hangs++;
        return new Promise<string>(() => {});
      },
    };
    await runJudge(hanging, request, 10);
    expect(hangs).toBe(2);

    const failing = new FakeProvider(new Error("401"));
    await runJudge(failing, request, 1000);
    expect(failing.calls).toHaveLength(1);
  });

  it("is inconclusive when the provider resolves with something other than text", async () => {
    const provider = {
      name: "weird",
      model: "weird-1",
      complete: () => Promise.resolve({ score: 1 }),
    } as unknown as JudgeProvider;
    const outcome = await runJudge(provider, request, 1000);
    expect(outcome).toMatchObject({
      kind: "inconclusive",
      reason: "judge provider returned object instead of text",
    });
  });
});
