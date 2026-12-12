import { FakeProvider } from "@trustjudge/core";
import { describe, expect, it, vi } from "vitest";
import { createTrustjudgeMatchers } from "../src/index";

/** The text of one data block in a judge request. Block tags end in a per-request marker. */
const block = (user: string, name: string) =>
  new RegExp(`<${name}-([0-9a-f]{8})>\\n([\\s\\S]*?)\\n</${name}-\\1>`).exec(
    user,
  )?.[2];

const judge = new FakeProvider({ score: 0.9, reasoning: "Faithful." });
expect.extend(createTrustjudgeMatchers({ provider: judge }));

const original = "We raised 200k from angels.";
const rewrite = "We secured 200k in angel funding.";

describe("matchers in Vitest", () => {
  it("all pass on a faithful rewrite", async () => {
    await expect(rewrite).toPreserveMeaningOf(original);
    await expect(rewrite).toNotInventFactsFrom(original);
    await expect(rewrite).toKeepLanguageOf(original);
    await expect(rewrite).toMatchTone("confident, not salesy");
    await expect(rewrite).toSatisfyRubric("mentions the funding amount");
    await expect(rewrite).toBeWithinLengthOf(original, { maxRatio: 1.5 });
  });

  it("does not clash with Vitest's built-in toSatisfy(predicate)", () => {
    expect(42).toSatisfy((n: number) => n > 18);
  });

  it("fails with an explanatory message", async () => {
    await expect(
      expect("We secured £300k from Quenby.").toNotInventFactsFrom(original),
    ).rejects.toThrow(/"Quenby": name not in the original/);
  });

  it("an inconclusive judge fails the test by default", async () => {
    await expect(
      expect(rewrite).toPreserveMeaningOf(original, {
        provider: new FakeProvider("Sure, looks fine!"),
      }),
    ).rejects.toThrow(/INCONCLUSIVE, counted as a failure/);
  });

  it("refuses .not", async () => {
    await expect(
      expect(rewrite).not.toSatisfyRubric("mentions competitors"),
    ).rejects.toThrow(/does not support .not/);
  });

  it("rejects non-string input with a hint for HTTP responses", async () => {
    await expect(
      expect({ rewrite }).toPreserveMeaningOf(original),
    ).rejects.toThrow(/pass the text field, e.g. expect\(body.rewrite\)/);
  });

  it("annotates the test with the full judge transcript", async ({ task }) => {
    await expect(rewrite).toPreserveMeaningOf(original);

    const annotation = task.annotations.find(
      (a) => a.type === "trustjudge:transcript",
    );
    expect(annotation?.message).toBe(
      "trustjudge toPreserveMeaningOf: pass, score 0.90",
    );
    expect(annotation?.attachment?.contentType).toBe("application/json");
    const body = annotation?.attachment?.body;
    const transcript = JSON.parse(
      typeof body === "string" ? body : new TextDecoder().decode(body),
    ) as { judge: { promptId: string; request: { user: string } } };
    expect(transcript.judge.promptId).toBe("preserve-meaning");
    expect(transcript.judge.request.user).toContain(original);
  });

  it("does not annotate checks that never call the judge", async ({ task }) => {
    await expect(rewrite).toBeWithinLengthOf(original, { maxRatio: 2 });
    expect(task.annotations).toHaveLength(0);
  });
});

describe("toBeImprovementOf", () => {
  const before = "pls send invoice asap";
  const after = "Could you please send the invoice as soon as possible?";

  it("passes when both reading orders find the output better", async () => {
    const contentJudge = new FakeProvider((request) =>
      JSON.stringify({
        reasoning: "ok",
        score: block(request.user, "text_a") === before ? 0.9 : 0.1,
      }),
    );
    await expect(after).toBeImprovementOf(before, "is more polite", {
      provider: contentJudge,
    });
    expect(contentJudge.calls).toHaveLength(2);
  });

  it("fails a judge that goes by position instead of passing it", async () => {
    const biased = new FakeProvider({ score: 1, reasoning: "B is better." });
    await expect(
      expect(after).toBeImprovementOf(before, "is more polite", {
        provider: biased,
      }),
    ).rejects.toThrow(/the two orders disagreed/);
  });
});

