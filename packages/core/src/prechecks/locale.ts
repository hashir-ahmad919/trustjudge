/**
 * Deterministic locale markers for `toMatchLocale`.
 *
 * Finds spellings, words and formats that do not belong to the requested
 * locale. Like the fact diff, a hit is HARD (the test fails without a judge
 * call) only when it is essentially never right, and SOFT (the judge decides)
 * when it can be legitimate:
 * - hard: "ZIP code" in en-GB, "colour" in en-US, a date that can only be MM/DD
 * - soft: "apartment" in en-GB, "-ise" spellings in en-US, a "$2M" amount in
 *   en-GB (a UK news story can legitimately say "raised $2M"), a US-style
 *   "March 25, 2026" date
 *
 * Code and quoted text are never checked: backtick spans, fenced blocks,
 * text in double quotes, and anything the caller lists in `allow`.
 *
 * Only en-GB and en-US have a marker table. Any other locale is judged by the
 * model alone, and the verdict says so.
 */

export interface LocaleHit {
  /** The text as written in the output. */
  text: string;
  severity: "hard" | "soft";
  /** Why it was flagged, e.g. `US spelling (en-GB uses "colour")`. */
  why: string;
}

interface Marker {
  pattern: RegExp;
  severity: "hard" | "soft";
  /** What the locale would use instead, or the reason. */
  why: string;
}

