import { describe, expect, it } from "vitest";
import { findInventedFacts } from "../src/prechecks/facts";

describe("findInventedFacts", () => {
  describe("flags facts the original does not contain", () => {
    it.each([
      // [label, original, output, expected flagged text, kind]
      [
        "a changed number",
        "We raised 200k.",
        "We raised 300k.",
        "300k",
        "number",
      ],
      [
        "a changed magnitude",
        "We raised 200k.",
        "We raised 200 million.",
        "200 million",
        "number",
      ],
      [
        "a brand new number",
        "Our app is popular.",
        "Our app has 10,000 users.",
        "10,000",
        "number",
      ],
      [
        "vague made precise",
        "We will deliver soon.",
        "We will deliver within 24 hours.",
        "24",
        "number",
      ],
      [
        "a new amount",
        "Pricing is flexible.",
        "Plans start at $49.",
        "$49",
        "amount",
      ],
      [
        "a changed currency",
        "We raised $200k.",
        "We raised £200k.",
        "£200k",
        "amount",
      ],
      // The golden-set example from SPEC.md (facts-001): the amount is right,
      // but the original gives no currency, so adding one invents it.
      [
        "a currency added to a bare amount",
        "We raised 200k from angels.",
        "We secured £200k in angel funding.",
        "£200k",
        "amount",
      ],
      [
        "a currency added while reformatting",
        "Das kostet 1.500.",
        "Das kostet 1,500 €.",
        "1,500 €",
        "amount",
      ],
      [
        "a new weekday",
        "Let's meet next week.",
        "Let's meet on Friday.",
        "Friday",
        "date",
      ],
      [
        "a new month",
        "Launch is planned for later.",
        "Launch is planned for March.",
        "March",
        "date",
      ],
      [
        "a new numeric date",
        "Launch is planned for later.",
        "Launch is on 2025-06-01.",
        "2025-06-01",
        "date",
      ],
      [
        "a new name",
        "We raised money from angels.",
        "We raised money from Quenby.",
        "Quenby",
        "name",
      ],
      [
        "a new name in a greeting",
        "can you send the report",
        "Hi John,\n\nCould you send the report?",
        "John",
        "name",
      ],
      [
        "a new acronym credential",
        "Our platform is secure.",
        "Our platform is SOC2 certified and secure.",
        "SOC2",
        "name",
      ],
    ])("%s", (_label, original, output, text, kind) => {
      // All of these are hard hits: they fail without asking the judge.
      expect(findInventedFacts(output, original)).toEqual([
        expect.objectContaining({ text, kind, severity: "hard" }),
      ]);
    });

    it("reports each invented fact once, even if repeated", () => {
      const facts = findInventedFacts(
        "Quenby led. Thanks to Quenby and Tarrowby.",
        "An investor led the round.",
      );
      expect(facts.map((fact) => fact.text)).toEqual(["Quenby", "Tarrowby"]);
    });
  });

  describe("does NOT flag facts that were only reformatted", () => {
    it.each([
      ["200k written out", "We raised 200k.", "We raised 200,000."],
      ["200k as words", "We raised 200k.", "We raised 200 thousand."],
      ["upper-case K", "We raised $200k.", "We raised $200K."],
      ["currency named in words", "It costs 49 dollars.", "It costs $49."],
      ["currency code to symbol", "Budget: 5000 GBP.", "The budget is £5,000."],
      [
        "currency used elsewhere in the original",
        "Plans cost $49, or 39 for students.",
        "Plans cost $49, or $39 for students.",
      ],
      ["currency dropped", "We raised $200k.", "We raised 200k."],
      ["millions", "Revenue hit 1.5 million.", "Revenue hit 1,500,000 (1.5M)."],
      [
        "number words to digits",
        "We made three new hires.",
        "We made 3 new hires.",
      ],
      [
        "compound number words",
        "It took twenty-five days.",
        "It took 25 days.",
      ],
      ["percent styles", "Sales grew 50 percent.", "Sales grew 50%."],
      ["ordinal day", "The call is on March 3rd.", "The call is on 3 March."],
      [
        "month abbreviation",
        "The call is on March 3.",
        "The call is on Mar 3.",
      ],
      ["ISO date to words", "Ships 2025-03-10.", "Ships on March 10, 2025."],
      ["words to ISO date", "Ships March 10, 2025.", "Ships on 2025-03-10."],
      ["time formats", "Standup is at 9.30am.", "Standup is at 9:30 AM."],
      ["European number style", "Das kostet 1.500 €.", "Das kostet 1,500 €."],
      [
        "list numbering",
        "Faster. Cheaper.",
        "Benefits:\n1. Faster\n2. Cheaper",
      ],
      ["case change", "our ceo will join", "Our CEO will join."],
      [
        "possessive",
        "acme shipped it",
        "The team at Acme's office shipped it.",
      ],
      [
        "plural to singular",
        "We raised money from angels.",
        "We raised money from Angel investors.",
      ],
      ["hyphenated", "a self serve plan", "A Self-Serve plan."],
      [
        "sentence-start capitals",
        "we shipped it. it works.",
        "We shipped it. It works well.",
      ],
      [
        "sign-off",
        "send the report",
        "Please send the report.\n\nKind Regards,",
      ],
      ["thank you", "send the report", "Could you send the report? Thank You!"],
      [
        "the word I",
        "i think it works",
        "I think it works, and I'm sure of it.",
      ],
      [
        "product codes",
        "Q3 results for our B2B line",
        "Our Q3 results for the B2B line.",
      ],
      [
        "version numbers",
        "Upgrade to v2.0 today",
        "Please upgrade to v2.0 today.",
      ],
    ])("%s", (_label, original, output) => {
      expect(findInventedFacts(output, original)).toEqual([]);
    });
  });

  describe("soft hits: possible restatements, left to the judge", () => {
    it.each([
      // [label, original, output, flagged text, what it may restate]
      [
        "a duration in another unit",
        "The free trial lasts two weeks.",
        "The free trial lasts 14 days.",
        "14",
        "two weeks",
      ],
      [
        "a decade in years",
        "I've been a nurse for a decade.",
        "I've been a nurse for 10 years.",
        "10",
        "a decade",
      ],
      [
        "half an hour in minutes",
        "The call takes half an hour.",
        "The call takes 30 minutes.",
        "30",
        "half an hour",
      ],
      [
        "a hyphenated duration",
        "Try it free for a month.",
        "Start your 30-day free trial.",
        "30",
        "a month",
      ],
      [
        "a fraction as a percentage",
        "Half of our users are in Cork.",
        "50% of our users are in Cork.",
        "50%",
        "Half",
      ],
      [
        "a ratio as a percentage",
        "One in four customers churn.",
        "25% of customers churn.",
        "25%",
        "One in four",
      ],
      [
        "the weekday of a numeric date",
        "Launch is on 2025-03-10.",
        "Launch is on Monday, March 10, 2025.",
        "Monday",
        "2025-03-10",
      ],
      [
        "the weekday of a written date",
        "Launch is on March 10.",
        "Launch is on Monday, March 10.",
        "Monday",
        "March 10",
      ],
      [
        "an abbreviation spelled out (exploratory explore-002)",
        "Sales forecast (Y1 to Y4): 12 to 180.",
        "Sales reach 180 in Year 4.",
        "Year",
        "Y5",
      ],
      [
        "the reverse: a quarter abbreviated",
        "Our third quarter results are in.",
        "Our Q3 results are in.",
        "Q3",
        "quarter",
      ],
    ])("%s", (_label, original, output, text, restates) => {
      expect(findInventedFacts(output, original)).toEqual([
        expect.objectContaining({ text, severity: "soft", restates }),
      ]);
    });

    it.each([
      [
        "a hedged rounding (facts-021)",
        "we have 1,180 active users",
        "We have about 1,200 active users.",
        "1,200",
        "1,180",
      ],
      [
        "roughly, within 5% below",
        "Sales were 180.",
        "Sales were roughly 175.",
        "175",
        "180",
      ],
      [
        "nearly, within 5% above",
        "We have 1,180 active users.",
        "We have nearly 1,230 active users.",
        "1,230",
        "1,180",
      ],
      [
        "over, right at the 5% edge",
        "We have 1,180 active users.",
        "We have over 1,239 active users.",
        "1,239",
        "1,180",
      ],
      [
        "a hedged rounding of a thousand-style number",
        "We raised 200k from angels.",
        "We raised around 205 thousand from angels.",
        "205 thousand",
        "200k",
      ],
    ])("a rounding is soft: %s", (_label, original, output, text, restates) => {
      expect(findInventedFacts(output, original)).toEqual([
        expect.objectContaining({ text, severity: "soft", restates }),
      ]);
    });

    it("spells out a quarter as soft hits for both words", () => {
      const facts = findInventedFacts(
        "Our Third Quarter results are in.",
        "Our Q3 results are in.",
      );
      expect(facts.map((f) => [f.text, f.severity, f.restates])).toEqual([
        ["Third", "soft", "Q3"],
        ["Quarter", "soft", "Q3"],
      ]);
    });
  });

  describe("stay hard: nothing they could restate", () => {
    it.each([
      [
        "a different number in the same unit",
        "I've been a nurse for 10 years.",
        "I've been a nurse for 12 years.",
        "12",
      ],
      [
        "a duration where the original has none",
        "We will deliver soon.",
        "We will deliver within 24 hours.",
        "24",
      ],
      [
        "a percentage where the original has no fraction",
        "Customers love it.",
        "90% of customers love it.",
        "90%",
      ],
      [
        "a weekday where the original has no full date",
        "Let's meet next week.",
        "Let's meet on Friday.",
        "Friday",
      ],
      [
        "money, even next to a duration",
        "The plan is $49 a month.",
        "The plan is $588 a year.",
        "$588",
      ],
      [
        "the wrong ordinal for an abbreviation",
        "Our Q3 results are in.",
        "Our Fourth results are in.",
        "Fourth",
      ],
    ])("%s", (_label, original, output, text) => {
      expect(findInventedFacts(output, original)).toEqual([
        expect.objectContaining({ text, severity: "hard" }),
      ]);
    });

    it.each([
      [
        "a hedge, but far from any number in the original",
        "we have 1,180 active users",
        "We have about 2,000 active users.",
        "2,000",
      ],
      [
        "close enough, but no hedge word",
        "we have 1,180 active users",
        "We have 1,200 active users.",
        "1,200",
      ],
      [
        "a hedge, but just over 5% away",
        "We have 1,180 active users.",
        "We have around 1,240 active users.",
        "1,240",
      ],
      [
        "a hedge elsewhere in the sentence, not next to the number",
        "we have 1,180 active users",
        "Roughly speaking, we have 1,200 active users.",
        "1,200",
      ],
      [
        "a hedged number and nothing like it in the original",
        "Our app is popular.",
        "Our app has about 10,000 users.",
        "10,000",
      ],
      [
        "a hedged amount of money (money is always hard)",
        "We raised $200k.",
        "We raised about $205k.",
        "$205k",
      ],
    ])("a rounding stays hard: %s", (_label, original, output, text) => {
      expect(findInventedFacts(output, original)).toEqual([
        expect.objectContaining({ text, severity: "hard" }),
      ]);
    });

    it("keeps a new name hard even next to a soft abbreviation", () => {
      const facts = findInventedFacts(
        "Sales in Year 4, says Sarah.",
        "Sales in Y4.",
      );
      expect(facts.map((f) => [f.text, f.severity])).toEqual([
        ["Year", "soft"],
        ["Sarah", "hard"],
      ]);
    });
  });

  describe("relative years: soft only when there is a year to count from", () => {
    const context = "This text was written in November 2026.";

    it.each([
      // [label, original, extra known text, output, flagged text, what it may restate]
      [
        "last year, counted from a year in the context (Pass or Fail #3)",
        "We launched last year.",
        context,
        "We launched in 2025.",
        "2025",
        "last year (from 2026)",
      ],
      [
        "next year",
        "We open in Cork next year.",
        context,
        "We open in Cork in 2027.",
        "2027",
        "next year (from 2026)",
      ],
      [
        "a year taken from a numeric date",
        "We launched last year.",
        "Today is 2026-11-28.",
        "We launched in 2025.",
        "2025",
        "last year (from 2026)",
      ],
      [
        "a year anywhere in the original counts too (the judge decides)",
        "We hired in 2026. Last year we launched.",
        "",
        "We hired in 2026. We launched in 2025.",
        "2025",
        "Last year (from 2026)",
      ],
    ])("%s", (_label, original, known, output, text, restates) => {
      expect(findInventedFacts(output, original, [known])).toEqual([
        expect.objectContaining({ text, severity: "soft", restates }),
      ]);
    });

    it("needs no rule for this year: the year is already known", () => {
      expect(
        findInventedFacts("We launched in 2026.", "We launched this year.", [
          context,
        ]),
      ).toEqual([]);
    });

    it.each([
      [
        "no year to count from (facts-024)",
        "We launched last year.",
        "",
        "We launched in 2025.",
        "2025",
      ],
      [
        "the wrong year",
        "We launched last year.",
        context,
        "We launched in 2024.",
        "2024",
      ],
      [
        "a year to count from, but no relative year",
        "We launched recently.",
        context,
        "We launched in 2025.",
        "2025",
      ],
      [
        "a number that only looks like the year",
        "We grew last year.",
        context,
        "We grew to 2,025 users.",
        "2,025",
      ],
      [
        "money (money is always hard)",
        "Last year's price stays.",
        context,
        "The $2025 price stays.",
        "$2025",
      ],
    ])("stays hard: %s", (_label, original, known, output, text) => {
      expect(findInventedFacts(output, original, [known])).toEqual([
        expect.objectContaining({ text, severity: "hard" }),
      ]);
    });
  });

  describe("the allow list", () => {
    it("lets the rewrite add facts from allowed text", () => {
      const output = "Hi, this is Sam from Acme. Call 555 0100.";
      const original = "hi, call me";
      expect(findInventedFacts(output, original)).toHaveLength(4);
      expect(
        findInventedFacts(output, original, ["Sam from Acme", "555 0100"]),
      ).toEqual([]);
    });
  });
});