describe("toMatchLocale", () => {
  it("passes British text for en-GB, and fails a US marker without a judge call", async () => {
    await expect("Please post it to my new postcode.").toMatchLocale("en-GB");

    const judgeCalls = judge.calls.length;
    await expect(
      expect("Please enter your ZIP code.").toMatchLocale("en-GB"),
    ).rejects.toThrow(/"ZIP code": US term \(en-GB uses "postcode"\)/);
    expect(judge.calls).toHaveLength(judgeCalls);
  });

  it("leaves a dollar amount to the judge in en-GB", async () => {
    await expect("We are raising $2M this year.").toMatchLocale("en-GB");
  });
});

describe("samples and warnings", () => {
  it("passes by majority and annotates the test with the flakiness warning", async ({
    task,
  }) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const flaky = new FakeProvider([
      { score: 0.9, reasoning: "ok" },
      { score: 0.3, reasoning: "not ok" },
      { score: 0.85, reasoning: "ok" },
    ]);
    await expect(rewrite).toPreserveMeaningOf(original, {
      provider: flaky,
      samples: 3,
    });
    warn.mockRestore();

    expect(flaky.calls).toHaveLength(3);
    expect(task.annotations).toContainEqual(
      expect.objectContaining({
        type: "trustjudge:warning",
        message:
          "toPreserveMeaningOf: judge samples disagreed (pass, fail, pass), so the judge may be unreliable on this input",
      }),
    );
  });

  it("toSatisfyRubric takes an original as context", async () => {
    const judge = new FakeProvider({ score: 0.9, reasoning: "ok" });
    await expect("Highlight your Mossgate Mills partnership.").toSatisfyRubric(
      "only mentions suppliers listed in the original",
      { provider: judge, original: "Suppliers: Mossgate Mills" },
    );
    expect(block(judge.calls[0]!.user, "original")).toBe(
      "Suppliers: Mossgate Mills",
    );
  });
});

describe("onInconclusive: 'skip'", () => {
  // Note: once Vitest's skip() runs, nothing afterwards can fail the test, so
  // we cannot assert on annotations here. The next test checks those with a
  // fake test context instead.
  it("skips the test in Vitest (never passes it)", async () => {
    await expect(rewrite).toPreserveMeaningOf(original, {
      provider: new FakeProvider("not json"),
      onInconclusive: "skip",
    });
    // If the matcher had not skipped, this line would fail the test.
    throw new Error("unreachable: the matcher should have skipped this test");
  });

  it("annotates, then calls the test context's skip() with the reason", async () => {
    const skip = vi.fn((note?: string): never => {
      throw new Error(`skipped: ${note}`);
    });
    const annotate = vi.fn(() => Promise.resolve());
    const matchers = createTrustjudgeMatchers({
      provider: new FakeProvider("not json"),
    });

    await expect(
      matchers.toPreserveMeaningOf.call(
        { isNot: false, task: { context: { skip, annotate } } },
        rewrite,
        original,
        { onInconclusive: "skip" },
      ),
    ).rejects.toThrow(
      /skipped: trustjudge toPreserveMeaningOf was inconclusive/,
    );
    expect(annotate).toHaveBeenCalledWith(
      expect.stringContaining("toPreserveMeaningOf"),
      "trustjudge:inconclusive",
    );
  });

  it("falls back to a FAILURE where the runner cannot skip (e.g. Jest)", async () => {
    const matchers = createTrustjudgeMatchers({
      provider: new FakeProvider("not json"),
    });
    // Call the matcher the way Jest would: a context with no Vitest `task`.
    const result = await matchers.toPreserveMeaningOf.call(
      { isNot: false },
      rewrite,
      original,
      { onInconclusive: "skip" },
    );
    expect(result.pass).toBe(false);
    expect(result.message()).toContain(
      "cannot skip a test from inside a matcher",
    );
  });
});
