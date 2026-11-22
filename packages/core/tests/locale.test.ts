import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calibrate,
  FakeProvider,
  formatVerdict,
  judgeHash,
  mergeCalibrations,
  parseGoldenSet,
  toMatchLocale,
  type GoldenCase,
  type JudgeRequest,
} from "../src";
import { renderReport } from "../src/calibration/report";
import { localePrompt } from "../src/judge/prompts/locale";
import { findLocaleMarkers, normalizeLocale } from "../src/prechecks/locale";
import { blockText } from "./helpers/blocks";

const texts = (check: ReturnType<typeof findLocaleMarkers>) =>
  check.hits.map((hit) => [hit.text, hit.severity]);

describe("normalizeLocale", () => {
  it.each([
    ["en-GB", "en-GB"],
    ["en-gb", "en-GB"],
    ["en_GB", "en-GB"],
    [" en-US ", "en-US"],
    ["fr", "fr"],
    ["es-419", "es-419"],
  ])("%s becomes %s", (input, expected) => {
    expect(normalizeLocale(input)).toBe(expected);
  });

  it.each(["", "english", "en-GB-oxendict", "e", "en--GB", "12"])(
    "rejects %j",
    (input) => {
      expect(normalizeLocale(input)).toBeUndefined();
    },
  );
});

describe("findLocaleMarkers: en-GB", () => {
  it.each([
    ["Enter your ZIP code.", "ZIP code"],
    ["Pick a color.", "color"],
    ["Our favorite option.", "favorite"],
    ["A neighborhood shop.", "neighborhood"],
    ["The call center is open.", "center"],
    ["We are traveling soon.", "traveling"],
    ["The order was canceled.", "canceled"],
    ["A gray background.", "gray"],
    ["Strong defense.", "defense"],
  ])("a US marker is hard: %s", (output, text) => {
    expect(texts(findLocaleMarkers(output, "en-GB"))).toEqual([[text, "hard"]]);
  });

  it("does not flag British spellings, or the -ize spellings en-GB also allows", () => {
    expect(
      findLocaleMarkers(
        "Our colour range at the centre. We organize and organise it.",
        "en-GB",
      ).hits,
    ).toEqual([]);
  });

  it.each([
    ["We are raising $2M this year.", "$2M"],
    ["We raised $2 million.", "$2 million"],
    ["Plans cost $1,500.", "$1,500"],
    ["Revenue was $5bn.", "$5bn"],
  ])("a dollar amount is SOFT in en-GB, not hard: %s", (output, text) => {
    expect(texts(findLocaleMarkers(output, "en-GB"))).toEqual([[text, "soft"]]);
  });

  it.each([
    ["We rented an apartment.", "apartment"],
    ["Ask your mom.", "mom"],
    ["Enjoy your vacation.", "vacation"],
    ["Walk on the sidewalk.", "sidewalk"],
  ])("an ambiguous word is soft: %s", (output, text) => {
    expect(texts(findLocaleMarkers(output, "en-GB"))).toEqual([[text, "soft"]]);
  });

  it("flags a date that can only be MM/DD, and leaves an ambiguous one alone", () => {
    expect(texts(findLocaleMarkers("Due on 03/25/2026.", "en-GB"))).toEqual([
      ["03/25/2026", "hard"],
    ]);
    expect(findLocaleMarkers("Due on 03/04/2026.", "en-GB").hits).toEqual([]);
    expect(findLocaleMarkers("Due on 25/03/2026.", "en-GB").hits).toEqual([]);
  });

  it("treats a US-style written date as soft, and the UK style as fine", () => {
    expect(texts(findLocaleMarkers("Due on March 25, 2026.", "en-GB"))).toEqual(
      [["March 25, 2026", "soft"]],
    );
    expect(findLocaleMarkers("Due on 25 March 2026.", "en-GB").hits).toEqual(
      [],
    );
  });

  it("lists hard hits before soft ones, each fact once", () => {
    const check = findLocaleMarkers(
      "My apartment has a color theme, and the color is gray.",
      "en-GB",
    );
    expect(texts(check)).toEqual([
      ["color", "hard"],
      ["gray", "hard"],
      ["apartment", "soft"],
    ]);
  });
});

