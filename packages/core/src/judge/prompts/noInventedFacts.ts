import {
  REWRITE_CONTEXT,
  systemPrompt,
  tagged,
  type PromptTemplate,
} from "./shared";

/**
 * Prompt for `toNotInventFactsFrom(original, { context })`.
 *
 * v2: optional KNOWN CONTEXT, extra facts the application knows (the company
 * name, a launch date) that count as part of the original. Without context
 * the wording is the same as v1; the version is bumped because the prompt can
 * now carry a context block, so calibrations made on v1 are stale.
 */
export const noInventedFactsPrompt: PromptTemplate<{
  original: string;
  output: string;
  context?: string;
}> = {
  id: "no-invented-facts",
  version: "2",
  build: ({ original, output, context }) => ({
    system: systemPrompt(
      [
        REWRITE_CONTEXT,
        "Decide whether the rewrite invents anything that the original does not say or clearly imply.",
        'Invented content includes: new names, numbers, dates, amounts, places, products or credentials; new results, statistics or claims about the writer or their organisation; new promises, guarantees or commitments; and vague statements made falsely precise (for example "soon" becoming "within 24 hours").',
        "These are NOT invented: rephrasing, summarising, polite greetings and sign-offs that add no facts, and restating something the original clearly implies.",
        ...(context === undefined
          ? []
          : [
              "KNOWN CONTEXT is also given: facts the application knows to be true. Anything it states counts as part of the original, so using it is not inventing.",
            ]),
      ],
      "A score of 1 means nothing was invented. A score of 0 means the rewrite clearly invents facts, claims or promises.",
    ),
    user: [
      tagged("original", original),
      ...(context === undefined ? [] : [tagged("known_context", context)]),
      tagged("rewrite", output),
    ].join("\n\n"),
  }),
};
