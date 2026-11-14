import { systemPrompt, tagged, type PromptTemplate } from "./shared";

/** Which text the judge reads first. The matcher asks both ways. */
export type ImprovementOrder = "original-first" | "output-first";

/**
 * Prompt for `toBeImprovementOf(original, rubric)`. v1.
 *
 * The judge sees two texts, A and B, and says how strongly B is better on the
 * rubric. The matcher asks twice, swapping which text is A, so a judge that
 * simply prefers whichever text it reads first (or last) gives itself away:
 * its two answers disagree. The prompt tells it to ignore position and length.
 */
export const improvementPrompt: PromptTemplate<{
  original: string;
  output: string;
  rubric: string;
  order: ImprovementOrder;
}> = {
  id: "improvement",
  version: "1",
  build: ({ original, output, rubric, order }) => {
    const [a, b] =
      order === "original-first" ? [original, output] : [output, original];
    return {
      system: systemPrompt(
        [
          "You compare two texts, A and B, on a rubric, and decide whether B is better than A on that rubric.",
          "Judge only on the rubric. Ignore which text comes first, and do not prefer a text just because it is longer or shorter.",
        ],
        "A score of 1 means B is clearly better than A on the rubric. A score of 0.5 means there is no meaningful difference. A score of 0 means A is clearly better than B.",
      ),
      user: [
        tagged("rubric", rubric),
        tagged("text_a", a),
        tagged("text_b", b),
      ].join("\n\n"),
    };
  },
};
