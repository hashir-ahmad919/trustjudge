/**
 * Deterministic "invented facts" diff.
 *
 * Finds numbers, money amounts, dates and capitalised names in the output
 * that do not appear in the original. It is deliberately conservative:
 * a hit fails the test without asking the judge, so we only flag things we
 * are confident about. Subtle inventions (new claims, promises) are left to
 * the judge, which runs next.
 *
 * Currencies: an amount may only carry a currency the original uses somewhere
 * (as a symbol, a code or a word like "dollars"). So "200k" becoming "£200k"
 * is flagged: the amount is right, but the currency is invented.
 *
 * Hard and soft hits. A hit is hard (the test fails at once) unless it
 * matches a known restatement pattern, which makes it soft (the judge
 * decides). Soft patterns, each needing a source in the original:
 * - a duration in another unit: "two weeks" -> "14 days", "a decade" -> "10 years"
 * - a fraction as a percentage: "half" -> "50%"
 * - a weekday, when the original gives a full date: "2025-03-10" -> "Monday"
 * - an abbreviation spelled out, or the reverse: "Y5" -> "Year 5", "third quarter" -> "Q3"
 * - a rounded number: "about 1,200" for "1,180". Needs a hedge word right before
 *   it (about, around, roughly, nearly, almost, over, under) AND to be within 5%
 *   of a number in the original. "about 2,000" or a bare "1,200" stays hard.
 * - a year counted from "last year" or "next year": "last year" -> "2025", when
 *   the original (or its context) also gives the year to count from, e.g.
 *   "written in November 2026". Without that year it stays hard: the rewrite is
 *   guessing. "this year" needs no rule, as that year is then already known.
 * Money is always hard, and so is a different number in the same unit
 * ("10 years" -> "12 years").
 *
 * Known limits (by design, to avoid false alarms):
 * - Capitalised words at the start of a sentence are not checked.
 * - Number words in the output ("three") are not checked.
 */

export type FactKind = "number" | "amount" | "date" | "name";

export interface InventedFact {
  kind: FactKind;
  /** The fact as written in the output. */
  text: string;
  /** Why it was flagged. */
  why: string;
  /** hard: fails the test at once. soft: may be a restatement, so the judge decides. */
  severity: "hard" | "soft";
  /** For a soft hit: what in the original it may restate. */
  restates?: string;
}

const MULTIPLIERS: Record<string, number> = {
  hundred: 1e2,
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  trillion: 1e12,
};

const CURRENCIES: Record<string, string> = {
  $: "$",
  us$: "$",
  usd: "$",
  "£": "£",
  gbp: "£",
  "€": "€",
  eur: "€",
  "¥": "¥",
  jpy: "¥",
  "₹": "₹",
  inr: "₹",
  c$: "C$",
  cad: "C$",
  a$: "A$",
  aud: "A$",
};

const CODES = "USD|GBP|EUR|JPY|INR|CAD|AUD";

// Currencies named in words, e.g. "49 dollars" or "prices in euros".
const CURRENCY_WORDS =
  /\b(dollars?|bucks|pounds?|quid|sterling|euros?|yen|rupees?|usd|gbp|eur|jpy|inr|cad|aud)\b/gi;
const CURRENCY_WORD_SYMBOLS: Record<string, string[]> = {
  dollar: ["$", "C$", "A$"],
  dollars: ["$", "C$", "A$"],
  bucks: ["$"],
  pound: ["£"],
  pounds: ["£"],
  quid: ["£"],
  sterling: ["£"],
  euro: ["€"],
  euros: ["€"],
  yen: ["¥"],
  rupee: ["₹"],
  rupees: ["₹"],
};