describe("findLocaleMarkers: en-US", () => {
  it.each([
    ["Enter your postcode.", "postcode"],
    ["Pick a colour.", "colour"],
    ["Our favourite option.", "favourite"],
    ["The call centre is open.", "centre"],
    ["A grey background.", "grey"],
    ["The order was cancelled.", "cancelled"],
  ])("a UK marker is hard: %s", (output, text) => {
    expect(texts(findLocaleMarkers(output, "en-US"))).toEqual([[text, "hard"]]);
  });

  it.each([
    ["We organise events.", "organise"],
    ["Pay in £50.", "£50"],
    ["Whilst we wait.", "Whilst"],
    ["Due on 25 March 2026.", "25 March 2026"],
    ["Pick up the lorry.", "lorry"],
  ])("an ambiguous marker is soft: %s", (output, text) => {
    expect(texts(findLocaleMarkers(output, "en-US"))).toEqual([[text, "soft"]]);
  });

  it("flags a date that can only be DD/MM, and leaves an ambiguous one alone", () => {
    expect(texts(findLocaleMarkers("Due on 25/03/2026.", "en-US"))).toEqual([
      ["25/03/2026", "hard"],
    ]);
    expect(findLocaleMarkers("Due on 03/25/2026.", "en-US").hits).toEqual([]);
    expect(findLocaleMarkers("Due on 03/04/2026.", "en-US").hits).toEqual([]);
  });
});

describe("findLocaleMarkers: what is never checked", () => {
  it.each([
    ["inline code", "Set `color` to red in the theme."],
    ["a fenced block", "Use this:\n```css\ncolor: gray;\n```\nThat is all."],
    ["double quotes", 'The slogan is "Color your world".'],
    ["curly quotes", "The slogan is “Color your world”."],
  ])("skips %s", (_label, output) => {
    expect(findLocaleMarkers(output, "en-GB").hits).toEqual([]);
  });

  it("still checks the text around a quote", () => {
    expect(
      texts(
        findLocaleMarkers('She said "color" but the color is wrong.', "en-GB"),
      ),
    ).toEqual([["color", "hard"]]);
  });

  it("does not mistake an apostrophe for a quote", () => {
    expect(
      texts(findLocaleMarkers("It's the color we don't like.", "en-GB")),
    ).toEqual([["color", "hard"]]);
  });

  it("skips anything in allow, case-insensitively", () => {
    const output = "Visit COLOR ME MINE for a gift.";
    expect(texts(findLocaleMarkers(output, "en-GB"))).toEqual([
      ["COLOR", "hard"],
    ]);
    expect(findLocaleMarkers(output, "en-GB", ["Color Me Mine"]).hits).toEqual(
      [],
    );
  });

  it("has no table for other locales: nothing is flagged, and it says so", () => {
    expect(findLocaleMarkers("Enter your ZIP code.", "fr-FR")).toEqual({
      supported: false,
      hits: [],
    });
  });
});

