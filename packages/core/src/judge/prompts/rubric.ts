import { systemPrompt, tagged, type PromptTemplate } from "./shared";

/**
 * Prompt for the generic `toSatisfyRubric(rubric, { original? })` matcher.
 *
 * v2: an optional ORIGINAL text, for rubrics that refer to the source the
 * output was produced from ("only recommends what the source notes support").
 * Without an original the wording is the same as v1.
 */
export const rubricPrompt: PromptTemplate<{
  rubric: string;
  output: string;
  original?: string;
}> = {
  id: "rubric",
  version: "2",
  build: ({ rubric, output, original }) => ({
    system: systemPrompt(
      [
        "You decide how well a piece of text satisfies a rubric.",
        ...(original === undefined
          ? []
          : [
              "The ORIGINAL text that the text to evaluate was produced from is given for context. The rubric may refer to it.",
            ]),
      ],
      "A score of 1 means the text fully satisfies the rubric. A score of 0 means it does not satisfy it at all.",
    ),
    user: [
      tagged("rubric", rubric),
      ...(original === undefined ? [] : [tagged("original", original)]),
      tagged("text_to_evaluate", output),
    ].join("\n\n"),
  }),
};
