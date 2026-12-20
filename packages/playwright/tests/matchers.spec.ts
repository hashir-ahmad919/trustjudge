import { expect as baseExpect, test } from "@playwright/test";
import { FakeProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "../src/index";

/** The text of one data block in a judge request. Block tags end in a per-request marker. */
const block = (user: string, name: string) =>
  new RegExp(`<${name}-([0-9a-f]{8})>\\n([\\s\\S]*?)\\n</${name}-\\1>`).exec(
    user,
  )?.[2];

// These specs use plain strings, so no browser is launched.

const agreeingJudge = new FakeProvider({
  score: 0.9,
  reasoning: "Polite and clear.",
});
const expect = baseExpect.extend(
  createTrustjudgeMatchers({ provider: agreeingJudge }),
);

/** Await an assertion we expect to fail, and hand back its error. */
async function failureOf(assertion: Promise<unknown>): Promise<Error> {
  try {
    await assertion;
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected the assertion to fail, but it passed");
}

test.describe("toSatisfyRubric", () => {
  test("passes when the judge score meets the threshold", async () => {
    await expect("Dear customer, thank you for your order.").toSatisfyRubric(
      "is polite",
    );
  });

  test("per-call options override the defaults", async () => {
    const error = await failureOf(
      expect("Dear customer, thank you.").toSatisfyRubric("is polite", {
        threshold: 0.95,
      }),
    );
    baseExpect(error.message).toContain("score:      0.90 (threshold 0.95)");
  });

  test("fails with a message that explains the verdict", async () => {
    const strictJudge = new FakeProvider({
      score: 0.2,
      reasoning: "Full of slang.",
    });
    const error = await failureOf(
      expect("yo this deal slaps").toSatisfyRubric("is formal", {
        provider: strictJudge,
      }),
    );
    baseExpect(error.message).toContain("trustjudge toSatisfyRubric: FAIL");
    baseExpect(error.message).toContain("score:      0.20 (threshold 0.70)");
    baseExpect(error.message).toContain("fake / fake-judge, prompt rubric v3");
    baseExpect(error.message).toContain('"Full of slang."');
    baseExpect(error.message).toContain('"yo this deal slaps"');
  });

  test("an inconclusive judge FAILS the test by default", async () => {
    const brokenJudge = new FakeProvider("I'd rate this highly!");
    const error = await failureOf(
      expect("Some text").toSatisfyRubric("is polite", {
        provider: brokenJudge,
      }),
    );
    baseExpect(error.message).toContain("INCONCLUSIVE, counted as a failure");
  });

  test("empty output fails without calling the judge", async () => {
    const judge = new FakeProvider({ score: 1, reasoning: "would pass" });
    const error = await failureOf(
      expect("   ").toSatisfyRubric("is polite", { provider: judge }),
    );
    baseExpect(error.message).toContain("judge not called");
    baseExpect(judge.calls).toHaveLength(0);
  });

  test("refuses .not, because negation could hide failures", async () => {
    const error = await failureOf(
      expect("").not.toSatisfyRubric("mentions competitors"),
    );
    baseExpect(error.message).toContain("does not support .not");
  });

  test("rejects input that is neither a string nor a Locator", async () => {
    const error = await failureOf(expect(42).toSatisfyRubric("is polite"));
    baseExpect(error.message).toContain(
      "expected the AI output as a string or a Playwright Locator, got number",
    );
  });
});

test.describe("rewrite matchers", () => {
  const original = "We raised 200k from angels.";
  const rewrite = "We secured 200k in angel funding.";

  test("all pass on a faithful rewrite", async () => {
    await expect(rewrite).toPreserveMeaningOf(original);
    await expect(rewrite).toNotInventFactsFrom(original);
    await expect(rewrite).toKeepLanguageOf(original);
    await expect(rewrite).toMatchTone("confident, not salesy");
  });

  test("toNotInventFactsFrom lists invented facts in the failure", async () => {
    const error = await failureOf(
      expect("We secured £300k from Quenby.").toNotInventFactsFrom(original),
    );
    baseExpect(error.message).toContain(
      '- "£300k": amount not in the original',
    );
    baseExpect(error.message).toContain('- "Quenby": name not in the original');
    baseExpect(error.message).toContain("judge not called");
  });

  test("toNotInventFactsFrom accepts the allow option", async () => {
    await expect("We raised 200k from angels, says Acme.").toNotInventFactsFrom(
      original,
      { allow: ["Acme"] },
    );
  });

  test("toKeepLanguageOf catches a change of script for free", async () => {
    const error = await failureOf(
      expect("Here is our offer.").toKeepLanguageOf("Вот наше предложение."),
    );
    baseExpect(error.message).toContain(
      "output is mostly Latin script, but the original is mostly Cyrillic script",
    );
  });
});

test.describe("toBeImprovementOf", () => {
  const original = "pls send invoice asap";
  const rewrite = "Could you please send the invoice as soon as possible?";
  /** Thinks the output is better, in whichever order it is shown. */
  const contentJudge = () =>
    new FakeProvider((request) =>
      JSON.stringify({
        reasoning: "ok",
        score: block(request.user, "text_a") === original ? 0.9 : 0.1,
      }),
    );

  test("passes when the output is better in both reading orders", async () => {
    const judge = contentJudge();
    await expect(rewrite).toBeImprovementOf(original, "is more polite", {
      provider: judge,
    });
    baseExpect(judge.calls).toHaveLength(2);
  });

  test("fails a judge that always prefers the second text, and shows both orders", async () => {
    const biased = new FakeProvider({ score: 1, reasoning: "B is better." });
    const error = await failureOf(
      expect(rewrite).toBeImprovementOf(original, "is more polite", {
        provider: biased,
      }),
    );
    baseExpect(error.message).toContain("INCONCLUSIVE, counted as a failure");
    baseExpect(error.message).toContain("the two orders disagreed");
    baseExpect(error.message).toContain(
      "original first: pass 1.00, output first: fail 0.00",
    );
  });

  test("an unchanged output fails without a judge call", async () => {
    const judge = contentJudge();
    const error = await failureOf(
      expect(original).toBeImprovementOf(original, "is more polite", {
        provider: judge,
      }),
    );
    baseExpect(error.message).toContain("identical to the original");
    baseExpect(judge.calls).toHaveLength(0);
  });
});

test.describe("toMatchLocale", () => {
  test("passes British text for en-GB", async () => {
    await expect("Please post the parcel to my new postcode.").toMatchLocale(
      "en-GB",
    );
  });

  test("fails a US marker for en-GB without calling the judge", async () => {
    const judge = new FakeProvider({ score: 1, reasoning: "would pass" });
    const error = await failureOf(
      expect("Please enter your ZIP code.").toMatchLocale("en-GB", {
        provider: judge,
      }),
    );
    baseExpect(error.message).toContain("trustjudge toMatchLocale: FAIL");
    baseExpect(error.message).toContain("locale:     en-GB");
    baseExpect(error.message).toContain(
      '"ZIP code": US term (en-GB uses "postcode")',
    );
    baseExpect(judge.calls).toHaveLength(0);
  });

  test("takes an allow list for brand names", async () => {
    await expect("Visit Color Me Mine today.").toMatchLocale("en-GB", {
      allow: ["Color Me Mine"],
    });
  });
});

test.describe("samples and warnings", () => {
  test("a flaky judge passes by majority, with a warning on the report", async () => {
    const flaky = new FakeProvider([
      { score: 0.9, reasoning: "ok" },
      { score: 0.3, reasoning: "not ok" },
      { score: 0.85, reasoning: "ok" },
    ]);
    const info = test.info();
    const original = console.warn;
    console.warn = () => {}; // the core also prints the warning; keep test output clean
    try {
      await expect("Dear customer, thank you.").toSatisfyRubric("is polite", {
        provider: flaky,
        samples: 3,
      });
    } finally {
      console.warn = original;
    }

    baseExpect(flaky.calls).toHaveLength(3);
    baseExpect(info.annotations).toContainEqual({
      type: "trustjudge:warning",
      description:
        "toSatisfyRubric: judge samples disagreed (pass, fail, pass), so the judge may be unreliable on this input",
    });
  });

  test("toSatisfyRubric takes an original as context", async () => {
    const judge = new FakeProvider({ score: 0.9, reasoning: "ok" });
    await expect("Highlight your Mossgate Mills partnership.").toSatisfyRubric(
      "only mentions suppliers listed in the original",
      { provider: judge, original: "Suppliers: Mossgate Mills" },
    );
    baseExpect(block(judge.calls[0]!.user, "original")).toBe(
      "Suppliers: Mossgate Mills",
    );
  });
});

test.describe("report attachments", () => {
  test("attaches the full judge transcript when the judge is called", async () => {
    await expect("Dear customer, thank you.").toSatisfyRubric("is polite");

    const attachment = test
      .info()
      .attachments.find((a) => a.name === "trustjudge-toSatisfyRubric.json");
    baseExpect(attachment?.contentType).toBe("application/json");
    const transcript = JSON.parse(attachment?.body?.toString() ?? "{}") as {
      status: string;
      judge: { model: string; request: { system: string; user: string } };
    };
    baseExpect(transcript.status).toBe("pass");
    baseExpect(transcript.judge.model).toBe("fake-judge");
    baseExpect(transcript.judge.request.system).toContain("strict evaluator");
    baseExpect(transcript.judge.request.user).toContain(
      "Dear customer, thank you.",
    );
  });

  test("attaches nothing for checks that never call the judge", async () => {
    await expect("short").toBeWithinLengthOf("short", { maxRatio: 2 });
    baseExpect(test.info().attachments).toHaveLength(0);
  });
});

test.describe("onInconclusive: 'skip'", () => {
  test.afterEach(() => {
    // Runs after the test body, so we can check the test really ended as skipped.
    const info = test.info();
    baseExpect(info.status).toBe("skipped");
    baseExpect(info.annotations).toContainEqual(
      baseExpect.objectContaining({ type: "trustjudge:inconclusive" }),
    );
  });

  test("skips the test (never passes it)", async () => {
    await expect("Some text").toSatisfyRubric("is polite", {
      provider: new FakeProvider("not json"),
      onInconclusive: "skip",
    });
    throw new Error("unreachable: the matcher should have skipped this test");
  });
});

test.describe("toBeWithinLengthOf", () => {
  const original = "We raised 200k from angels.";

  test("passes when the rewrite is inside the bounds", async () => {
    await expect("We secured 200k in angel funding.").toBeWithinLengthOf(
      original,
      {
        maxRatio: 1.5,
      },
    );
  });

  test("fails with measured lengths when the rewrite is too long", async () => {
    const rewrite =
      "We are thrilled to announce that we have successfully secured 200k in funding from angels.";
    const error = await failureOf(
      expect(rewrite).toBeWithinLengthOf(original, { maxRatio: 1.5 }),
    );
    baseExpect(error.message).toContain("trustjudge toBeWithinLengthOf: FAIL");
    baseExpect(error.message).toContain("maxRatio 1.5 allows at most 40");
  });
});

test.describe("hedgeWords", () => {
  const original = "Payment within 10 working days.";
  const hedged = "Payment will usually arrive within 10 working days.";

  test("soft by default: listed, but the judge decides", async () => {
    await expect(hedged).toNotInventFactsFrom(original);
  });

  test("strict in the defaults fails without calling the judge", async () => {
    const judge = new FakeProvider({ score: 1, reasoning: "Fine." });
    const strictExpect = baseExpect.extend(
      createTrustjudgeMatchers({
        provider: judge,
        hedgeWords: { strict: true },
      }),
    );
    const error = await failureOf(
      strictExpect(hedged).toNotInventFactsFrom(original),
    );
    baseExpect(error.message).toContain(
      "output adds or drops 1 hedge word compared with the original (hedgeWords.strict is on)",
    );
    baseExpect(error.message).toContain('"usually": hedge word added');
    baseExpect(judge.calls).toHaveLength(0);

    // A per-call hedgeWords is merged with the defaults: adding a word
    // keeps strict on, and the added word is checked too.
    const merged = await failureOf(
      strictExpect("We normally pay in 10 working days.").toNotInventFactsFrom(
        "We pay in 10 working days.",
        { hedgeWords: { add: ["normally"] } },
      ),
    );
    baseExpect(merged.message).toContain("hedgeWords.strict is on");
    baseExpect(merged.message).toContain('"normally": hedge word added');
    baseExpect(judge.calls).toHaveLength(0);

    // Only an explicit per-call strict: false turns it off.
    await strictExpect(hedged).toNotInventFactsFrom(original, {
      hedgeWords: { strict: false },
    });
    baseExpect(judge.calls).toHaveLength(1);
  });

  test("strict per call fails toPreserveMeaningOf without the judge", async () => {
    const error = await failureOf(
      expect("Payment within 10 working days.").toPreserveMeaningOf(
        "Payment within up to 10 working days.",
        { hedgeWords: { strict: true } },
      ),
    );
    baseExpect(error.message).toContain('"up to": hedge word removed');
    baseExpect(error.message).toContain("hedgeWords.strict is on");
  });
});
