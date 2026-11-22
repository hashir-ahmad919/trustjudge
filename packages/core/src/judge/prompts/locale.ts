import { judgeRequest, type PromptTemplate } from "./shared";

/** What each well-known locale means, for the judge. Other locales get a generic line. */
const DESCRIPTIONS: Record<string, string> = {
  "en-GB":
    "British English (en-GB): British spellings (colour, centre, programme; both -ise and -ize are acceptable), British vocabulary (flat, lorry, pavement, mobile phone, holiday), dates written with the day before the month, and metric or British units.",
  "en-US":
    "American English (en-US): American spellings (color, center, program, -ize), American vocabulary (apartment, truck, sidewalk, cell phone, vacation), dates written with the month before the day, and US customary units.",
};

/**
 * Prompt for `toMatchLocale(locale)`.
 *
 * The judge decides what the precheck cannot: whether the text as a whole
 * reads as the locale. It is told to leave quoted text, code and proper
 * nouns alone, and to ignore subject matter (a dollar price in a UK news story is
 * not a locale error), because the free precheck skips the same things.
 *
 * v2: data blocks carry a per-request marker, so a text cannot close its
 * block and plant another (see `judgeRequest`). Same task wording as v1.
 */
export const localePrompt: PromptTemplate<{ locale: string; output: string }> =
  {
    id: "locale",
    version: "2",
    build: ({ locale, output }) =>
      judgeRequest({
        task: [
          "You decide whether a piece of text is written in the requested locale: the spelling, vocabulary, and the formats of dates, numbers, currencies and units that its writer chose.",
          DESCRIPTIONS[locale] ??
            `The locale is ${locale}. Judge it by the spelling, vocabulary and formats that readers in that locale expect.`,
          "Do not judge tone, content or correctness. Ignore proper nouns, brand names, quoted text and code. A currency, date or unit that belongs to the subject matter is not a locale error (a text can discuss dollars without being American); judge how the text itself is written.",
        ],
        scoring:
          "A score of 1 means the whole text reads naturally as the requested locale. A score around 0.5 means one or two clear departures. A score of 0 means it is clearly written for a different locale.",
        data: [
          ["locale", locale],
          ["text_to_evaluate", output],
        ],
      }),
  };