describe("toMatchLocale", () => {
  const judge = () =>
    new FakeProvider({ score: 0.9, reasoning: "Reads as British." });

  it("fails a hard marker without calling the judge", async () => {
    const provider = judge();
    const verdict = await toMatchLocale(
      "Enter your ZIP code to continue.",
      "en-GB",
      { provider },
    );
    expect(verdict).toMatchObject({
      matcher: "toMatchLocale",
      locale: "en-GB",
      status: "fail",
      stage: "precheck",
      reason: "output has 1 marker that does not belong to en-GB",
      findings: ['"ZIP code": US term (en-GB uses "postcode")'],
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("counts several hard markers", async () => {
    const verdict = await toMatchLocale("Our color center.", "en-GB", {
      provider: judge(),
    });
    expect(verdict.reason).toBe(
      "output has 2 markers that do not belong to en-GB",
    );
  });

  it("leaves a dollar amount to the judge in en-GB (UK news can say raised $2M)", async () => {
    const provider = judge();
    const verdict = await toMatchLocale(
      "We are raising $2M this year.",
      "en-GB",
      { provider },
    );
    expect(verdict).toMatchObject({ status: "pass", stage: "judge" });
    expect(verdict.findings).toEqual([
      '"$2M": a dollar amount; fine when the text is about dollars (soft: the judge decides)',
    ]);
    expect(provider.calls).toHaveLength(1);
  });

  it("keeps soft hits out of the judge prompt", async () => {
    const provider = judge();
    const output = "We found an apartment near the sidewalk.";
    await toMatchLocale(output, "en-GB", { provider });
    expect(provider.calls).toEqual([
      localePrompt.build({ locale: "en-GB", output }),
    ]);
  });

  it("fails when the judge says the text does not read as the locale", async () => {
    const verdict = await toMatchLocale(
      "Grab a soda and watch the game.",
      "en-US",
      {
        provider: new FakeProvider({
          score: 0.2,
          reasoning: "British register.",
        }),
      },
    );
    expect(verdict).toMatchObject({ status: "fail", stage: "judge" });
  });

  it("never checks quoted text or code, in the precheck", async () => {
    const provider = judge();
    const verdict = await toMatchLocale(
      'The tagline is "Color your world", set with `color: red`.',
      "en-GB",
      { provider },
    );
    expect(verdict.stage).toBe("judge");
    expect(verdict.findings).toBeUndefined();
  });

  it("takes an allow list for brand names", async () => {
    const provider = judge();
    const verdict = await toMatchLocale("Visit Color Me Mine today.", "en-GB", {
      provider,
      allow: ["Color Me Mine"],
    });
    expect(verdict.stage).toBe("judge");
  });

  it("checks en-US the other way round", async () => {
    const hard = await toMatchLocale("Our colour range.", "en-US", {
      provider: judge(),
    });
    expect(hard).toMatchObject({ stage: "precheck", locale: "en-US" });
    const soft = await toMatchLocale("We organise events.", "en-US", {
      provider: judge(),
    });
    expect(soft.stage).toBe("judge");
  });

  it("accepts en-gb and en_GB, and reports the normal form", async () => {
    const provider = judge();
    const verdict = await toMatchLocale("Please send the invoice.", "en_gb", {
      provider,
    });
    expect(verdict.locale).toBe("en-GB");
    expect(blockText(provider.calls[0]!, "locale")).toBe("en-GB");
    expect(formatVerdict(verdict)).toContain("locale:     en-GB");
  });

  it("judges a locale without a table by the model alone, and says so", async () => {
    const provider = judge();
    const verdict = await toMatchLocale(
      "Veuillez envoyer la facture.",
      "fr-FR",
      { provider },
    );
    expect(verdict).toMatchObject({
      status: "pass",
      stage: "judge",
      locale: "fr-FR",
    });
    expect(verdict.warnings).toEqual([
      "toMatchLocale: fr-FR has no free precheck (only en-GB and en-US do), so it was judged by the model alone",
    ]);
    expect(provider.calls[0]?.system).toContain("The locale is fr-FR.");
  });

  it("describes en-GB and en-US to the judge", () => {
    expect(
      localePrompt.build({ locale: "en-GB", output: "x" }).system,
    ).toContain("British English (en-GB)");
    expect(
      localePrompt.build({ locale: "en-US", output: "x" }).system,
    ).toContain("American English (en-US)");
  });

  it.each([["english"], ["en-GB-oxendict"], [""]])(
    "rejects a locale that is not shaped like one: %j",
    async (locale) => {
      await expect(
        toMatchLocale("Hello.", locale, { provider: judge() }),
      ).rejects.toThrow(/locale must look like "en-GB"/);
    },
  );

  it("rejects an allow that is not a list of strings", async () => {
    await expect(
      toMatchLocale("Hello.", "en-GB", {
        provider: judge(),
        allow: "Acme" as unknown as string[],
      }),
    ).rejects.toThrow(/allow must be an array of strings/);
  });
});

describe("toMatchLocale: golden cases and calibration, per locale", () => {
  const line = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      id: "loc-1",
      matcher: "toMatchLocale",
      locale: "en-GB",
      output: "Please send the invoice.",
      human: "pass",
      ...overrides,
    });
  const problems = (text: string): string[] => {
    try {
      parseGoldenSet(text, "t.jsonl");
    } catch (error) {
      return (error as { problems: string[] }).problems;
    }
    return [];
  };

  it("takes a locale and nothing else", () => {
    expect(parseGoldenSet(line(), "t.jsonl")).toMatchObject([
      { matcher: "toMatchLocale", locale: "en-GB" },
    ]);
    expect(problems(line({ locale: undefined }))).toEqual([
      't.jsonl:1: toMatchLocale needs a non-empty "locale"',
    ]);
    expect(problems(line({ original: "x" }))).toEqual([
      't.jsonl:1: "original" is not used by toMatchLocale',
    ]);
  });

  it("wants the canonical form, so keys are consistent", () => {
    expect(problems(line({ locale: "en-gb" }))).toEqual([
      't.jsonl:1: "locale" must be written like "en-GB" (language, then region in capitals)',
    ]);
  });

  it("rejects a locale on a matcher that has none", () => {
    expect(
      problems(
        JSON.stringify({
          id: "x",
          matcher: "toMatchTone",
          tone: "calm",
          locale: "en-GB",
          output: "o",
          human: "pass",
        }),
      ),
    ).toEqual(['t.jsonl:1: "locale" is not used by toMatchTone']);
  });

  const cases = (locale: string, n: number): GoldenCase[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `${locale}-${i}`,
      matcher: "toMatchLocale" as const,
      locale,
      output: `Please send invoice number ${i}.`,
      human: i % 2 ? ("pass" as const) : ("fail" as const),
      source: { file: "x.jsonl", line: i + 1 },
    }));

  it("calibrates each locale on its own, with its own key and hash", async () => {
    const all = [...cases("en-GB", 4), ...cases("en-US", 4)];
    const judge = new FakeProvider((request: JudgeRequest) => {
      const golden = all.find(
        (g) =>
          blockText(request, "text_to_evaluate") === g.output &&
          blockText(request, "locale") === g.locale,
      )!;
      return JSON.stringify({
        reasoning: "x",
        score: golden.human === "pass" ? 0.9 : 0.1,
      });
    });
    const results = await calibrate(all, { provider: judge, runs: 2 });

    expect(results.map((r) => r.key)).toEqual([
      "toMatchLocale:en-GB",
      "toMatchLocale:en-US",
    ]);
    expect(results[0]).toMatchObject({ locale: "en-GB", golden: { cases: 4 } });
    expect(results[0]?.hash).not.toBe(results[1]?.hash);
  });

  it("includes the locale in the judge hash, and leaves other hashes alone", () => {
    const parts = {
      provider: "p",
      model: "m",
      matcher: "toMatchLocale",
      promptId: "locale",
      promptVersion: "1",
    };
    expect(judgeHash({ ...parts, locale: "en-GB" })).not.toBe(
      judgeHash({ ...parts, locale: "en-US" }),
    );
    expect(judgeHash({ ...parts, locale: undefined })).toBe(judgeHash(parts));
  });

  it("shows the locale as a tag and a fact in the report", async () => {
    const all = cases("en-GB", 4);
    const judge = new FakeProvider({ score: 0.9, reasoning: "x" });
    const html = renderReport(
      mergeCalibrations(
        undefined,
        await calibrate(all, { provider: judge, runs: 2 }),
      ),
    );
    expect(html).toContain('<span class="rubric-id" title="">en-GB</span>');
    expect(html).toContain("<dt>Locale</dt><dd>en-GB</dd>");
    expect(html).toContain('id="m-toMatchLocale-en-GB"');
  });
});