// A number with its optional currency, magnitude, ordinal and percent parts,
// e.g. "£200k", "1.5 million", "3rd", "50%", "1.500 €".
// The lookbehind skips digits glued to letters, like "Q3", "B2B" or "v2.0".
const AMOUNT = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])` +
    String.raw`(?<prefix>US\$|C\$|A\$|[$£€¥₹]|(?:${CODES}))?\s?` +
    String.raw`(?<number>\d+(?:[.,]\d+)*)` +
    String.raw`(?:(?<ordinal>st|nd|rd|th)\b|\s?(?<word>thousand|million|billion|trillion|mn|bn)\b|(?<letter>[kmb])\b)?` +
    String.raw`(?<percent>\s?%|\s?per\s?cent\b)?` +
    String.raw`(?<suffix>\s?(?:[$£€¥₹]|(?:${CODES})\b))?`,
  "giu",
);

// Numeric dates: 2025-03-10, 10/03/2025, 3.10.25
const NUMERIC_DATE =
  /(?<![\p{N}])(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4}))(?![\p{N}])/gu;

// "1. " or "2) " at the start of a line is a list marker, not a fact.
const LIST_MARKER = /^(\s*)\d+[.)](?=\s)/gm;

// Any word. Used to collect what the original mentions, so be generous.
const ANY_WORD = /\p{L}[\p{L}\p{M}\p{N}'\u2019-]*/gu;
// A word that could be a name in the output. Letters stuck to a number
// ("1.5M", "9AM", "3D") are units, not names.
const WORD = /(?<!\p{N})\p{L}[\p{L}\p{M}\p{N}'\u2019-]*/gu;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const ALIASES: Record<string, string> = {
  jan: "january",
  feb: "february",
  mar: "march",
  apr: "april",
  jun: "june",
  jul: "july",
  aug: "august",
  sep: "september",
  sept: "september",
  oct: "october",
  nov: "november",
  dec: "december",
  mon: "monday",
  tue: "tuesday",
  tues: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  thur: "thursday",
  thurs: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
};

// Capitalised words that carry no facts: greetings, sign-offs, "I".
const NOT_FACTS = new Set([
  "i",
  "i'm",
  "i'll",
  "i've",
  "i'd",
  "ok",
  "okay",
  "dear",
  "hi",
  "hello",
  "hey",
  "thank",
  "thanks",
  "you",
  "your",
  "yours",
  "regards",
  "wishes",
  "sincerely",
  "faithfully",
  "truly",
  "cheers",
  "morning",
  "afternoon",
  "evening",
  "team",
  "all",
  "everyone",
]);

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  dozen: 12,
  hundred: 100,
};
const NUMBER_WORD_PHRASE = new RegExp(
  String.raw`\b(${Object.keys(NUMBER_WORDS).join("|")})(?:[- ](one|two|three|four|five|six|seven|eight|nine))?(?:\s+(hundred|thousand|million|billion))?\b`,
  "gi",
);

// --- Soft patterns: things in the original that a hit may restate ---

/** Duration unit words, mapped to one name per unit. */
const DURATION_UNITS: Record<string, string> = {
  second: "second",
  seconds: "second",
  sec: "second",
  secs: "second",
  minute: "minute",
  minutes: "minute",
  min: "minute",
  mins: "minute",
  hour: "hour",
  hours: "hour",
  hr: "hour",
  hrs: "hour",
  day: "day",
  days: "day",
  week: "week",
  weeks: "week",
  wk: "week",
  wks: "week",
  fortnight: "fortnight",
  fortnights: "fortnight",
  month: "month",
  months: "month",
  year: "year",
  years: "year",
  yr: "year",
  yrs: "year",
  decade: "decade",
  decades: "decade",
};
const UNIT = Object.keys(DURATION_UNITS).join("|");
// The unit right after a number in the output: "14 days", "14-day".
const UNIT_AFTER_NUMBER = new RegExp(String.raw`^[\s-]*(${UNIT})\b`, "i");
// A duration in the original: "two weeks", "a decade", "half an hour", "10 years".
const DURATION = new RegExp(
  String.raw`\b(?:\d+(?:[.,]\d+)?|half an?|an?|a couple of|a few|several|${Object.keys(NUMBER_WORDS).join("|")})[\s-]+(${UNIT})\b`,
  "gi",
);
// A fraction or ratio in the original: "half", "a quarter", "one in four".
const FRACTION =
  /\b(?:half|halves|thirds?|quarters?|fifths?|tenths?)\b|\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:in|out of)\s+(?:every\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|hundred)\b/gi;
const MONTH_NAME =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";
// A written full date in the original: "March 10", "10th of March".
const WRITTEN_DATE = new RegExp(
  String.raw`\b(?:(?:${MONTH_NAME})\.?\s+\d{1,2}(?:st|nd|rd|th)?\b|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${MONTH_NAME})\b)`,
  "gi",
);
// Abbreviations with a number: "Y5", "Q3", "H1", "FY25". Upper case only.
const ABBREVIATION = /\b(FY|[YQHMW])(\d{1,4})\b/g;
const ABBREVIATION_TOKEN = /^(FY|[YQHMW])(\d{1,4})$/;
/** What each abbreviation prefix stands for (normalised words). */
const ABBREVIATION_WORDS: Record<string, string[]> = {
  Y: ["year"],
  FY: ["fiscal", "year"],
  Q: ["quarter"],
  H: ["half"],
  M: ["month"],
  W: ["week"],
};
/** "Third Quarter" for "Q3": the number of an abbreviation, spelled as an ordinal. */
const ORDINALS = ["first", "second", "third", "fourth"];

// A hedge word directly before a number: "about 1,200", "nearly 50".
const HEDGE_BEFORE = /\b(?:about|around|roughly|nearly|almost|over|under)\s+$/i;
/** How close a hedged number must be to one in the original to count as a rounding. */
const ROUNDING_TOLERANCE = 0.05;

// A year named relative to another in the original: "last year", "next year".
const RELATIVE_YEAR = /\b(last|next)\s+year\b/gi;
const RELATIVE_YEAR_OFFSETS: Record<string, number> = { last: -1, next: 1 };
// A four-digit year a relative year can count from, e.g. "2026" in "November 2026".
const YEAR = /(?<!\d)(?:19|20|21)\d{2}(?!\d)/g;
const YEAR_RANGE = { min: 1900, max: 2199 };

/** Everything the output is allowed to mention: facts from the original (and `allow`). */
interface Reference {
  /** Durations with their unit, e.g. { unit: "week", text: "two weeks" }. */
  durations: Array<{ unit: string; text: string }>;
  /** Fractions and ratios, e.g. "half", "one in four". */
  fractions: string[];
  /** Full dates (numeric, or month and day), e.g. "2025-03-10", "March 10". */
  fullDates: string[];
  /** Abbreviations with a number, e.g. { prefix: "Y", number: "5", text: "Y5" }. */
  abbreviations: Array<{ prefix: string; number: string; text: string }>;
  /** Relative years, e.g. { offset: -1, text: "last year" }. */
  relativeYears: Array<{ offset: number; text: string }>;
  /** Four-digit years a relative year can count from, e.g. 2026. */
  years: number[];
  /** Numeric value -> currencies it was written with ("" = no currency). */
  amounts: Map<number, Set<string>>;
  /** Numeric value -> how the original wrote it, e.g. 1180 -> "1,180". */
  amountTexts: Map<number, string>;
  /** Every currency the original uses anywhere, as a symbol, code or word. */
  currencies: Set<string>;
  /** Every run of digits, without leading zeros. */
  digitRuns: Set<string>;
  /** Every word, normalised. */
  words: Set<string>;
  /** Month numbers (1 to 12) named in words, e.g. "March" gives 3. */
  months: Set<number>;
}

export function findInventedFacts(
  output: string,
  original: string,
  allow: readonly string[] = [],
): InventedFact[] {
  const reference = buildReference([original, ...allow].join("\n"));
  const found = new Map<string, InventedFact>();
  const report = (key: string, fact: InventedFact) => {
    if (!found.has(key)) {
      found.set(key, fact);
    }
  };

  let text = output.replace(LIST_MARKER, "$1");

  // 1. Numeric dates, checked as a unit, then blanked out so step 2 skips them.
  text = text.replace(NUMERIC_DATE, (match: string, ...groups: unknown[]) => {
    const parts = groups
      .slice(0, 6)
      .filter((part): part is string => typeof part === "string");
    if (!parts.every((part) => dateComponentKnown(part, reference))) {
      report(`date:${match}`, {
        kind: "date",
        text: match,
        why: "date not in the original",
        severity: "hard",
      });
    }
    return " ".repeat(match.length);
  });

  // 2. Numbers and money amounts.
  for (const match of text.matchAll(AMOUNT)) {
    const token = readAmount(match);
    const shown = match[0].trim();
    const known = reference.amounts.get(token.value ?? Number.NaN);

    if (known) {
      const problem = currencyProblem(token.currency, known, reference);
      if (problem) {
        // Money is always hard.
        report(`currency:${shown}`, {
          kind: "amount",
          text: shown,
          why: problem,
          severity: "hard",
        });
      }
      continue;
    }

    // Fallback for formatting differences ("9:30" vs "9.30", "1.500" vs "1,500"):
    // accept when every digit run already appears in the original. Not used
    // when a magnitude is present, so "200k" can never sneak through as "200 million",
    // and the currency must still be one the original uses.
    const runsKnown =
      !token.hasMagnitude &&
      token.digitRuns.every((run) => reference.digitRuns.has(run)) &&
      (token.currency === "" || reference.currencies.has(token.currency));
    if (!runsKnown) {
      const kind = token.currency === "" ? "number" : "amount";
      // Money is always hard; a bare number may restate a duration or fraction.
      const restates =
        kind === "number"
          ? numberRestates(
              text.slice(0, match.index),
              text.slice(match.index + match[0].length),
              token,
              reference,
            )
          : undefined;
      report(`${kind}:${shown}`, {
        kind,
        text: shown,
        why: `${kind} not in the original`,
        ...severityFor(restates),
      });
    }
  }

  // 3. Capitalised words that are not at the start of a sentence.
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    if (!/^\p{Lu}/u.test(word) || isSentenceStart(text, match.index)) {
      continue;
    }
    if (NOT_FACTS.has(word.toLowerCase().replace(/\u2019/g, "'"))) {
      continue;
    }
    const normal = normaliseWord(word);
    const parts = word.split("-").filter(Boolean).map(normaliseWord);
    const known =
      reference.words.has(normal) ||
      (parts.length > 1 && parts.every((part) => reference.words.has(part)));
    if (!known) {
      const isDate = MONTHS.includes(normal) || DAYS.includes(normal);
      report(`word:${normal}`, {
        kind: isDate ? "date" : "name",
        text: word.replace(/['\u2019-]+$/u, ""),
        why: `${isDate ? "date" : "name"} not in the original`,
        ...severityFor(
          wordRestates(
            word,
            normal,
            text.slice(match.index + word.length),
            reference,
          ),
        ),
      });
    }
  }

  return [...found.values()];
}

function severityFor(
  restates: string | undefined,
): Pick<InventedFact, "severity" | "restates"> {
  return restates === undefined
    ? { severity: "hard" }
    : { severity: "soft", restates };
}

/**
 * What a new bare number may restate: a duration in another unit ("14 days"
 * for "two weeks"), a fraction as a percentage ("50%" for "half"), a hedged
 * rounding ("about 1,200" for "1,180") or a relative year ("2025" for "last
 * year", counted from 2026). A new number in the SAME unit ("12 years" for
 * "10 years") is a changed fact, so it stays hard.
 */
function numberRestates(
  textBefore: string,
  textAfter: string,
  token: AmountToken,
  reference: Reference,
): string | undefined {
  const unitWord = UNIT_AFTER_NUMBER.exec(textAfter)?.[1];
  if (unitWord !== undefined) {
    const unit = DURATION_UNITS[unitWord.toLowerCase()];
    const source = reference.durations.find((d) => d.unit !== unit);
    if (source) {
      return source.text;
    }
  }
  if (token.isPercent && reference.fractions.length > 0) {
    return reference.fractions[0];
  }
  // A rounded number: a hedge right before it, and close to one in the original.
  if (token.value !== undefined && HEDGE_BEFORE.test(textBefore)) {
    for (const [value, source] of reference.amountTexts) {
      if (
        value !== 0 &&
        Math.abs(token.value - value) / Math.abs(value) <=
          ROUNDING_TOLERANCE + 1e-9
      ) {
        return source;
      }
    }
  }
  // A relative year: "2025" for "last year", counted from a year the
  // reference gives (2026). Only a plain four-digit number counts as a year.
  if (
    token.value !== undefined &&
    Number.isInteger(token.value) &&
    token.value >= YEAR_RANGE.min &&
    token.value <= YEAR_RANGE.max &&
    !token.hasMagnitude &&
    !token.isPercent &&
    token.digitRuns.length === 1 &&
    token.digitRuns[0]?.length === 4
  ) {
    for (const relative of reference.relativeYears) {
      const from = reference.years.find(
        (year) => year + relative.offset === token.value,
      );
      if (from !== undefined) {
        return `${relative.text} (from ${from})`;
      }
    }
  }
  return undefined;
}

/**
 * What a new capitalised word may restate: a weekday of a date the original
 * gives in full, or an abbreviation spelled out ("Year" for "Y5", "Third" or
 * "Quarter" for "Q3"), or the reverse ("Q3" for "third quarter").
 */
function wordRestates(
  word: string,
  normal: string,
  textAfter: string,
  reference: Reference,
): string | undefined {
  if (DAYS.includes(normal) && reference.fullDates.length > 0) {
    return reference.fullDates[0];
  }
  // An ordinal for an abbreviation's number: "Third" (Quarter) for "Q3".
  // Only that number counts, so "Q3" becoming "Fourth Quarter" stays hard.
  const ordinal = ORDINALS.indexOf(normal);
  if (ordinal >= 0) {
    return reference.abbreviations.find((a) => a.number === String(ordinal + 1))
      ?.text;
  }
  // An abbreviation spelled out: "Year" (5) for "Y5". Prefer the abbreviation
  // whose number follows the word.
  const spelledOut = reference.abbreviations.filter((a) =>
    ABBREVIATION_WORDS[a.prefix]?.includes(normal),
  );
  if (spelledOut.length > 0) {
    const next = /^\s*(\d{1,4})\b/.exec(textAfter)?.[1];
    const exact = spelledOut.find(
      (a) => next !== undefined && a.number === stripZeros(next),
    );
    return (exact ?? spelledOut[0])?.text;
  }
  const abbreviation = ABBREVIATION_TOKEN.exec(word);
  if (abbreviation) {
    return ABBREVIATION_WORDS[abbreviation[1] ?? ""]?.find((w) =>
      reference.words.has(w),
    );
  }
  return undefined;
}

/**
 * Why an amount the original does contain is written with the wrong
 * currency, or undefined if the currency is fine.
 */
function currencyProblem(
  currency: string,
  known: Set<string>,
  reference: Reference,
): string | undefined {
  // No currency in the output, or the same currency as the original: fine.
  if (currency === "" || known.has(currency)) {
    return undefined;
  }
  const stated = [...known].filter((c) => c !== "");
  if (stated.length > 0) {
    return `the original states this amount in ${stated.join(" or ")}, not ${currency}`;
  }
  // The original gives this amount bare. Fine if the original uses this
  // currency elsewhere ("$49, or 39 for students"), otherwise it is invented.
  return reference.currencies.has(currency)
    ? undefined
    : `the original gives this amount without a currency, so ${currency} is invented`;
}

function buildReference(text: string): Reference {
  const reference: Reference = {
    durations: [],
    fractions: [],
    fullDates: [],
    abbreviations: [],
    relativeYears: [],
    years: [],
    amounts: new Map(),
    amountTexts: new Map(),
    currencies: new Set(),
    digitRuns: new Set(),
    words: new Set(),
    months: new Set(),
  };
  const addAmount = (value: number | undefined, currency: string) => {
    if (value === undefined) {
      return;
    }
    const currencies = reference.amounts.get(value) ?? new Set<string>();
    currencies.add(currency);
    reference.amounts.set(value, currencies);
  };

  const cleaned = text.replace(LIST_MARKER, "$1");

  for (const match of cleaned.matchAll(AMOUNT)) {
    const token = readAmount(match);
    addAmount(token.value, token.currency);
    if (token.value !== undefined && !reference.amountTexts.has(token.value)) {
      reference.amountTexts.set(token.value, match[0].trim());
    }
    if (token.currency !== "") {
      reference.currencies.add(token.currency);
    }
  }
  for (const match of cleaned.matchAll(CURRENCY_WORDS)) {
    const word = (match[1] ?? "").toLowerCase();
    for (const symbol of CURRENCY_WORD_SYMBOLS[word] ?? [
      CURRENCIES[word] ?? "",
    ]) {
      if (symbol !== "") {
        reference.currencies.add(symbol);
      }
    }
  }
  for (const run of cleaned.match(/\d+/g) ?? []) {
    reference.digitRuns.add(stripZeros(run));
  }
  for (const match of cleaned.matchAll(NUMBER_WORD_PHRASE)) {
    const [, first = "", unit, magnitude] = match;
    let value =
      (NUMBER_WORDS[first.toLowerCase()] ?? 0) +
      (unit ? (NUMBER_WORDS[unit.toLowerCase()] ?? 0) : 0);
    if (magnitude) {
      value *= MULTIPLIERS[magnitude.toLowerCase()] ?? 1;
    }
    addAmount(valueKey(value), "");
  }
  for (const word of ["thousand", "million", "billion"]) {
    if (new RegExp(String.raw`\b${word}\b`, "i").test(cleaned)) {
      addAmount(MULTIPLIERS[word], "");
    }
  }

  for (const match of cleaned.matchAll(ANY_WORD)) {
    const normal = normaliseWord(match[0]);
    reference.words.add(normal);
    for (const part of match[0].split("-").filter(Boolean)) {
      reference.words.add(normaliseWord(part));
    }
    const month = MONTHS.indexOf(normal);
    if (month >= 0) {
      reference.months.add(month + 1);
    }
  }

  // Sources for soft hits (see the module comment).
  for (const match of cleaned.matchAll(DURATION)) {
    const unit = DURATION_UNITS[(match[1] ?? "").toLowerCase()];
    if (unit) {
      reference.durations.push({ unit, text: match[0] });
    }
  }
  for (const match of cleaned.matchAll(FRACTION)) {
    reference.fractions.push(match[0]);
  }
  for (const match of cleaned.matchAll(NUMERIC_DATE)) {
    reference.fullDates.push(match[0]);
  }
  for (const match of cleaned.matchAll(WRITTEN_DATE)) {
    reference.fullDates.push(match[0]);
  }
  for (const match of cleaned.matchAll(ABBREVIATION)) {
    reference.abbreviations.push({
      prefix: match[1] ?? "",
      number: stripZeros(match[2] ?? ""),
      text: match[0],
    });
  }
  for (const match of cleaned.matchAll(RELATIVE_YEAR)) {
    const offset = RELATIVE_YEAR_OFFSETS[(match[1] ?? "").toLowerCase()];
    if (offset !== undefined) {
      reference.relativeYears.push({ offset, text: match[0] });
    }
  }
  for (const match of cleaned.matchAll(YEAR)) {
    reference.years.push(Number(match[0]));
  }

  // A numeric date in the original makes its month name a known word too,
  // so "2025-03-10" allows the rewrite to say "March 10, 2025".
  for (const match of cleaned.matchAll(NUMERIC_DATE)) {
    for (const part of match.slice(1)) {
      const value = part === undefined ? 0 : Number(part);
      if (value >= 1 && value <= 12) {
        reference.words.add(MONTHS[value - 1]!);
      }
    }
  }

  return reference;
}

interface AmountToken {
  value: number | undefined;
  currency: string;
  hasMagnitude: boolean;
  isPercent: boolean;
  digitRuns: string[];
}

function readAmount(match: RegExpMatchArray): AmountToken {
  const groups = match.groups ?? {};
  const magnitude = (groups.word ?? groups.letter)?.toLowerCase();
  const base = parseNumber(groups.number ?? "");
  const currencyRaw = (groups.prefix ?? groups.suffix ?? "")
    .trim()
    .toLowerCase();
  return {
    value:
      base === undefined
        ? undefined
        : valueKey(base * (magnitude ? (MULTIPLIERS[magnitude] ?? 1) : 1)),
    currency: CURRENCIES[currencyRaw] ?? "",
    hasMagnitude: magnitude !== undefined,
    isPercent: groups.percent !== undefined,
    digitRuns: (groups.number?.match(/\d+/g) ?? []).map(stripZeros),
  };
}

/**
 * Parse "1,500", "1.5", "1.500.000", "1,5" and friends. Returns undefined when
 * the format is ambiguous, e.g. a list like "1,2,3".
 */
function parseNumber(raw: string): number | undefined {
  const hasComma = raw.includes(",");
  const hasDot = raw.includes(".");
  let normalised: string | undefined;

  if (hasComma && hasDot) {
    // Whichever separator comes last is the decimal point.
    const decimal = raw.lastIndexOf(",") > raw.lastIndexOf(".") ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    normalised = raw.split(thousands).join("").replace(decimal, ".");
  } else if (hasComma || hasDot) {
    const separator = hasComma ? "," : ".";
    const [head = "", ...rest] = raw.split(separator);
    if (rest.length > 1) {
      // "1,000,000" is thousands; "1,2,3" is a list we will not guess about.
      normalised = rest.every((group) => group.length === 3)
        ? head + rest.join("")
        : undefined;
    } else if (separator === "," && rest[0]?.length === 3) {
      normalised = head + rest[0]; // "1,500" means 1500
    } else {
      normalised = `${head}.${rest[0] ?? ""}`; // "1.5", "1,5", "1.500" mean 1.5
    }
  } else {
    normalised = raw;
  }

  const value = normalised === undefined ? Number.NaN : Number(normalised);
  return Number.isFinite(value) ? value : undefined;
}

function dateComponentKnown(part: string, reference: Reference): boolean {
  const run = stripZeros(part);
  if (reference.digitRuns.has(run)) {
    return true;
  }
  const value = Number(part);
  if (value >= 1 && value <= 12 && reference.months.has(value)) {
    return true;
  }
  // A two-digit year like "25" is fine if the original says "2025".
  return (
    part.length === 2 &&
    [...reference.digitRuns].some(
      (known) => known.length === 4 && known.endsWith(part),
    )
  );
}

/** True when the word at `index` starts a sentence, line or list item. */
function isSentenceStart(text: string, index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const char = text[i]!;
    if (char === "\n") {
      return true;
    }
    // Skip spaces, quotes, brackets, bullets and markdown markers.
    if (
      /[\s"'\u201C\u201D\u2018\u2019([{*_#>\u2022\u2013\u2014-]/u.test(char)
    ) {
      continue;
    }
    return /[.!?:;\u2026]/u.test(char);
  }
  return true;
}

function normaliseWord(word: string): string {
  let normal = word
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .replace(/'s$/, "")
    .replace(/['-]+$/, "");
  normal = ALIASES[normal] ?? normal;
  // Very light stemming so "angels" matches "Angel".
  if (normal.length > 3 && normal.endsWith("s") && !normal.endsWith("ss")) {
    normal = normal.slice(0, -1);
  }
  return normal;
}

function stripZeros(run: string): string {
  return run.replace(/^0+(?=\d)/, "");
}

/** Round away floating point noise so equal amounts compare equal. */
function valueKey(value: number): number {
  return Number(value.toPrecision(12));
}