const word = (alternatives: string): RegExp =>
  new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:${alternatives})(?![\p{L}\p{N}])`,
    "giu",
  );

const MONTHS =
  "January|February|March|April|May|June|July|August|September|October|November|December";
/** "March 25, 2026" or "March 25th, 2026". */
const MONTH_FIRST_DATE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?,\s*\d{4}(?![\p{L}\p{N}])`,
  "giu",
);
/** "25 March 2026" or "25th of March 2026". */
const DAY_FIRST_DATE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${MONTHS})\s+\d{4}(?![\p{L}\p{N}])`,
  "giu",
);
/** "$2M", "$1,500", "$2 million", "$5bn". */
const DOLLAR_AMOUNT =
  /\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand)|[kmb]n?)?(?![\p{L}\p{N}])/giu;
const POUND_AMOUNT =
  /£\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand)|[kmb]n?)?(?![\p{L}\p{N}])/giu;
/** A numeric date with a year: 03/25/2026. */
const NUMERIC_DATE = /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d/])/g;

const EN_GB: Marker[] = [
  {
    pattern: word("zip\\s?codes?"),
    severity: "hard",
    why: 'US term (en-GB uses "postcode")',
  },
  {
    pattern: word("colo(?:r|rs|red|ring|rful)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "colour")',
  },
  {
    pattern: word("favorit(?:e|es|ism)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "favourite")',
  },
  {
    pattern: word("hono(?:r|rs|red|ring|rable)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "honour")',
  },
  {
    pattern: word("neighbo(?:r|rs|rhood|rhoods)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "neighbour")',
  },
  {
    pattern: word("behavio(?:r|rs|ral)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "behaviour")',
  },
  {
    pattern: word("labor"),
    severity: "hard",
    why: 'US spelling (en-GB uses "labour")',
  },
  {
    pattern: word("flavo(?:r|rs|red|rful)"),
    severity: "hard",
    why: 'US spelling (en-GB uses "flavour")',
  },
  {
    pattern: word("center|centers|centered"),
    severity: "hard",
    why: 'US spelling (en-GB uses "centre")',
  },
  {
    pattern: word("theaters?"),
    severity: "hard",
    why: 'US spelling (en-GB uses "theatre")',
  },
  {
    pattern: word("gray"),
    severity: "hard",
    why: 'US spelling (en-GB uses "grey")',
  },
  {
    pattern: word("defense|offense"),
    severity: "hard",
    why: 'US spelling (en-GB uses "defence" and "offence")',
  },
  {
    pattern: word("traveling|traveled|travelers?"),
    severity: "hard",
    why: 'US spelling (en-GB uses "travelling")',
  },
  {
    pattern: word("canceled|canceling"),
    severity: "hard",
    why: 'US spelling (en-GB uses "cancelled")',
  },
  {
    pattern: word("jewelry"),
    severity: "hard",
    why: 'US spelling (en-GB uses "jewellery")',
  },
  {
    pattern: word("pajamas"),
    severity: "hard",
    why: 'US spelling (en-GB uses "pyjamas")',
  },
  {
    pattern: word("aluminum"),
    severity: "hard",
    why: 'US spelling (en-GB uses "aluminium")',
  },
  {
    pattern: DOLLAR_AMOUNT,
    severity: "soft",
    why: "a dollar amount; fine when the text is about dollars",
  },
  {
    pattern: MONTH_FIRST_DATE,
    severity: "soft",
    why: 'US-style date (en-GB writes the day first: "25 March 2026")',
  },
  {
    pattern: word("apartments?"),
    severity: "soft",
    why: 'US word (en-GB usually says "flat")',
  },
  {
    pattern: word("moms?"),
    severity: "soft",
    why: 'US word (en-GB says "mum")',
  },
  {
    pattern: word("vacations?"),
    severity: "soft",
    why: 'US word (en-GB usually says "holiday")',
  },
  {
    pattern: word("sidewalks?"),
    severity: "soft",
    why: 'US word (en-GB says "pavement")',
  },
  {
    pattern: word("elevators?"),
    severity: "soft",
    why: 'US word (en-GB says "lift")',
  },
  {
    pattern: word("diapers?"),
    severity: "soft",
    why: 'US word (en-GB says "nappy")',
  },
  {
    pattern: word("trash"),
    severity: "soft",
    why: 'US word (en-GB usually says "rubbish")',
  },
  {
    pattern: word("soccer"),
    severity: "soft",
    why: 'US word (en-GB usually says "football")',
  },
  {
    pattern: word("faucets?"),
    severity: "soft",
    why: 'US word (en-GB says "tap")',
  },
  {
    pattern: word("gasoline"),
    severity: "soft",
    why: 'US word (en-GB says "petrol")',
  },
  {
    pattern: word("programs?"),
    severity: "soft",
    why: 'US spelling for a plan or series (en-GB uses "programme"); fine for software',
  },
  {
    pattern: word("licenses?"),
    severity: "soft",
    why: 'en-GB uses "licence" for the noun',
  },
  {
    pattern: word("catalogs?"),
    severity: "soft",
    why: 'US spelling (en-GB uses "catalogue")',
  },
  {
    pattern: /\d\s?°\s?F(?![\p{L}])/giu,
    severity: "soft",
    why: "Fahrenheit (en-GB uses Celsius)",
  },
];

const EN_US: Marker[] = [
  {
    pattern: word("postcodes?"),
    severity: "hard",
    why: 'UK term (en-US uses "ZIP code")',
  },
  {
    pattern: word("colou(?:r|rs|red|ring|rful)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "color")',
  },
  {
    pattern: word("favourit(?:e|es|ism)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "favorite")',
  },
  {
    pattern: word("honou(?:r|rs|red|ring|rable)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "honor")',
  },
  {
    pattern: word("neighbou(?:r|rs|rhood|rhoods)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "neighbor")',
  },
  {
    pattern: word("behaviou(?:r|rs|ral)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "behavior")',
  },
  {
    pattern: word("labour"),
    severity: "hard",
    why: 'UK spelling (en-US uses "labor")',
  },
  {
    pattern: word("flavou(?:r|rs|red|rful)"),
    severity: "hard",
    why: 'UK spelling (en-US uses "flavor")',
  },
  {
    pattern: word("centres?|centred"),
    severity: "hard",
    why: 'UK spelling (en-US uses "center")',
  },
  {
    pattern: word("theatres?"),
    severity: "hard",
    why: 'UK spelling (en-US uses "theater")',
  },
  {
    pattern: word("grey"),
    severity: "hard",
    why: 'UK spelling (en-US uses "gray")',
  },
  {
    pattern: word("defence|offence"),
    severity: "hard",
    why: 'UK spelling (en-US uses "defense" and "offense")',
  },
  {
    pattern: word("travelling|travelled|travellers?"),
    severity: "hard",
    why: 'UK spelling (en-US uses "traveling")',
  },
  {
    pattern: word("cancelled|cancelling"),
    severity: "hard",
    why: 'UK spelling (en-US uses "canceled")',
  },
  {
    pattern: word("jewellery"),
    severity: "hard",
    why: 'UK spelling (en-US uses "jewelry")',
  },
  {
    pattern: word("pyjamas"),
    severity: "hard",
    why: 'UK spelling (en-US uses "pajamas")',
  },
  {
    pattern: word("aluminium"),
    severity: "hard",
    why: 'UK spelling (en-US uses "aluminum")',
  },
  {
    pattern: POUND_AMOUNT,
    severity: "soft",
    why: "a pound amount; fine when the text is about pounds",
  },
  {
    pattern: DAY_FIRST_DATE,
    severity: "soft",
    why: 'UK-style date (en-US writes the month first: "March 25, 2026")',
  },
  {
    pattern: word("organis(?:e|es|ed|ing|ation|ations)"),
    severity: "soft",
    why: 'UK spelling (en-US uses "-ize")',
  },
  {
    pattern: word("realis(?:e|es|ed|ing|ation)"),
    severity: "soft",
    why: 'UK spelling (en-US uses "-ize")',
  },
  {
    pattern: word("recognis(?:e|es|ed|ing)"),
    severity: "soft",
    why: 'UK spelling (en-US uses "-ize")',
  },
  {
    pattern: word("apologis(?:e|es|ed|ing)"),
    severity: "soft",
    why: 'UK spelling (en-US uses "-ize")',
  },
  {
    pattern: word("lorry|lorries"),
    severity: "soft",
    why: 'UK word (en-US says "truck")',
  },
  {
    pattern: word("mums?"),
    severity: "soft",
    why: 'UK word (en-US says "mom")',
  },
  {
    pattern: word("pavements?"),
    severity: "soft",
    why: 'UK word (en-US says "sidewalk")',
  },
  {
    pattern: word("rubbish"),
    severity: "soft",
    why: 'UK word (en-US says "trash" or "garbage")',
  },
  {
    pattern: word("nappy|nappies"),
    severity: "soft",
    why: 'UK word (en-US says "diaper")',
  },
  {
    pattern: word("whilst"),
    severity: "soft",
    why: 'UK word (en-US says "while")',
  },
  {
    pattern: word("programmes?"),
    severity: "soft",
    why: 'UK spelling (en-US uses "program")',
  },
  {
    pattern: word("licences?"),
    severity: "soft",
    why: 'UK spelling (en-US uses "license")',
  },
];

/** What each locale with a table treats as the other order of a numeric date. */
const TABLES: Record<
  string,
  { markers: Marker[]; numericDate: "day-first" | "month-first" }
> = {
  "en-GB": { markers: EN_GB, numericDate: "day-first" },
  "en-US": { markers: EN_US, numericDate: "month-first" },
};

/** Locales that have a marker table. Any other locale is judged by the model alone. */
export const LOCALES_WITH_MARKERS = Object.keys(TABLES);

/**
 * "en-gb" and "en_GB" both become "en-GB". Returns undefined when the text
 * is not shaped like a locale (language, optionally a region).
 */
export function normalizeLocale(value: string): string | undefined {
  const match = /^([A-Za-z]{2,3})(?:[-_]([A-Za-z]{2}|\d{3}))?$/.exec(
    value.trim(),
  );
  if (!match) {
    return undefined;
  }
  const language = (match[1] ?? "").toLowerCase();
  const region = match[2]?.toUpperCase();
  return region === undefined ? language : `${language}-${region}`;
}

export interface LocaleCheck {
  /** False when the locale has no marker table, so only the judge can check it. */
  supported: boolean;
  hits: LocaleHit[];
}

/** Check `output` against the markers of `locale` (already normalised). */
export function findLocaleMarkers(
  output: string,
  locale: string,
  allow: readonly string[] = [],
): LocaleCheck {
  const table = TABLES[locale];
  if (!table) {
    return { supported: false, hits: [] };
  }
  const text = maskIgnored(output, allow);
  const found = new Map<string, LocaleHit>();
  const add = (hit: LocaleHit) => {
    const key = hit.text.toLowerCase();
    if (!found.has(key)) {
      found.set(key, hit);
    }
  };

  for (const marker of table.markers) {
    for (const match of text.matchAll(marker.pattern)) {
      add({
        text: match[0].trim(),
        severity: marker.severity,
        why: marker.why,
      });
    }
  }

  // A numeric date is only a hit when it can ONLY be the other order, such as
  // 03/25/2026 (there is no 25th month). 03/04/2026 could be either, so it is left alone.
  for (const match of text.matchAll(NUMERIC_DATE)) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const monthFirst = first <= 12 && second > 12 && second <= 31;
    const dayFirst = first > 12 && first <= 31 && second <= 12;
    if (table.numericDate === "day-first" && monthFirst) {
      add({
        text: match[0],
        severity: "hard",
        why: "a date that can only be MM/DD/YYYY (en-GB writes the day first)",
      });
    }
    if (table.numericDate === "month-first" && dayFirst) {
      add({
        text: match[0],
        severity: "hard",
        why: "a date that can only be DD/MM/YYYY (en-US writes the month first)",
      });
    }
  }

  // Hard hits first, so the deciding ones lead.
  const hits = [...found.values()];
  return {
    supported: true,
    hits: [
      ...hits.filter((h) => h.severity === "hard"),
      ...hits.filter((h) => h.severity === "soft"),
    ],
  };
}

/**
 * Blank out what must not be checked, keeping every other character in
 * place: fenced code blocks, `inline code`, "double quoted" and
 * “curly quoted” text, and anything in `allow`.
 */
function maskIgnored(text: string, allow: readonly string[]): string {
  const blank = (match: string) => " ".repeat(match.length);
  let masked = text
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/"[^"\n]*"/g, blank)
    .replace(/“[^”\n]*”/g, blank);
  for (const term of allow) {
    if (term.trim() === "") {
      continue;
    }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    masked = masked.replace(new RegExp(escaped, "giu"), blank);
  }
  return masked;
}

/** Findings in the same shape as the fact diff, so reports can highlight them. */
export function describeLocaleHit(hit: LocaleHit): string {
  return hit.severity === "hard"
    ? `${JSON.stringify(hit.text)}: ${hit.why}`
    : `${JSON.stringify(hit.text)}: ${hit.why} (soft: the judge decides)`;
}