describe("toMatchLocale: the stale-calibration check is per locale", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "trustjudge-locale-"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("is current for the locale it was calibrated for, and missing for another", async () => {
    const judge = new FakeProvider({ score: 0.9, reasoning: "x" });
    const file = join(dir, "cal.json");
    const identity = {
      provider: "fake",
      model: "fake-judge",
      matcher: "toMatchLocale",
      promptId: "locale",
      promptVersion: "2",
    };
    writeFileSync(
      file,
      JSON.stringify({
        tool: "trustjudge",
        kind: "calibration",
        version: 1,
        matchers: {
          "toMatchLocale:en-GB": {
            hash: judgeHash({ ...identity, locale: "en-GB" }),
            locale: "en-GB",
            judge: identity,
            verdict: "TRUSTED",
            calibratedAt: "2026-11-07T12:00:00.000Z",
          },
        },
      }),
    );

    const gb = await toMatchLocale("Please send the invoice.", "en-GB", {
      provider: judge,
      calibration: { file },
    });
    expect(gb.judge?.calibration).toMatchObject({
      status: "current",
      verdict: "TRUSTED",
    });

    const us = await toMatchLocale("Please send the invoice.", "en-US", {
      provider: judge,
      calibration: { file },
    });
    expect(us.judge?.calibration).toMatchObject({ status: "missing" });
    expect(us.warnings?.[0]).toContain("toMatchLocale:en-US: not calibrated");
  });
});
